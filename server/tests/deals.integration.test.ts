import 'dotenv/config';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Bitimlar API integratsion testi (haqiqiy PostgreSQL bilan).
 *   • FAQAT lokal bazada ishlaydi (DATABASE_URL / DATABASE_URL_UNPOOLED hosti localhost bo'lsa), aks holda o'tkazib yuboriladi.
 *   • Tashqi ta'sirlar o'chirilgan: Google Sheets'ga yozish va Telegram/push bildirishnomalari soxta (mock).
 *   • Barcha test yozuvlari (foydalanuvchilar, bitimlar, DDS, audit) oxirida o'chiriladi, hisob qoldiqlari qaytariladi.
 */
vi.mock('../src/services/sheetsSync.service', () => ({
  pushDealToGoogleSheets: vi.fn(async () => ({ success: false, reason: 'test' })),
}));
vi.mock('../src/services/notification.service', () => ({
  notifyDealDecision: vi.fn(async () => undefined),
  notifyAdmins: vi.fn(async () => undefined),
  notifyUser: vi.fn(async () => undefined),
}));

function isLocalDatabase(): boolean {
  const urls = [process.env.DATABASE_URL_UNPOOLED, process.env.DATABASE_URL].filter(Boolean) as string[];
  if (!urls.length) return false;
  return urls.every((raw) => {
    try {
      const host = new URL(raw).hostname.replace(/^\[|\]$/g, '');
      return host === 'localhost' || host === '127.0.0.1' || host === '::1';
    } catch {
      return false;
    }
  });
}

const LOCAL = isLocalDatabase();
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const TAG = `zz_test_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
// Test bitimlari uchun alohida, haqiqiy ma'lumotlar bilan kesishmaydigan kun
const DAY = '2001-02-03';
const DAY_MARKER = `${DAY}T12:00:00+05:00`;

describe.skipIf(!LOCAL)('Bitimlar API (lokal baza)', () => {
  let prisma: typeof import('../src/lib/prisma').prisma;
  let ledger: typeof import('../src/services/ledger.service');
  let server: Server;
  let base = '';
  let sign: (u: { id: string; username: string; role: string; fullName: string }) => string;

  const users: Record<string, { id: string; username: string; role: string; fullName: string }> = {};
  const createdRefs: { stores: string[]; providers: string[]; agencies: string[] } = { stores: [], providers: [], agencies: [] };
  let store: { id: string };
  let provider: { id: string };
  let qodirStore: { id: string };
  let trustStore: { id: string };
  let trustProvider: { id: string };
  let agency: { id: string };

  async function api(who: keyof typeof users | null, method: string, url: string, body?: unknown) {
    const res = await fetch(base + url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(who ? { Authorization: `Bearer ${sign(users[who])}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* matn */
    }
    return { status: res.status, data };
  }

  // Shartnoma raqami har chekda noyob (egasi, 23.11.2026)
  let contractSeq = 0;
  const dealBody = (extra: Record<string, unknown> = {}) => ({
    contractNumber: `${TAG}-${++contractSeq}`,
    date: DAY_MARKER,
    storeId: store.id,
    providerId: provider.id,
    customerName: 'Test Mijozov',
    customerPhone1: '+998900000001',
    customerPhone2: '+998900000002',
    customerLimit: 10_000_000,
    withdrawnLimit: 5_000_000,
    calculatedAmount: 3_500_000,
    // Admin uchun diskont chegarasini chetlab o'tish sababi (boshqa rollarda e'tiborsiz)
    overrideReason: 'integratsion sinov',
    productName: 'Noutbuk Test',
    ...extra,
  });

  async function ensureByName(model: 'store' | 'provider', name: string) {
    const found = await (prisma[model] as any).findUnique({ where: { name } });
    if (found) return found as { id: string };
    const created = await (prisma[model] as any).create({ data: { name } });
    (model === 'store' ? createdRefs.stores : createdRefs.providers).push(created.id);
    return created as { id: string };
  }

  beforeAll(async () => {
    (BigInt.prototype as any).toJSON = function () {
      return this.toString();
    };

    prisma = (await import('../src/lib/prisma')).prisma;
    ledger = await import('../src/services/ledger.service');
    const express = (await import('express')).default;
    const jwt = (await import('jsonwebtoken')).default;
    const { getJwtSecret } = await import('../src/lib/security');
    sign = (u) => jwt.sign({ id: u.id, username: u.username, role: u.role, fullName: u.fullName }, getJwtSecret(), { expiresIn: '15m' });

    // Faqat bitimlarga tegishli routelar ulanadi (butun ilova emas)
    const app = express();
    app.use(express.json());
    app.use('/api/deals', (await import('../src/routes/deals.routes')).default);
    app.use('/api/agents', (await import('../src/routes/agents.routes')).default);
    app.use('/api/debtors', (await import('../src/routes/debtors.routes')).default);
    app.use('/api/inventory', (await import('../src/routes/inventory.routes')).default);
    app.use('/api/control', (await import('../src/routes/control.routes')).default);
    app.use('/api/kaizen', (await import('../src/routes/kaizen.routes')).default);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const ag = await prisma.agency.create({ data: { name: `${TAG}_agency` } });
    createdRefs.agencies.push(ag.id);
    agency = ag;

    const mk = async (key: string, role: string, extra: Record<string, unknown> = {}) => {
      const u = await prisma.user.create({
        data: { username: `${TAG}_${key}`, fullName: `Test ${key}`, passwordHash: 'x', role: role as any, ...extra },
      });
      users[key] = { id: u.id, username: u.username, role: u.role, fullName: u.fullName };
      return u;
    };
    await mk('admin', 'ADMIN');
    await mk('cashier', 'CASHIER');
    await mk('viewer', 'VIEWER');
    await mk('opA', 'OPERATOR');
    await mk('opB', 'OPERATOR');
    const agent = await mk('agent', 'AGENT', { agencyId: ag.id });
    await mk('teamOp', 'OPERATOR', { parentAgentId: agent.id });

    store = await prisma.store.create({ data: { name: `${TAG}_store` } });
    createdRefs.stores.push(store.id);
    provider = await prisma.provider.create({ data: { name: `${TAG}_provider` } });
    createdRefs.providers.push(provider.id);
    // Diskont chegarasi (23.11.2026): sinov provayderiga 0% qoida — foiz "spravochnikda yo'q" bo'lmasin
    await prisma.commissionRule.create({ data: { name: `${TAG}_rule`, providerId: provider.id, ratePercent: 0 } });
    qodirStore = await ensureByName('store', 'Qodir aka');
    trustStore = await ensureByName('store', 'Trust');
    trustProvider = await ensureByName('provider', 'Trust 1');
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const userIds = Object.values(users).map((u) => u.id);
      const deals = await prisma.deal.findMany({ where: { createdById: { in: userIds } }, select: { id: true } });
      const dealIds = deals.map((d) => d.id);
      // DDS yozuvlari yadro orqali o'chiriladi — hisob qoldiqlari ham orqaga qaytadi
      const txs = await prisma.ddsTransaction.findMany({
        where: { OR: [{ dealId: { in: dealIds } }, { createdById: { in: userIds } }] },
        select: { id: true },
      });
      for (const t of txs) await ledger.deleteDds(t.id);
      await prisma.deal.deleteMany({ where: { id: { in: dealIds } } });
      await prisma.buyer.deleteMany({ where: { name: { startsWith: TAG } } });
      await prisma.task.deleteMany({ where: { OR: [{ assigneeId: { in: userIds } }, { createdById: { in: userIds } }] } });
      await prisma.kaizenIdea.deleteMany({ where: { authorId: { in: userIds } } });
      await prisma.auditLog.deleteMany({ where: { OR: [{ userId: { in: userIds } }, { entityId: { in: dealIds } }] } });
      await prisma.user.deleteMany({ where: { id: { in: userIds }, parentAgentId: { not: null } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      // Operator chek kiritganda uning spravochnik yozuvi avtomatik yaratiladi — agentlikdan oldin o'chiriladi
      await prisma.agent.deleteMany({ where: { agencyId: { in: createdRefs.agencies } } });
      await prisma.agency.deleteMany({ where: { id: { in: createdRefs.agencies } } });
      await prisma.store.deleteMany({ where: { id: { in: createdRefs.stores } } });
      await prisma.commissionRule.deleteMany({ where: { providerId: { in: createdRefs.providers } } });
      await prisma.provider.deleteMany({ where: { id: { in: createdRefs.providers } } });
    } finally {
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
      await prisma.$disconnect();
    }
  });

  const dayQuery = `startDate=${DAY}&endDate=${DAY}&storeId=`;
  const totalsFor = async (who: keyof typeof users, storeId: string) =>
    (await api(who, 'GET', `/api/deals/totals?${dayQuery}${storeId}`)).data;

  it('token talab qilinadi', async () => {
    expect((await api(null, 'GET', '/api/deals')).status).toBe(401);
  });

  it("operator kiritgan bitim: PENDING_APPROVAL, ism/telefon to'liq, sana + hozirgi vaqt, autoDdsExpense e'tiborsiz", async () => {
    const r = await api('opA', 'POST', '/api/deals', dealBody({ autoDdsExpense: true, approvalStatus: 'APPROVED', dealNumber: 1 }));
    expect(r.status).toBe(201);
    const d = r.data;
    expect(d.approvalStatus).toBe('PENDING_APPROVAL');
    expect(d.approvedById).toBeNull();
    expect(d.dealNumber).not.toBe(1);
    expect(d.customerName).toBe('Test Mijozov');
    expect(d.customerPhone1).toBe('+998 90 000 00 01');
    expect(d.customerPhone2).toBe('+998 90 000 00 02');
    expect(d.createdBy).toMatchObject({ id: users.opA.id, role: 'OPERATOR' });
    expect(d.dateYmd).toBe(DAY);
    expect(d.dateTimeLabel.startsWith('03.02.2001 ')).toBe(true);
    expect(d.items).toHaveLength(1);
    expect(d.items[0]).toMatchObject({ position: 0, productName: 'Noutbuk Test', quantity: 1 });
    expect(d.checkExpense).toBeNull();
    expect(await prisma.ddsTransaction.count({ where: { dealId: d.id } })).toBe(0);
  });

  it("to'ldirgichlar (\"Mijoz\", \"-\") bazaga yozilmaydi", async () => {
    // 23.11.2026: ism va telefon majburiy — operatorga 400; admin sabab bilan saqlaydi, to'ldirgichlar baribir yozilmaydi
    const bad = await api('opA', 'POST', '/api/deals', dealBody({ customerName: 'Mijoz', customerPhone1: '-', customerPhone2: '' }));
    expect(bad.status).toBe(400);
    expect(bad.data.code).toBe('REQUIRED_FIELDS');
    const r = await api('admin', 'POST', '/api/deals', dealBody({ customerName: 'Mijoz', customerPhone1: '-', customerPhone2: '' }));
    expect(r.status).toBe(201);
    const row = await prisma.deal.findUnique({ where: { id: r.data.id } });
    expect(row?.customerName).toBeNull();
    expect(row?.customerPhone1).toBeNull();
    expect(row?.customerPhone2).toBeNull();
    expect((await api('admin', 'DELETE', `/api/deals/${r.data.id}`)).status).toBe(200);
  });

  it("boshqa operator bu bitimni ko'rmaydi (404 / bo'sh ro'yxat) va o'zgartira olmaydi", async () => {
    const mine = (await api('opA', 'GET', '/api/deals?limit=100')).data.deals;
    expect(mine.length).toBeGreaterThan(0);
    const id = mine[0].id;
    expect(mine.every((d: any) => d.createdById === users.opA.id)).toBe(true);

    const other = await api('opB', 'GET', '/api/deals?limit=100');
    expect(other.data.deals).toEqual([]);
    expect(other.data.pagination.total).toBe(0);

    expect((await api('opB', 'GET', `/api/deals/${id}`)).status).toBe(404);
    expect((await api('opB', 'PUT', `/api/deals/${id}`, { note: 'x' })).status).toBe(404);
    expect((await api('opB', 'DELETE', `/api/deals/${id}`)).status).toBe(404);
    expect((await api('opB', 'GET', '/api/deals/pending-count')).data.count).toBe(0);
    expect((await api('opA', 'GET', '/api/deals/pending-count')).data.count).toBe(1);

    const adminView = await api('admin', 'GET', `/api/deals/${id}`);
    expect(adminView.status).toBe(200);
    expect(adminView.data.createdBy.id).toBe(users.opA.id);
  });

  it("tasdiqlanmagan bitim totals/KPI ga kirmaydi; admin tasdiqlagach kiradi va DDS chiqimi yoziladi", async () => {
    const id = (await api('opA', 'GET', '/api/deals?limit=1')).data.deals[0].id;

    const before = await totalsFor('admin', store.id);
    expect(before.dealCount).toBe(0);
    expect(before.totalWithdrawn).toBe(0);
    const swotBefore = (await api('admin', 'GET', `/api/deals/swot-daily?${dayQuery}${store.id}`)).data;
    expect(swotBefore.summary.totalDeals).toBe(0);

    // ADMIN va KASSIR tasdiqlaydi (egasi, 07.12.2026); operator — yo'q
    expect((await api('opA', 'POST', `/api/deals/${id}/approve`, { overrideReason: 'integratsion sinov' })).status).toBe(403);
    // kassir qoidani sabab bilan chetlab o'ta olmaydi: hujjatsiz chek — 400, "sabab yozing" taklifi yo'q
    const cashNoDoc = await api('cashier', 'POST', `/api/deals/${id}/approve`, { overrideReason: 'integratsion sinov' });
    expect(cashNoDoc.status).toBe(400);
    expect(cashNoDoc.data).toMatchObject({ code: 'NO_ATTACHMENT', overridable: false });
    // tasdiqlanmagan bitimga xarajat yozilmaydi
    expect((await api('admin', 'POST', `/api/deals/${id}/expense-to-dds`, { amount: 3_500_000, account: 'CASH' })).status).toBe(409);
    // noto'g'ri hisob turi → 400, bitim tasdiqlanmay qoladi
    expect((await api('admin', 'POST', `/api/deals/${id}/approve`, { account: 'KASSA' })).status).toBe(400);

    // hujjatsiz tasdiqlanmaydi (egasi, 23.11.2026)
    const noDoc = await api('admin', 'POST', `/api/deals/${id}/approve`, { account: 'BANK_CARD' });
    expect(noDoc.status).toBe(400);
    expect(noDoc.data.code).toBe('NO_ATTACHMENT');
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    expect((await api('opA', 'POST', `/api/deals/${id}/attachments`, { kind: 'BOSHQA', fileName: 'a.png', mimeType: 'image/png', dataBase64: png })).status).toBe(400);
    expect((await api('opA', 'POST', `/api/deals/${id}/attachments`, { kind: 'CONTRACT', fileName: 'a.exe', mimeType: 'application/x-msdownload', dataBase64: png })).status).toBe(400);
    const att = await api('opA', 'POST', `/api/deals/${id}/attachments`, { kind: 'CONTRACT', fileName: 'shartnoma.png', mimeType: 'image/png', dataBase64: png });
    expect(att.status).toBe(201);
    expect((await api('opB', 'GET', `/api/deals/${id}/attachments`)).status).toBe(404);
    const list = await api('admin', 'GET', `/api/deals/${id}/attachments`);
    expect(list.data).toHaveLength(1);

    // faktik summa farqi bardoshdan (100 000) katta — sababsiz o'tmaydi
    const far = await api('admin', 'POST', `/api/deals/${id}/approve`, { account: 'BANK_CARD', actualPaidAmount: 3_700_000 });
    expect(far.status).toBe(400);
    expect(far.data.code).toBe('PAYOUT_DIFF');

    const balBefore = await ledger.getAccountBalances();
    // 3 500 000 o'rniga 3 501 000 berildi → chek 3 500 000 + "Yaxlitlash farqi" 1 000 (jami chiqim faktik summa)
    const ok = await api('admin', 'POST', `/api/deals/${id}/approve`, { account: 'BANK_CARD', actualPaidAmount: 3_501_000 });
    expect(ok.status).toBe(200);
    const rnd = await prisma.ddsTransaction.findFirst({ where: { dealId: id, source: 'DEAL_ROUNDING' } });
    expect(rnd).toMatchObject({ type: 'EXPENSE', account: 'BANK_CARD', categoryName: 'Yaxlitlash farqi' });
    expect(Number(rnd!.amount)).toBe(1_000);
    expect(Number(ok.data.deal.actualPaidAmount)).toBe(3_501_000);
    await ledger.deleteDds(rnd!.id); // quyidagi qoldiq tekshiruvi faqat chekni hisoblaydi
    expect(ok.data.deal.approvalStatus).toBe('APPROVED');
    expect(ok.data.deal.approvedBy.id).toBe(users.admin.id);
    expect(ok.data.check.created).toBe(true);
    expect(Number(ok.data.check.transaction.amount)).toBe(3_500_000);
    expect(ok.data.check.transaction).toMatchObject({ type: 'EXPENSE', account: 'BANK_CARD', source: 'DEAL_CHECK', dealId: id });
    expect(ok.data.balances.BANK_CARD).toBe(balBefore.BANK_CARD - 3_501_000);
    expect(ok.data.deal.checkExpense).toMatchObject({ amount: 3_500_000, account: 'BANK_CARD' });

    // ikkinchi marta tasdiqlash → 409
    expect((await api('admin', 'POST', `/api/deals/${id}/approve`, { overrideReason: 'integratsion sinov' })).status).toBe(409);

    const after = await totalsFor('admin', store.id);
    expect(after.dealCount).toBe(1);
    expect(after.totalWithdrawn).toBe(5_000_000);
    expect(after.totalCalculatedAmount).toBe(3_500_000);

    // "Rasxod qilish" qayta bosilsa dublikat yozilmaydi
    const again = await api('admin', 'POST', `/api/deals/${id}/expense-to-dds`, { amount: 3_500_000, account: 'CASH' });
    expect(again.status).toBe(200);
    expect(again.data.created).toBe(false);
    expect(again.data.transaction.id).toBe(ok.data.check.transaction.id);
    expect(again.data.balances.BANK_CARD).toBe(balBefore.BANK_CARD - 3_500_000);
    expect(await prisma.ddsTransaction.count({ where: { dealId: id } })).toBe(1);

    // operator endi tasdiqlangan bitimni tahrirlay ham, o'chira ham olmaydi
    expect((await api('opA', 'PUT', `/api/deals/${id}`, { note: 'x' })).status).toBe(403);
    expect((await api('opA', 'DELETE', `/api/deals/${id}`)).status).toBe(403);
    // boshqa rollar (VIEWER) o'chira olmaydi
    expect((await api('viewer', 'DELETE', `/api/deals/${id}`)).status).toBe(403);
  });

  it('expense-to-dds: idempotent (ketma-ket va parallel), rollar, hisob turi tekshiruvi', async () => {
    const created = await api('admin', 'POST', '/api/deals', dealBody({ calculatedAmount: 1_200_000 }));
    expect(created.status).toBe(201);
    expect(created.data.approvalStatus).toBe('APPROVED');
    const id = created.data.id;
    expect(await prisma.ddsTransaction.count({ where: { dealId: id } })).toBe(0);

    expect((await api('opA', 'POST', `/api/deals/${id}/expense-to-dds`, { account: 'CASH' })).status).toBe(403);
    expect((await api('viewer', 'POST', `/api/deals/${id}/expense-to-dds`, { account: 'CASH' })).status).toBe(403);
    const bad = await api('admin', 'POST', `/api/deals/${id}/expense-to-dds`, { amount: 1_200_000, account: 'KASSA' });
    expect(bad.status).toBe(400);
    expect(bad.data.error).toContain('CASH');
    expect((await api('admin', 'POST', `/api/deals/${id}/expense-to-dds`, { amount: 'abc' })).status).toBe(400);
    expect((await api('admin', 'POST', '/api/deals/00000000-0000-0000-0000-000000000000/expense-to-dds', {})).status).toBe(404);

    const balBefore = await ledger.getAccountBalances();
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map(() => api('cashier', 'POST', `/api/deals/${id}/expense-to-dds`, { amount: 1_200_000, account: 'cash' }))
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(results.filter((r) => r.data.created).length).toBe(1);
    expect(new Set(results.map((r) => r.data.transaction.id)).size).toBe(1);

    const rows = await prisma.ddsTransaction.findMany({ where: { dealId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'EXPENSE', account: 'CASH', source: 'DEAL_CHECK', expenseType: 'COGS' });
    expect(Number(rows[0].amount)).toBe(1_200_000);
    // chiqim bugungi sana-vaqt bilan yoziladi (bitimning eski sanasi bilan emas)
    expect(Date.now() - rows[0].dateTime.getTime()).toBeLessThan(120_000);
    const balAfter = await ledger.getAccountBalances();
    expect(balAfter.CASH).toBe(balBefore.CASH - 1_200_000);

    const last = await api('admin', 'POST', `/api/deals/${id}/expense-to-dds`, { account: 'CASH' });
    expect(last.status).toBe(200);
    expect(last.data).toMatchObject({ created: false, skippedReason: null });
    expect(last.data.balances.CASH).toBe(balAfter.CASH);
  });

  it("Qodir aka cheki xarajatga olinmaydi; mijozga berilgan summa 0 bo'lsa ham yozilmaydi", async () => {
    const qodir = await api('admin', 'POST', '/api/deals', dealBody({ storeId: qodirStore.id, autoDdsExpense: true }));
    expect(qodir.status).toBe(201);
    expect(qodir.data.checkExpenseResult).toMatchObject({ created: false });
    const r = await api('admin', 'POST', `/api/deals/${qodir.data.id}/expense-to-dds`, { amount: 3_500_000, account: 'CASH' });
    expect(r.status).toBe(200);
    expect(r.data.created).toBe(false);
    expect(r.data.transaction).toBeNull();
    expect(r.data.skippedReason).toContain('Qodir aka');
    expect(r.data.balances).toHaveProperty('total');
    expect(await prisma.ddsTransaction.count({ where: { dealId: qodir.data.id } })).toBe(0);

    const zero = await api('admin', 'POST', '/api/deals', dealBody({ calculatedAmount: 0 }));
    const z = await api('admin', 'POST', `/api/deals/${zero.data.id}/expense-to-dds`, {
      amount: Number(zero.data.totalPurchaseCost),
      account: 'CASH',
    });
    expect(z.status).toBe(200);
    expect(z.data.created).toBe(false);
    expect(z.data.skippedReason).toBeTruthy();
    expect(await prisma.ddsTransaction.count({ where: { dealId: zero.data.id } })).toBe(0);
  });

  it("kassir pul berayotganda chekni o'zi tasdiqlaydi: chiqim DDS'ga yoziladi; rad eta olmaydi; rad etilganni tasdiqlay olmaydi", async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const mkDeal = async () => {
      const r = await api('opA', 'POST', '/api/deals', dealBody());
      expect(r.status).toBe(201);
      expect((await api('opA', 'POST', `/api/deals/${r.data.id}/attachments`, { kind: 'CONTRACT', fileName: 's.png', mimeType: 'image/png', dataBase64: png })).status).toBe(201);
      return r.data as { id: string; calculatedAmount: number };
    };
    const d = await mkDeal();
    // faktik summa farqi katta — kassirda sabab bilan o'tkazish yo'q
    const far = await api('cashier', 'POST', `/api/deals/${d.id}/approve`, { account: 'CASH', actualPaidAmount: Number(d.calculatedAmount) + 500_000, overrideReason: 'integratsion sinov' });
    expect(far.status).toBe(400);
    expect(far.data).toMatchObject({ code: 'PAYOUT_DIFF', overridable: false });

    const ok = await api('cashier', 'POST', `/api/deals/${d.id}/approve`, { account: 'CASH' });
    expect(ok.status).toBe(200);
    expect(ok.data.deal.approvalStatus).toBe('APPROVED');
    expect(ok.data.deal.approvedBy.id).toBe(users.cashier.id);
    expect(ok.data.check.transaction).toMatchObject({ type: 'EXPENSE', account: 'CASH', source: 'DEAL_CHECK', dealId: d.id });

    // rad etish — faqat admin; admin rad etgan chekni kassir tasdiqlay olmaydi
    const d2 = await mkDeal();
    expect((await api('cashier', 'POST', `/api/deals/${d2.id}/reject`, { reason: 'x' })).status).toBe(403);
    expect((await api('admin', 'POST', `/api/deals/${d2.id}/reject`, { reason: "Summa noto'g'ri" })).status).toBe(200);
    expect((await api('cashier', 'POST', `/api/deals/${d2.id}/approve`, { account: 'CASH' })).status).toBe(403);
    expect(await prisma.ddsTransaction.count({ where: { dealId: d2.id } })).toBe(0);

    // keyingi testlar sanog'i buzilmasin — ikkala chek o'chiriladi (chiqim ham qaytadi)
    for (const x of [d, d2]) {
      expect((await api('admin', 'DELETE', `/api/deals/${x.id}`, { editReason: 'integratsion sinov tozalash' })).status).toBe(200);
    }
    expect(await prisma.ddsTransaction.count({ where: { dealId: d.id } })).toBe(0);
  });

  it("admin yaratgan bitim + autoDdsExpense: darhol APPROVED va chiqim bir marta yoziladi", async () => {
    const r = await api('admin', 'POST', '/api/deals', dealBody({ calculatedAmount: 700_000, autoDdsExpense: true, ddsAccount: 'BANK_CARD' }));
    expect(r.status).toBe(201);
    expect(r.data.approvalStatus).toBe('APPROVED');
    expect(r.data.checkExpenseResult).toMatchObject({ created: true });
    expect(r.data.checkExpense).toMatchObject({ amount: 700_000, account: 'BANK_CARD' });
    const again = await api('admin', 'POST', `/api/deals/${r.data.id}/expense-to-dds`, { account: 'CASH' });
    expect(again.data.created).toBe(false);
    expect(await prisma.ddsTransaction.count({ where: { dealId: r.data.id } })).toBe(1);
  });

  it("chek chiqimi moliya bilan mos (12.12.2026): summa o'zgarsa farq yoziladi, chek o'chsa chiqim ham o'chadi", async () => {
    const cashBal = async () => Number((await prisma.accountBalance.findUnique({ where: { account: 'CASH' } }))?.balance || 0);
    const before = await cashBal();
    const r = await api('opA', 'POST', '/api/deals', dealBody());
    expect(r.status).toBe(201);
    const id = r.data.id;
    // kassir faktik 3 480 000 berdi (hisoblangan 3 500 000) → chek 3 500 000 + yaxlitlash kirimi 20 000
    const ap = await api('admin', 'POST', `/api/deals/${id}/approve`, { overrideReason: 'integratsion sinov', actualPaidAmount: 3_480_000, account: 'CASH' });
    expect(ap.status).toBe(200);
    const net = async () => {
      const rows = await prisma.ddsTransaction.findMany({ where: { dealId: id } });
      return rows.reduce((s, x) => s + (x.type === 'EXPENSE' ? 1 : -1) * Number(x.amount), 0);
    };
    expect(await net()).toBe(3_480_000);
    expect(await cashBal()).toBe(before - 3_480_000);

    // admin foizni o'zgartirdi: mijozga +100 000 → jami chiqim 3 580 000 (chek qatori o'zgarmaydi, farq — bitta qator)
    const up = await api('admin', 'PUT', `/api/deals/${id}`, { calculatedAmount: 3_600_000, editReason: 'foiz ozgardi' });
    expect(up.status).toBe(200);
    expect(up.data.expenseAdjusted).toBe(100_000);
    expect(await net()).toBe(3_580_000);
    expect(await prisma.ddsTransaction.count({ where: { dealId: id, source: 'DEAL_CHECK' } })).toBe(1);
    const rounding = await prisma.ddsTransaction.findMany({ where: { dealId: id, source: 'DEAL_ROUNDING' } });
    expect(rounding).toHaveLength(1);
    expect(rounding[0]).toMatchObject({ type: 'EXPENSE' });
    expect(Number(rounding[0].amount)).toBe(80_000);
    // qaytib 3 480 000 ga tushirildi → yaxlitlash qatori 0 bo'lib o'chadi
    await api('admin', 'PUT', `/api/deals/${id}`, { calculatedAmount: 3_480_000, editReason: 'yana tuzatildi' });
    expect(await net()).toBe(3_460_000);
    // summa o'zgarmagan tahrir chiqimga tegmaydi
    const same = await api('admin', 'PUT', `/api/deals/${id}`, { note: 'izoh', editReason: 'faqat izoh' });
    expect(same.data.expenseAdjusted).toBeUndefined();
    expect(await net()).toBe(3_460_000);

    // o'chirish: chiqim ham o'chadi, kassa qaytadi
    const del = await api('admin', 'DELETE', `/api/deals/${id}`);
    expect(del.status).toBe(200);
    expect(del.data.expenseRemoved).toBe(3_460_000);
    expect(await prisma.ddsTransaction.count({ where: { dealId: id } })).toBe(0);
    expect(await prisma.ddsTransaction.count({ where: { description: { contains: `#${r.data.dealNumber} ` } } })).toBe(0);
    expect(await cashBal()).toBe(before);
  });

  it("chek o'chirilganda 'pul berilgan' belgisi bilan chiqim moliyada qoladi", async () => {
    const r = await api('admin', 'POST', '/api/deals', dealBody({ calculatedAmount: 650_000, autoDdsExpense: true, ddsAccount: 'CASH' }));
    expect(r.status).toBe(201);
    const txId = r.data.checkExpense.id;
    const del = await api('admin', 'DELETE', `/api/deals/${r.data.id}`, { keepExpense: true });
    expect(del.status).toBe(200);
    expect(del.data.expenseRemoved).toBe(0);
    const row = await prisma.ddsTransaction.findUnique({ where: { id: txId } });
    expect(row).toMatchObject({ dealId: null });
    expect(Number(row!.amount)).toBe(650_000);
  });

  it("admin chekni chiqimsiz saqlasa — sabab majburiy (Qodir akada so'ralmaydi)", async () => {
    process.env.NO_EXPENSE_CHECK = 'on';
    try {
      const noReason = await api('admin', 'POST', '/api/deals', dealBody({ calculatedAmount: 900_000 }));
      expect(noReason.status).toBe(400);
      expect(noReason.data.code).toBe('NO_EXPENSE_REASON');
      const ok = await api('admin', 'POST', '/api/deals', dealBody({ calculatedAmount: 900_000, noExpenseReason: "pul do'kondan berilmadi" }));
      expect(ok.status).toBe(201);
      expect(await prisma.ddsTransaction.count({ where: { dealId: ok.data.id } })).toBe(0);
      const ov = await prisma.auditLog.findMany({ where: { entityId: ok.data.id, action: 'OVERRIDE' } });
      expect(JSON.stringify(ov.map((o) => o.newValues))).toContain("pul do'kondan berilmadi");
      const qodir = await api('admin', 'POST', '/api/deals', dealBody({ calculatedAmount: 900_000, storeId: qodirStore.id }));
      expect(qodir.status).toBe(201);
      for (const id of [ok.data.id, qodir.data.id]) await api('admin', 'DELETE', `/api/deals/${id}`);
    } finally {
      delete process.env.NO_EXPENSE_CHECK;
    }
  });

  it("tasdiqlangan chek: faqat admin, sabab bilan; tarix (kim, maydon, eski → yangi, sabab); pul o'zgarsa adminlarga xabar", async () => {
    const notif = await import('../src/services/notification.service');
    const r = await api('opA', 'POST', '/api/deals', dealBody());
    expect(r.status).toBe(201);
    const id = r.data.id;
    expect((await api('admin', 'POST', `/api/deals/${id}/approve`, { overrideReason: 'integratsion sinov' })).status).toBe(200);

    // kassir (avval mumkin edi) va operator — 403
    expect((await api('cashier', 'PUT', `/api/deals/${id}`, { note: 'x' })).status).toBe(403);
    expect((await api('opA', 'PUT', `/api/deals/${id}`, { note: 'x' })).status).toBe(403);
    // admin sababsiz — 400 EDIT_REASON
    const noReason = await api('admin', 'PUT', `/api/deals/${id}`, { calculatedAmount: 3_400_000 });
    expect(noReason.status).toBe(400);
    expect(noReason.data.code).toBe('EDIT_REASON');

    (notif.notifyAdmins as any).mockClear();
    const ok = await api('admin', 'PUT', `/api/deals/${id}`, { calculatedAmount: 3_400_000, editReason: 'mijoz bilan qayta kelishildi' });
    expect(ok.status).toBe(200);
    expect(notif.notifyAdmins).toHaveBeenCalledTimes(1);
    const msg = (notif.notifyAdmins as any).mock.calls[0][0];
    expect(msg.lines.join('\n')).toContain('Mijozga: 3 500 000 → 3 400 000');

    const hist = await api('admin', 'GET', `/api/deals/${id}/history`);
    expect(hist.status).toBe(200);
    const upd = hist.data.find((h: any) => h.action === 'UPDATE');
    expect(upd).toMatchObject({ reason: 'mijoz bilan qayta kelishildi', by: expect.any(String) });
    expect(upd.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'calculatedAmount', fromText: '3 500 000', toText: '3 400 000' })])
    );
    expect(hist.data.map((h: any) => h.action)).toEqual(expect.arrayContaining(['CREATE', 'APPROVE', 'UPDATE']));
    // keyingi testlardagi operator KPI hisobiga aralashmasin
    expect((await api('admin', 'DELETE', `/api/deals/${id}`)).status).toBe(200);
  });

  it("do'kon — provayder: Trust 1 faqat Trust do'konida (har doim); ro'yxat tekshiruvi yoqilganda ishlaydi", async () => {
    const trustElsewhere = await api('opA', 'POST', '/api/deals', dealBody({ storeId: store.id, providerId: trustProvider.id }));
    expect(trustElsewhere.status).toBe(400);
    expect(trustElsewhere.data.code).toBe('STORE_PROVIDER');

    expect((await api('opA', 'GET', '/api/control/pairs')).status).toBe(403);
    expect((await api('admin', 'POST', '/api/control/pairs', { pairs: [{ storeId: store.id, providerId: provider.id }] })).status).toBe(201);
    const listed = await api('admin', 'GET', '/api/control/pairs');
    const mine = listed.data.pairs.find((p: any) => p.storeId === store.id && p.providerId === provider.id);
    expect(mine).toBeTruthy();
    try {
      expect((await api('admin', 'POST', '/api/control/pairs/check', { enabled: true })).data.enabled).toBe(true);
      const bad = await api('opA', 'POST', '/api/deals', dealBody({ storeId: qodirStore.id }));
      expect(bad.status).toBe(400);
      expect(bad.data.error).toMatch(/ishlamaydi/);
      const good = await api('opA', 'POST', '/api/deals', dealBody());
      expect(good.status).toBe(201);
      expect((await api('opA', 'DELETE', `/api/deals/${good.data.id}`)).status).toBe(200);
    } finally {
      await api('admin', 'POST', '/api/control/pairs/check', { enabled: false });
      await api('admin', 'DELETE', `/api/control/pairs/${mine.id}`);
    }
  });

  it("Yandex Split: agentlik/operator avtomatik Apple, agentga 0, diskont to'liq foyda", async () => {
    const ya = await ensureByName('provider', 'Yandex Split');
    let apple = await prisma.agency.findFirst({ where: { name: 'Apple' }, include: { agents: true } });
    const createdApple = !apple;
    if (!apple) apple = await prisma.agency.create({ data: { name: 'Apple', agents: { create: [{ name: 'Apple' }] } }, include: { agents: true } });
    try {
      // registrator emas — operator: o'z agentligi o'rniga Apple qo'yiladi
      const r = await api('opA', 'POST', '/api/deals', dealBody({ providerId: ya.id, calculatedAmount: 3_500_000 }));
      expect(r.status, JSON.stringify(r.data)).toBe(201);
      expect(r.data.agencyId).toBe(apple.id);
      expect(r.data.agentId).toBe(apple.agents.find((a) => a.name === 'Apple')!.id);
      const row = await prisma.deal.findUnique({ where: { id: r.data.id } });
      expect(Number(row!.agentAmount)).toBe(0);
      expect(Number(row!.profit)).toBe(1_500_000);
      expect((await api('opA', 'DELETE', `/api/deals/${r.data.id}`)).status).toBe(200);
    } finally {
      if (createdApple) {
        await prisma.agent.deleteMany({ where: { agencyId: apple.id } });
        await prisma.agency.delete({ where: { id: apple.id } });
      }
    }
  });

  it('sverka akti: qo\'lda summa va CSV vipiska bilan solishtirish', async () => {
    const created = await api('admin', 'POST', '/api/deals', dealBody({ contractNumber: `${TAG}-recon` }));
    expect(created.status).toBe(201);
    const day = String(DAY_MARKER).slice(0, 10);
    expect((await api('opA', 'POST', '/api/control/recon', {})).status).toBe(403);
    expect((await api('admin', 'POST', '/api/control/recon', { providerId: provider.id, startDate: day, endDate: day })).status).toBe(400);

    const manual = await api('admin', 'POST', '/api/control/recon', { providerId: provider.id, startDate: day, endDate: day, providerTotal: 1_000 });
    expect(manual.status).toBe(201);
    expect(manual.data.result.compared).toBe(false);
    expect(manual.data.result.ourDeals.some((d: any) => d.dealNumber === created.data.dealNumber)).toBe(true);

    const csv = `Sana;Summa;Shartnoma\n${day.split('-').reverse().join('.')};5 000 000;${TAG}-recon\n${day.split('-').reverse().join('.')};777;X-1\n`;
    const dataBase64 = Buffer.from(csv).toString('base64');
    const parsed = await api('admin', 'POST', '/api/control/recon/parse', { fileName: 'v.csv', dataBase64 });
    expect(parsed.data.guess).toMatchObject({ date: 0, amount: 1, contract: 2 });
    const run = await api('admin', 'POST', '/api/control/recon', {
      providerId: provider.id, startDate: day, endDate: day, file: { fileName: 'v.csv', mimeType: 'text/csv', dataBase64 }, mapping: parsed.data.guess,
    });
    expect(run.status).toBe(201);
    expect(run.data.result.compared).toBe(true);
    expect(run.data.result.matched).toEqual(expect.arrayContaining([expect.objectContaining({ dealNumber: created.data.dealNumber, by: 'contract' })]));
    expect(run.data.result.providerOnly).toEqual([expect.objectContaining({ providerAmount: 777 })]);
    expect((await api('admin', 'GET', `/api/control/recon/${run.data.id}/file`)).status).toBe(200);
    expect((await api('admin', 'GET', '/api/control/recon')).data.length).toBeGreaterThanOrEqual(2);
    await prisma.reconciliationAct.deleteMany({ where: { id: { in: [manual.data.id, run.data.id] } } });
    expect((await api('admin', 'DELETE', `/api/deals/${created.data.id}`)).status).toBe(200);
  });

  it("Kaizen vazifalari: berish → boshlash → topshirish → qaytarish/tasdiqlash, takrorlanish, izoh, ko'rinish", async () => {
    const notif = await import('../src/services/notification.service');
    (notif.notifyUser as any).mockClear();
    // TZ 3.2: natija mezoni va muddat majburiy
    expect((await api('opA', 'POST', '/api/kaizen/tasks', { title: 'x', assigneeId: users.opB.id })).status).toBe(400);
    // TZ 3.1: operator boshqa operatorga VAZIFA bera olmaydi — bu "So'rov" bo'lib yoziladi (klient turini tanlay olmaydi)
    const request = await api('opA', 'POST', '/api/kaizen/tasks', {
      title: `${TAG} so'rov`, assigneeId: users.opB.id, criterion: 'Javob yozilgan', dueDate: '2099-01-01T10:00', priority: 'ORTA', kind: 'TASK',
    });
    expect(request.status).toBe(201);
    expect(request.data.kind).toBe('REQUEST');
    // so'rovni ijrochi sabab bilan rad etadi
    expect((await api('opB', 'POST', `/api/kaizen/tasks/${request.data.id}/reject`, {})).status).toBe(400);
    expect((await api('opB', 'POST', `/api/kaizen/tasks/${request.data.id}/reject`, { note: 'Bu mening ishim emas' })).data.task.status).toBe('RAD');
    const created = await api('admin', 'POST', '/api/kaizen/tasks', {
      title: `${TAG} kassani topshirish`, assigneeId: users.opA.id, criterion: 'Kassa topshirildi, akt biriktirilgan', dueDate: '2099-01-01T10:00', recurrence: 'DAILY', priority: 'YUQORI',
    });
    expect(created.data.kind).toBe('TASK');
    expect(created.status).toBe(201);
    expect(notif.notifyUser).toHaveBeenCalledWith(users.opA.id, expect.objectContaining({ title: 'Sizga yangi vazifa' }));
    const id = created.data.id;
    // ko'rinish: opA o'zinikini ko'radi, opB ko'rmaydi
    expect((await api('opA', 'GET', '/api/kaizen/tasks?scope=mine')).data.some((t: any) => t.id === id)).toBe(true);
    expect((await api('opB', 'GET', '/api/kaizen/tasks')).data.some((t: any) => t.id === id)).toBe(false);
    // admin tasdiqlay olmaydi (hali topshirilmagan), opA o'zi tasdiqlay olmaydi
    expect((await api('admin', 'POST', `/api/kaizen/tasks/${id}/approve`, {})).status).toBe(403);
    expect((await api('opA', 'POST', `/api/kaizen/tasks/${id}/start`, {})).data.task.status).toBe('JARAYONDA');
    expect((await api('opA', 'POST', `/api/kaizen/tasks/${id}/submit`, { note: 'topshirdim' })).data.task.status).toBe('TEKSHIRUVDA');
    expect((await api('opA', 'POST', `/api/kaizen/tasks/${id}/approve`, {})).status).toBe(403);
    expect((await api('admin', 'POST', `/api/kaizen/tasks/${id}/return`, {})).status).toBe(400);
    expect((await api('admin', 'POST', `/api/kaizen/tasks/${id}/return`, { note: 'summa mos emas' })).data.task.status).toBe('QAYTARILDI');
    // topshirishda izoh yoki fayl majburiy (TZ 3.3)
    expect((await api('opA', 'POST', `/api/kaizen/tasks/${id}/submit`, {})).status).toBe(400);
    await api('opA', 'POST', `/api/kaizen/tasks/${id}/submit`, { note: 'tuzatdim' });
    const ok = await api('admin', 'POST', `/api/kaizen/tasks/${id}/approve`, {});
    expect(ok.data.task.status).toBe('BAJARILDI');
    // takrorlanuvchi: keyingi kunga yangi vazifa
    expect(ok.data.next).toMatchObject({ status: 'YANGI', assigneeId: users.opA.id, recurrence: 'DAILY' });
    expect(new Date(ok.data.next.dueDate).getTime() - new Date(ok.data.task.dueDate).getTime()).toBe(86_400_000);
    // izoh va fayl
    const c = await api('opA', 'POST', `/api/kaizen/tasks/${id}/comments`, { text: 'rasm', fileName: 'a.txt', mimeType: 'text/plain', dataBase64: Buffer.from('salom').toString('base64') });
    expect(c.status).toBe(201);
    const list = await api('admin', 'GET', `/api/kaizen/tasks/${id}/comments`);
    expect(list.data.map((x: any) => x.text)).toEqual(expect.arrayContaining(['Qaytarildi: summa mos emas', 'rasm']));
    expect((await api('admin', 'GET', `/api/kaizen/tasks/${id}/comments/${c.data.id}/file`)).data).toBe('salom');
    // natija
    const st = await api('admin', 'GET', '/api/kaizen/stats');
    expect(st.data.people.find((p: any) => p.userId === users.opA.id).tasks.done).toBeGreaterThanOrEqual(1);
  });

  it("Kaizen taklifi: xodim yozadi → rahbar qabul qiladi (vazifa) → bajariladi → TEKSHIRUV → JORIY", async () => {
    const idea = await api('opA', 'POST', '/api/kaizen/ideas', { title: `${TAG} model ro'yxatda yo'q`, problem: 'Registrator modelni topa olmadi', whys: ['Katalogda yo\'q', 'Hech kim yangilamaydi', ''], rootCause: "Katalog egasi yo'q" });
    expect(idea.status).toBe(201);
    expect(idea.data.whys).toEqual(["Katalogda yo'q", 'Hech kim yangilamaydi']);
    expect((await api('opA', 'POST', `/api/kaizen/ideas/${idea.data.id}/accept`, {})).status).toBe(403);
    const acc = await api('admin', 'POST', `/api/kaizen/ideas/${idea.data.id}/accept`, { assigneeId: users.opB.id, dueDate: '2026-12-01' });
    expect(acc.data.stage).toBe('QABUL');
    const taskId = acc.data.tasks[0].id;
    await api('opB', 'POST', `/api/kaizen/tasks/${taskId}/start`, {});
    expect((await api('admin', 'GET', '/api/kaizen/ideas')).data.find((i: any) => i.id === idea.data.id).stage).toBe('BAJARILMOQDA');
    await api('opB', 'POST', `/api/kaizen/tasks/${taskId}/submit`, { note: 'katalog yangilandi' });
    await api('admin', 'POST', `/api/kaizen/tasks/${taskId}/approve`, {});
    expect((await api('admin', 'GET', '/api/kaizen/ideas')).data.find((i: any) => i.id === idea.data.id).stage).toBe('TEKSHIRUV');
    expect((await api('admin', 'POST', `/api/kaizen/ideas/${idea.data.id}/stage`, { stage: 'JORIY' })).status).toBe(400);
    const done = await api('admin', 'POST', `/api/kaizen/ideas/${idea.data.id}/stage`, { stage: 'JORIY', result: "Katalogga 12 model qo'shildi, xato yo'qoldi" });
    expect(done.data.stage).toBe('JORIY');
  });

  it('nazorat hisobotlari: tovar kutish va registrator xatolari', async () => {
    const aw = await api('admin', 'GET', '/api/control/awaiting-goods');
    expect(aw.status).toBe(200);
    expect(aw.data).toMatchObject({ staleDays: 3, totals: expect.objectContaining({ count: expect.any(Number) }) });
    expect((await api('opA', 'GET', '/api/control/awaiting-goods')).status).toBe(403);
    const re = await api('admin', 'GET', '/api/control/registrator-errors?month=2026-11');
    expect(re.status).toBe(200);
    expect(Array.isArray(re.data.rows)).toBe(true);
    expect((await api('admin', 'GET', '/api/control/registrator-errors?month=2026-13')).status).toBe(400);
  });

  it("omborga qabul: IMEI majburiy (15 raqam, Luhn, takrorlanmaydi); shartnoma raqami takrorlanmaydi", async () => {
    const PHONE = { productName: 'iPhone 17 Pro Max 256GB Silver', color: 'Silver', storageGb: '256GB' };
    const a = await api('opA', 'POST', '/api/deals', dealBody({ contractNumber: `${TAG}-imei-a`, productName: undefined, items: [PHONE] }));
    expect(a.status).toBe(201);
    // shu shartnoma raqami bilan ikkinchi chek — 400 (bo'shliq/harf farqi ham bir xil hisoblanadi)
    const dup = await api('opA', 'POST', '/api/deals', dealBody({ contractNumber: ` ${TAG}-IMEI-A `.toLowerCase() }));
    expect(dup.status).toBe(400);
    expect(dup.data.code).toBe('CONTRACT_DUPLICATE');

    const toWh = (body: Record<string, unknown>) =>
      api('admin', 'PUT', `/api/deals/${a.data.id}`, { status: 'IN_WAREHOUSE', statusChangeReason: 'qabul', ...body });
    const noImei = await toWh({});
    expect(noImei.status).toBe(400);
    expect(noImei.data.code).toBe('IMEI_RULE');
    const badLuhn = await toWh({ items: [{ ...PHONE, imei1: '490154203237519' }] });
    expect(badLuhn.data.error).toMatch(/nazorat raqami/);
    const ok = await toWh({ items: [{ ...PHONE, imei1: '490154203237518' }] });
    expect(ok.status).toBe(200);

    // Maishiy texnika (telefon emas) omborga IMEI'siz qabul qilinadi (egasi, 01.12.2026)
    const tech = await api('opA', 'POST', '/api/deals', dealBody({ contractNumber: `${TAG}-imei-tech`, productName: undefined, items: [{ productName: 'Kir mashina LG' }] }));
    expect(tech.status).toBe(201);
    const techWh = await api('admin', 'PUT', `/api/deals/${tech.data.id}`, { status: 'IN_WAREHOUSE', statusChangeReason: 'qabul' });
    expect(techWh.status).toBe(200);
    expect((await api('admin', 'DELETE', `/api/deals/${tech.data.id}`)).status).toBe(200);

    const b = await api('opA', 'POST', '/api/deals', dealBody({ contractNumber: `${TAG}-imei-b` }));
    const again = await api('admin', 'PUT', `/api/deals/${b.data.id}`, {
      status: 'IN_WAREHOUSE',
      statusChangeReason: 'qabul',
      items: [{ productName: 'Noutbuk Test', imei1: '490154203237518' }],
    });
    expect(again.status).toBe(400);
    expect(again.data.error).toMatch(/allaqachon/);
    for (const id of [a.data.id, b.data.id]) expect((await api('admin', 'DELETE', `/api/deals/${id}`)).status).toBe(200);
  });

  it("tovar kiritish cheklovi: katalogdan nom, telefonda rang+xotira, yozilgan IMEI darhol tekshiriladi; admin sabab bilan o'tkazadi", async () => {
    // Har ishga tushishda yangi, Luhn bo'yicha to'g'ri IMEI
    const luhnImei = () => {
      const body = '35' + String(Date.now()).slice(-8) + String(Math.floor(Math.random() * 1e4)).padStart(4, '0');
      let sum = 0;
      for (let i = 0; i < 14; i++) {
        let d = Number(body[13 - i]);
        if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
        sum += d;
      }
      return body + String((10 - (sum % 10)) % 10);
    };
    const imei = luhnImei();
    const post = (items: unknown[], extra: Record<string, unknown> = {}, who: 'opA' | 'admin' = 'opA') =>
      api(who, 'POST', '/api/deals', dealBody({ contractNumber: `${TAG}-prod-${Math.random()}`, productName: undefined, items, ...extra }));

    const junk = await post([{ productName: '17 pro max' }]);
    expect(junk.status).toBe(400);
    expect(junk.data).toMatchObject({ code: 'PRODUCT_RULE', overridable: false });
    const noSpecs = await post([{ productName: 'iPhone 17 Pro Max', color: '', storageGb: '' }]);
    expect(noSpecs.data.code).toBe('PRODUCT_RULE');
    expect(noSpecs.data.error).toMatch(/xotira va rang/);
    const emptyCat = await post([{ productName: 'Noutbuk -' }]);
    expect(emptyCat.data.code).toBe('PRODUCT_RULE');
    const badImei = await post([{ productName: 'iPhone 17 Pro Max 256GB Silver', color: 'Silver', storageGb: '256GB', imei1: '12345' }]);
    expect(badImei.data.code).toBe('IMEI_RULE');

    const ok = await post([{ productName: 'iPhone 17 Pro Max 256GB Silver', color: 'Silver', storageGb: '256GB', imei1: imei }]);
    expect(ok.status).toBe(201);
    const dup = await post([{ productName: 'Kir mashina LG', imei1: imei }]);
    expect(dup.data.code).toBe('IMEI_RULE');
    expect(dup.data.error).toMatch(/allaqachon/);

    // Tahrir: o'zgarmagan eski nom tekshirilmaydi; yangi noto'g'ri qator rad etiladi
    await prisma.dealItem.updateMany({ where: { dealId: ok.data.id }, data: { productName: 'eski nom' } });
    const keep = await api('opA', 'PUT', `/api/deals/${ok.data.id}`, { items: [{ productName: 'eski nom', color: 'Silver', storageGb: '256GB', imei1: imei }] });
    expect(keep.status).toBe(200);
    const addJunk = await api('opA', 'PUT', `/api/deals/${ok.data.id}`, { items: [{ productName: 'eski nom', color: 'Silver', storageGb: '256GB', imei1: imei }, { productName: '-' }] });
    expect(addJunk.data.code).toBe('PRODUCT_RULE');

    // Ro'yxatda yo'q tovar qo'lda yoziladi — hamma rollarga (01.12); to'ldirgich nomni admin faqat sabab bilan o'tkazadi
    const manual = await post([{ productName: 'Changyutgich Dyson V15' }]);
    expect(manual.status).toBe(201);
    expect((await api('admin', 'DELETE', `/api/deals/${manual.data.id}`)).status).toBe(200);
    const adminNoReason = await post([{ productName: '--' }], { overrideReason: undefined }, 'admin');
    expect(adminNoReason.data).toMatchObject({ code: 'PRODUCT_RULE', overridable: true });
    const adminOk = await post([{ productName: '--' }], {}, 'admin');
    expect(adminOk.status).toBe(201);

    for (const id of [ok.data.id, adminOk.data.id]) expect((await api('admin', 'DELETE', `/api/deals/${id}`)).status).toBe(200);
  });

  it("ilova cheki (Hamroh): mahsulotsiz saqlanadi, yuborilgan tovar e'tiborga olinmaydi, omborga tushmaydi", async () => {
    const app = await ensureByName('provider', 'Hamroh');
    // tovarsiz — oddiy provayderda rad, ilovada qabul
    const plain = await api('admin', 'POST', '/api/deals', dealBody({ productName: undefined, overrideReason: undefined }));
    expect(plain.data.code).toBe('REQUIRED_FIELDS');
    const r = await api('admin', 'POST', '/api/deals', dealBody({ providerId: app.id, productName: undefined }));
    expect(r.status).toBe(201);
    expect(r.data).toMatchObject({ status: 'MONEY_RECEIVED', productName: null, noGoods: true });
    expect(r.data.items).toEqual([]);
    // tovar yuborilsa ham yozilmaydi
    const withItem = await api('admin', 'POST', '/api/deals', dealBody({ providerId: app.id, productName: undefined, items: [{ productName: 'Kir mashina LG' }] }));
    expect(withItem.status).toBe(201);
    expect(withItem.data.items).toEqual([]);
    expect(await prisma.dealItem.count({ where: { dealId: { in: [r.data.id, withItem.data.id] } } })).toBe(0);
    for (const id of [r.data.id, withItem.data.id]) expect((await api('admin', 'DELETE', `/api/deals/${id}`)).status).toBe(200);
  });

  it("Trust bitimi: tasdiqlangach Trust daftariga DEBT (to'liq limit) tushadi; trustDebtAmount (daromad) 16%, limit o'zgarsa yangilanadi, o'chirilsa yo'qoladi", async () => {
    const r = await api('opA', 'POST', '/api/deals', dealBody({ storeId: trustStore.id, providerId: trustProvider.id, withdrawnLimit: 10_000_000, calculatedAmount: 8_000_000 }));
    expect(r.status).toBe(201);
    const id = r.data.id;
    expect(Number(r.data.trustDebtAmount)).toBe(1_600_000);
    expect(await prisma.trustLedgerEntry.count({ where: { dealId: id } })).toBe(0);

    const ok = await api('admin', 'POST', `/api/deals/${id}/approve`, { overrideReason: 'integratsion sinov' });
    expect(ok.status).toBe(200);
    expect(ok.data.trustDebt).toBe(10_000_000);
    let entry = await prisma.trustLedgerEntry.findUnique({ where: { dealId: id } });
    expect(entry).toMatchObject({ type: 'DEBT' });
    expect(Number(entry!.amount)).toBe(10_000_000);

    const upd = await api('admin', 'PUT', `/api/deals/${id}`, { withdrawnLimit: 5_000_000, calculatedAmount: 4_000_000, editReason: 'sinov tahriri' });
    expect(upd.status).toBe(200);
    entry = await prisma.trustLedgerEntry.findUnique({ where: { dealId: id } });
    expect(Number(entry!.amount)).toBe(5_000_000);

    // do'kon/provayder Trust bo'lmay qolsa — qarz yozuvi o'chadi
    const moved = await api('admin', 'PUT', `/api/deals/${id}`, { storeId: store.id, providerId: provider.id, editReason: 'sinov tahriri' });
    expect(moved.status).toBe(200);
    expect(await prisma.trustLedgerEntry.count({ where: { dealId: id } })).toBe(0);
    const back = await api('admin', 'PUT', `/api/deals/${id}`, { storeId: trustStore.id, providerId: trustProvider.id, editReason: 'sinov tahriri' });
    expect(back.status).toBe(200);
    expect(await prisma.trustLedgerEntry.count({ where: { dealId: id } })).toBe(1);

    expect((await api('admin', 'DELETE', `/api/deals/${id}`)).status).toBe(200);
    expect(await prisma.trustLedgerEntry.count({ where: { dealId: id } })).toBe(0);
  });

  it("rad etish: sabab saqlanadi; operator tuzatsa yana tasdiqqa qaytadi; kutilayotganini o'zi o'chira oladi", async () => {
    const r = await api('opA', 'POST', '/api/deals', dealBody());
    const id = r.data.id;
    expect((await api('opA', 'POST', `/api/deals/${id}/reject`, { reason: 'x' })).status).toBe(403);
    const rej = await api('admin', 'POST', `/api/deals/${id}/reject`, { reason: "Summa noto'g'ri" });
    expect(rej.status).toBe(200);
    expect(rej.data.deal).toMatchObject({ approvalStatus: 'REJECTED', rejectReason: "Summa noto'g'ri" });

    // rad etilgan bitimni o'chirib bo'lmaydi (faqat kutilayotganini), lekin tuzatish mumkin
    expect((await api('opA', 'DELETE', `/api/deals/${id}`)).status).toBe(403);
    const fixed = await api('opA', 'PUT', `/api/deals/${id}`, { calculatedAmount: 3_400_000, approvalStatus: 'APPROVED', approvedById: users.opA.id });
    expect(fixed.status).toBe(200);
    expect(fixed.data).toMatchObject({ approvalStatus: 'PENDING_APPROVAL', rejectReason: null, approvedById: null });
    expect(Number(fixed.data.calculatedAmount)).toBe(3_400_000);

    const list = await api('opA', 'GET', '/api/deals?approvalStatus=PENDING_APPROVAL&limit=100');
    expect(list.data.deals.some((d: any) => d.id === id)).toBe(true);
    expect(list.data.deals.every((d: any) => d.approvalStatus === 'PENDING_APPROVAL')).toBe(true);
    expect((await api('opA', 'GET', '/api/deals?approvalStatus=XATO')).status).toBe(400);

    expect((await api('opA', 'DELETE', `/api/deals/${id}`)).status).toBe(200);
    expect(await prisma.deal.count({ where: { id } })).toBe(0);
  });

  it("ko'p mahsulotli bitim: items saqlanadi, eski maydonlar sinxron, PUT da to'liq almashtiriladi", async () => {
    const r = await api('admin', 'POST', '/api/deals', dealBody({
      productName: undefined,
      items: [
        { productName: 'iPhone 15', color: 'Black', storageGb: '256GB', imei1: `${TAG}-A1`, imei2: `${TAG}-A2`, quantity: 1, price: 12_000_000 },
        { productName: 'Galaxy S25', color: 'Blue', storageGb: '128GB', imeiBarcode: `${TAG}-B1`, quantity: 1 }, // 19.12 dan: bitta qator = bitta tovar
      ],
    }));
    expect(r.status).toBe(201);
    const id = r.data.id;
    expect(r.data.items.map((i: any) => [i.position, i.productName, i.quantity])).toEqual([
      [0, 'iPhone 15', 1],
      [1, 'Galaxy S25', 1],
    ]);
    expect(r.data.items[0].price).toBe(12_000_000);
    expect(r.data.productName).toBe('iPhone 15 + Galaxy S25');
    expect(r.data.quantity).toBe(2);
    expect(r.data.imeiBarcode).toBe(`${TAG}-A1`);
    expect(r.data.imei2).toBe(`${TAG}-A2`);
    expect(r.data.deviceItems).toHaveLength(2);
    expect(r.data.deviceItems[1].imeiBarcode).toBe(`${TAG}-B1`);
    expect(await prisma.dealItem.count({ where: { dealId: id } })).toBe(2);

    // ikkinchi qurilmaning IMEI si bo'yicha ham topiladi
    const found = await api('admin', 'GET', `/api/deals?search=${TAG}-B1`);
    expect(found.data.deals.map((d: any) => d.id)).toEqual([id]);

    // eski klient formati (deviceItems) bilan to'liq almashtirish
    const upd = await api('admin', 'PUT', `/api/deals/${id}`, { editReason: 'sinov tahriri',
      deviceItems: [{ id: '1', productName: 'Redmi 13', color: 'Green', storageGb: '128GB', quantity: 1, imeiBarcode: `${TAG}-C1`, imei2: '' }],
    });
    expect(upd.status).toBe(200);
    expect(upd.data.items).toHaveLength(1);
    expect(upd.data.items[0]).toMatchObject({ position: 0, productName: 'Redmi 13', imei1: `${TAG}-C1` });
    expect(upd.data.productName).toBe('Redmi 13');
    expect(upd.data.quantity).toBe(1);
    expect(upd.data.imeiBarcode).toBe(`${TAG}-C1`);
    expect(await prisma.dealItem.count({ where: { dealId: id } })).toBe(1);

    const one = await api('admin', 'GET', `/api/deals/${id}`);
    expect(one.data.items).toHaveLength(1);
    expect(one.data.approvedBy).toMatchObject({ id: users.admin.id, role: 'ADMIN' });
  });

  it("bitim raqami: parallel yaratishda takrorlanmaydi", async () => {
    const results = await Promise.all([1, 2, 3, 4, 5, 6].map(() => api('opB', 'POST', '/api/deals', dealBody())));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(new Set(results.map((r) => r.data.dealNumber)).size).toBe(6);
  });

  it("agent doirasi: o'zi + jamoasi + o'z agentligi; agentlik avtomatik qo'yiladi", async () => {
    const own = await api('agent', 'POST', '/api/deals', dealBody());
    expect(own.status).toBe(201);
    expect(own.data.approvalStatus).toBe('PENDING_APPROVAL');
    expect(own.data.agencyId).toBe(agency.id);

    const team = await api('teamOp', 'POST', '/api/deals', dealBody());
    expect(team.data.agencyId).toBe(agency.id);
    // agentlikka yozilgan, lekin boshqa (admin) kiritgan bitim
    const byAdmin = await api('admin', 'POST', '/api/deals', dealBody({ agencyId: agency.id, withdrawnLimit: 4_000_000, calculatedAmount: 3_000_000 }));

    const list = (await api('agent', 'GET', '/api/deals?limit=200')).data.deals.map((d: any) => d.id);
    expect(list).toContain(own.data.id);
    expect(list).toContain(team.data.id);
    expect(list).toContain(byAdmin.data.id);
    expect(list).toHaveLength(3);

    // jamoa operatori faqat o'zinikini ko'radi
    const teamList = (await api('teamOp', 'GET', '/api/deals?limit=200')).data.deals.map((d: any) => d.id);
    expect(teamList).toEqual([team.data.id]);

    // agent foydasi yig'masi: OPERATOR → 403; AGENT → faqat o'z agentligi, faqat tasdiqlangan bitimlar
    expect((await api('opA', 'GET', '/api/agents/commission-summary')).status).toBe(403);
    expect((await api('opA', 'GET', '/api/agents/deals')).status).toBe(403);
    const summary = await api('agent', 'GET', '/api/agents/commission-summary');
    expect(summary.status).toBe(200);
    expect(summary.data.agencies).toHaveLength(1);
    expect(summary.data.agencies[0]).toMatchObject({ agencyId: agency.id, dealsTotal: 1, dealsToday: 0, dealsMonth: 0 });
    expect(summary.data.agencies[0].total).toBeCloseTo(Number(byAdmin.data.agentAmount), 4);
    // Formula: Yechilgan limit × (Xarid diskonti − Agent foizi); bu do'kon/provayderda agent foizi 0
    expect(Number(byAdmin.data.agentAmount)).toBeCloseTo(4_000_000 * ((4_000_000 - 3_000_000) / 4_000_000 - 0), 4);

    const adminSummary = await api('admin', 'GET', '/api/agents/commission-summary');
    const row = adminSummary.data.agencies.find((a: any) => a.agencyId === agency.id);
    expect(row).toMatchObject({ dealsTotal: 1 });
    expect(row.total).toBeCloseTo(Number(byAdmin.data.agentAmount), 4);

    // agent CRM ro'yxati ham shu doirada: sukut bo'yicha faqat tasdiqlangan
    const crm = await api('agent', 'GET', '/api/agents/deals');
    expect(crm.status).toBe(200);
    expect(crm.data.items.map((i: any) => i.id)).toEqual([byAdmin.data.id]);
    expect(crm.data.items[0]).toMatchObject({ customerName: 'Test Mijozov', customerPhone1: '+998 90 000 00 01', customerPhone2: '+998 90 000 00 02' });
    expect(crm.data.totals.dealCount).toBe(1);
    const crmAll = await api('agent', 'GET', '/api/agents/deals?approvalStatus=all');
    expect(crmAll.data.items).toHaveLength(3);
    expect(crmAll.data.totals.dealCount).toBe(1);
    expect(crm.data.agenciesList.map((a: any) => a.id)).toEqual([agency.id]);
  });

  it("ombor va qarzdorlar: doira + sukut bo'yicha faqat tasdiqlangan; mijoz ismi/telefoni to'liq", async () => {
    const adminInv = await api('admin', 'GET', `/api/inventory?startDate=${DAY}&endDate=${DAY}&storeId=${store.id}`);
    expect(adminInv.status).toBe(200);
    expect(adminInv.data.items.length).toBeGreaterThan(0);
    expect(adminInv.data.items.every((i: any) => i.approvalStatus === 'APPROVED')).toBe(true);
    const sample = adminInv.data.items.find((i: any) => i.customerName);
    expect(sample).toMatchObject({ customerName: 'Test Mijozov', customerPhone1: '+998 90 000 00 01', customerPhone2: '+998 90 000 00 02' });
    expect(typeof sample.dateTimeLabel).toBe('string');

    // opB ning barcha bitimlari kutilmoqda → omborda ko'rinmaydi; approvalStatus=all bilan faqat o'ziniki
    const opInv = await api('opB', 'GET', '/api/inventory');
    expect(opInv.data.items).toEqual([]);
    const opInvAll = await api('opB', 'GET', '/api/inventory?approvalStatus=all');
    expect(opInvAll.data.items).toHaveLength(6);

    // doiradan tashqaridagi tovarni o'zgartirib bo'lmaydi
    const foreignId = adminInv.data.items[0].id;
    expect((await api('opB', 'PUT', `/api/inventory/${foreignId}/status`, { status: 'IN_WAREHOUSE', reason: 'x' })).status).toBe(404);
    expect((await api('opB', 'PUT', `/api/inventory/${foreignId}/sell`, { salePrice: 1, buyerName: 'x' })).status).toBe(404);
    expect((await api('opB', 'DELETE', `/api/inventory/${foreignId}/sale?deletePermanently=true`)).status).toBe(404);
    // tasdiqlanmagan bitimni sotib bo'lmaydi
    expect((await api('opB', 'PUT', `/api/inventory/${opInvAll.data.items[0].id}/sell`, { salePrice: 1000, buyerName: `${TAG} xaridor`, paidAmount: 1000 })).status).toBe(409);

    expect((await api('opB', 'GET', '/api/debtors')).data.items).toEqual([]);
  });

  it("sotuv: mijoz ismi xaridor ismi bilan ustidan yozilmaydi; tushum va qarz to'lovi hisob qoldig'iga tushadi", async () => {
    const created = await api('admin', 'POST', '/api/deals', dealBody({ customerName: 'Asl Mijoz' }));
    const id = created.data.id;
    const buyer = `${TAG} xaridor`;
    const balBefore = await ledger.getAccountBalances();

    const sold = await api('admin', 'PUT', `/api/inventory/${id}/sell`, { salePrice: 6_000_000, buyerName: buyer, paidAmount: 4_000_000, paymentType: 'CASH' });
    expect(sold.status).toBe(200);
    const row = await prisma.deal.findUnique({ where: { id }, include: { buyer: true } });
    expect(row?.customerName).toBe('Asl Mijoz');
    expect(row?.buyer?.name).toBe(buyer);
    expect(Number(row?.debtRemainder)).toBe(2_000_000);
    expect((await ledger.getAccountBalances()).CASH).toBe(balBefore.CASH + 4_000_000);

    const debtors = await api('admin', 'GET', `/api/debtors?search=${encodeURIComponent(buyer)}`);
    expect(debtors.data.items).toHaveLength(1);
    expect(debtors.data.items[0]).toMatchObject({
      debtorName: buyer,
      buyerName: buyer,
      customerName: 'Asl Mijoz',
      customerPhone1: '+998 90 000 00 01',
      customerPhone2: '+998 90 000 00 02',
      debtRemainder: 2_000_000,
    });
    expect(debtors.data.totalDebtSum).toBe(2_000_000);

    // kredit nazorati butun baza bo'yicha ishlaydi, lekin bitim tafsilotlari faqat doiradagilar uchun
    const check = await api('opA', 'GET', `/api/debtors/check-customer?name=${encodeURIComponent(buyer)}`);
    expect(check.data).toMatchObject({ hasDebt: true, totalDebt: 2_000_000, dealsCount: 1 });
    expect(check.data.deals).toEqual([]);

    expect((await api('opA', 'POST', `/api/debtors/${id}/payment`, { amount: 1000 })).status).toBe(404);
    const pay = await api('admin', 'POST', `/api/debtors/${id}/payment`, { amount: 2_000_000, accountType: 'BANK_CARD' });
    expect(pay.status).toBe(200);
    expect(pay.data).toMatchObject({ remainingDebt: 0, isFullyPaid: true });
    const balAfter = await ledger.getAccountBalances();
    expect(balAfter.BANK_CARD).toBe(balBefore.BANK_CARD + 2_000_000);

  });

  it("kpi-details total = swot-daily KPI (test kuni va haqiqiy ma'lumotlar bo'yicha)", async () => {
    const { KPI_METRICS } = await import('../src/routes/deals.routes');
    const ranges = [`startDate=${DAY}&endDate=${DAY}`, 'startDate=2020-01-01&endDate=2100-01-01', 'period=today'];
    for (const who of ['admin', 'agent', 'opA'] as const) {
      for (const range of ranges) {
        const swot = await api(who, 'GET', `/api/deals/swot-daily?${range}`);
        expect(swot.status).toBe(200);
        for (const metric of KPI_METRICS) {
          const det = await api(who, 'GET', `/api/deals/kpi-details?metric=${metric}&${range}`);
          expect(det.status).toBe(200);
          expect(det.data.total).toBe(swot.data.summary[metric]);
          expect(det.data.count).toBe(det.data.deals.length);
          if (metric === 'totalDeals') expect(det.data.deals.length).toBe(swot.data.summary.totalDeals);
          const sum = det.data.deals.reduce((s: number, d: any) => s + d.value, 0);
          expect(Math.abs(sum - det.data.total)).toBeLessThan(0.01);
        }
      }
    }
    const today = (await api('admin', 'GET', '/api/deals/swot-daily')).data;
    const todayDetails = await api('admin', 'GET', `/api/deals/kpi-details?metric=totalLimitVolume&startDate=${today.todayStr}&endDate=${today.todayStr}`);
    expect(todayDetails.data.total).toBe(today.todayKPI.totalLimitVolume);

    expect((await api('admin', 'GET', '/api/deals/kpi-details?metric=boshqa')).status).toBe(400);
    const sample = (await api('admin', 'GET', `/api/deals/kpi-details?metric=totalPayout&startDate=${DAY}&endDate=${DAY}`)).data;
    expect(sample.deals[0]).toHaveProperty('dateTimeLabel');
    expect(sample.deals[0]).toHaveProperty('storeName');
    expect(sample.deals[0]).toHaveProperty('customerPhone1');
    // operator KPI si faqat o'z (tasdiqlangan) bitimlaridan
    const opDeals = (await api('opA', 'GET', `/api/deals/kpi-details?metric=totalDeals&startDate=${DAY}&endDate=${DAY}`)).data;
    expect(opDeals.total).toBe(1);
  });
});
