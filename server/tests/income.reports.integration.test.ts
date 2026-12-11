/**
 * Kirim hisobotlari (Kirim TZ, 11.12.2026) — INTEGRATSION test (faqat lokal baza):
 * storno / ichki o'tkazma yig'indiga kirmaydi, provayder kutilgan − tushgan, bog'lanmagan pullar, Excel, rollar.
 * Sinov yozuvlari 2001-yil sanasi bilan yoziladi va oxirida o'chiriladi (kassa qoldig'i asl holiga qaytadi).
 */
import 'dotenv/config';
import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/middleware/auth.middleware', () => ({
  authenticateToken: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ error: 'token yo\'q' });
    req.user = { id: String(req.headers['x-test-user-id'] || ''), username: 'increp_test', fullName: 'IncRep Test', role };
    next();
  },
  requireRoles: (roles: string[]) => (req: any, res: any, next: any) =>
    req.user && roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'huquq yo\'q' }),
}));

import { prisma } from '../src/lib/prisma';
import { createDds, createTransfer, deleteDds, deleteTransferPair, stornoDds } from '../src/services/ledger.service';
import incomeReportsRoutes from '../src/routes/incomeReports.routes';

function isLocalDatabase(): boolean {
  const urls = [process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED].filter((u): u is string => !!u && !!u.trim());
  if (!urls.length) return false;
  return urls.every((u) => {
    try {
      return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(u).hostname);
    } catch {
      return false;
    }
  });
}
const LOCAL = isLocalDatabase();
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!LOCAL)('Kirim hisobotlari (faqat lokal baza)', () => {
  let server: http.Server;
  let base = '';
  let userId = '';
  const TAG = `zz_increp_${Date.now()}`;
  const RANGE = 'startDate=2001-09-10&endDate=2001-09-12';
  const made: string[] = [];
  const pairs: string[] = [];
  const balancesBefore = new Map<string, number>();
  let buyerCp = '';
  let lenderCp = '';
  let providerCp = '';
  let noPctCp = '';
  let providerId = '';
  let storeId = '';
  let deal1 = '';
  let deal2 = '';
  let before: any;
  let linkedId = '';
  let advanceId = '';

  const get = async (url: string, role = 'ADMIN') => {
    const res = await fetch(base + url, { headers: { 'x-test-role': role, 'x-test-user-id': userId } });
    return { status: res.status, res, json: (res.headers.get('content-type') || '').includes('json') ? ((await res.json()) as any) : null };
  };
  const income = async (extra: Record<string, unknown>) => {
    const row = await createDds({
      type: 'INCOME', account: 'CASH', expenseType: 'INCOME_TRANSFER', categoryName: `${TAG}_kirim`, sourcePerson: TAG, amount: 1_000_000,
      dateTime: new Date('2001-09-11T07:00:00Z'), createdById: userId, ...extra,
    } as any);
    made.push(row.id);
    return row;
  };
  const typeRow = (data: any, code: string | null) => data.types.find((t: any) => t.code === code) || { total: 0, count: 0, subtypes: [] };

  beforeAll(async () => {
    userId = (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))!.id;
    for (const b of await prisma.accountBalance.findMany()) balancesBefore.set(String(b.account), Number(b.balance));
    const app = express();
    app.use(express.json());
    app.use('/api/income-reports', incomeReportsRoutes);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    before = (await get(`/api/income-reports/by-type?${RANGE}`)).json;

    buyerCp = (await prisma.counterparty.create({ data: { name: `${TAG}_xaridor`, group: 'BUYER' } })).id;
    lenderCp = (await prisma.counterparty.create({ data: { name: `${TAG}_qarz`, group: 'LENDER' } })).id;
    providerCp = (await prisma.counterparty.create({ data: { name: `${TAG}_prov`, group: 'PROVIDER', returnPct: 0.87 } })).id;
    noPctCp = (await prisma.counterparty.create({ data: { name: `${TAG}_foizsiz`, group: 'PROVIDER' } })).id;
    storeId = (await prisma.store.create({ data: { name: `${TAG}_prov` } })).id;
    providerId = (await prisma.provider.create({ data: { name: `${TAG}_provayder` } })).id;
    const mkDeal = (n: number) =>
      prisma.deal.create({
        data: {
          dealNumber: 980_000_000 + (Date.now() % 1_000_000) * 10 + n, date: new Date('2001-09-10T07:00:00Z'), createdById: userId, sellerName: TAG,
          providerId, storeId, customerName: `${TAG}_m${n}`, withdrawnLimit: 10_000_000, calculatedAmount: 7_800_000, profit: 600_000, approvalStatus: 'APPROVED',
        },
      });
    deal1 = (await mkDeal(1)).id;
    deal2 = (await mkDeal(2)).id;

    // 1) oddiy sotuv kirimi (bog'lanmagan — avans), 2) provayder to'lovi (1-chekka bog'langan), 3) qarz (storno qilinadi),
    // 4) turi yo'q kirim, 5) tasdiq kutayotgan "boshqa kirim", 6) ichki o'tkazma
    advanceId = (await income({ incomeType: 'SALE', incomeSubtype: 'Telefonlar', counterpartyId: buyerCp, amount: 2_500_000 })).id;
    linkedId = (await income({ incomeType: 'PROVIDER_RETURN', incomeSubtype: 'Rebus', counterpartyId: providerCp, amount: 8_000_000 })).id;
    await prisma.ddsLink.create({ data: { ddsTransactionId: linkedId, kind: 'DEAL', dealId: deal1, amount: 8_000_000 } });
    const loan = await income({ incomeType: 'LOAN', counterpartyId: lenderCp, amount: 7_000_000 });
    const st = await stornoDds(loan.id, { reason: 'test: xato kiritilgan', createdById: userId });
    made.push(st.reversed.id);
    await income({ amount: 400_000 });
    await income({ incomeType: 'OTHER', incomeSubtype: 'Bonus', counterpartyId: buyerCp, amount: 300_000, description: 'bonus', needsReview: true, reviewReason: `${TAG}_sabab` });
    const tr = await createTransfer({ fromAccount: 'SETTLEMENT_ACCOUNT', toAccount: 'CASH', amount: 3_000_000, dateTime: new Date('2001-09-11T08:00:00Z'), createdById: userId });
    pairs.push(String(tr.in.transferPairId));
  });

  afterAll(async () => {
    for (const p of pairs) await deleteTransferPair(p).catch(() => undefined);
    // avval storno yozuvlari (asl yozuvga havola), keyin asllari; DdsLink qatorlari DDS bilan birga o'chadi
    const rows = await prisma.ddsTransaction.findMany({ where: { id: { in: made } }, select: { id: true, stornoOfId: true } });
    for (const r of rows.filter((x) => x.stornoOfId)) await deleteDds(r.id).catch(() => undefined);
    for (const r of rows.filter((x) => !x.stornoOfId)) await deleteDds(r.id).catch(() => undefined);
    await prisma.ddsLink.deleteMany({ where: { dealId: { in: [deal1, deal2].filter(Boolean) } } });
    await prisma.debtCard.deleteMany({ where: { counterparty: { name: { startsWith: TAG } } } });
    await prisma.deal.deleteMany({ where: { sellerName: TAG } });
    await prisma.counterparty.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.store.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.provider.deleteMany({ where: { name: { startsWith: TAG } } });
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('rollar: kassir 403, tokensiz 401; sana formati tekshiriladi', async () => {
    for (const path of ['by-type', 'by-counterparty', 'cheque-profit', 'unlinked', 'providers']) {
      expect((await get(`/api/income-reports/${path}?${RANGE}`, 'CASHIER')).status).toBe(403);
      expect((await get(`/api/income-reports/${path}?${RANGE}`, 'VIEWER')).status).toBe(200);
    }
    expect((await fetch(`${base}/api/income-reports/by-type`)).status).toBe(401);
    expect((await get('/api/income-reports/by-type?startDate=10.09.2001')).status).toBe(400);
    expect((await get(`/api/income-reports/by-type?${RANGE}&status=xato`)).status).toBe(400);
  });

  it("tur bo'yicha: storno va ichki o'tkazma kirmaydi; P&L / P&L emas / turi yo'q alohida", async () => {
    const { json } = await get(`/api/income-reports/by-type?${RANGE}`);
    const delta = (code: string | null) => typeRow(json, code).total - typeRow(before, code).total;
    expect(delta('SALE')).toBe(2_500_000);
    expect(delta('PROVIDER_RETURN')).toBe(8_000_000);
    expect(delta('LOAN')).toBe(0); // storno qilingan
    expect(delta('TRANSFER')).toBe(0); // ichki o'tkazma
    expect(delta('OTHER')).toBe(300_000);
    expect(delta(null)).toBe(400_000);
    expect(typeRow(json, null).label).toBe('Turi belgilanmagan');
    expect(typeRow(json, 'SALE')).toMatchObject({ pnl: true });
    expect(typeRow(json, 'OTHER')).toMatchObject({ pnl: false });
    expect(typeRow(json, 'SALE').subtypes.some((s: any) => s.name === 'Telefonlar')).toBe(true);
    expect(json.totals.total - before.totals.total).toBe(11_200_000);
    expect(json.totals.pnl - before.totals.pnl).toBe(10_500_000);
    expect(json.totals.nonPnl - before.totals.nonPnl).toBe(300_000);
    expect(json.totals.untyped - before.totals.untyped).toBe(400_000);
    expect(json.totals.count - before.totals.count).toBe(4);

    const review = (await get(`/api/income-reports/by-type?${RANGE}&status=review`)).json;
    const confirmed = (await get(`/api/income-reports/by-type?${RANGE}&status=confirmed`)).json;
    expect(review.totals.total + confirmed.totals.total).toBe(json.totals.total);
    expect(typeRow(review, 'OTHER').total).toBeGreaterThanOrEqual(300_000);
    const card = (await get(`/api/income-reports/by-type?${RANGE}&account=BANK_CARD`)).json;
    expect(card.totals.total).toBeLessThanOrEqual(json.totals.total - 11_200_000); // sinov kirimlari naqd kassada
  });

  it('provayderlar: kutilgan = limit × foiz, tushgan, farq, to\'lanmagan cheklar; foizsiz provayder belgilanadi', async () => {
    const { json } = await get(`/api/income-reports/providers?${RANGE}`);
    const row = json.rows.find((r: any) => r.id === providerCp);
    expect(row).toMatchObject({ returnPct: 0.87, returnPctSet: true, count: 2, withdrawnLimit: 20_000_000, expected: 17_400_000, received: 8_000_000, difference: 9_400_000, unpaidCount: 2 });
    const noPct = json.rows.find((r: any) => r.id === noPctCp);
    expect(noPct).toMatchObject({ returnPct: null, returnPctSet: false, count: 0, expected: 0 });
    expect(json.missingPct).toContain(`${TAG}_foizsiz`);
    // davrdan tashqarida — chek yo'q
    const out = (await get('/api/income-reports/providers?startDate=2001-10-01&endDate=2001-10-02')).json;
    expect(out.rows.find((r: any) => r.id === providerCp)).toMatchObject({ count: 0, expected: 0, received: 0 });
  });

  it("cheklar foydasi: saqlangan foyda, tushgan pul, pul kutilayotgan chek", async () => {
    const { json } = await get(`/api/income-reports/cheque-profit?${RANGE}&providerId=${providerId}`);
    expect(json.groups).toHaveLength(1);
    expect(json.groups[0]).toMatchObject({ providerId, storeId, count: 2, withdrawnLimit: 20_000_000, profit: 1_200_000, received: 8_000_000, waitingCount: 1, waitingProfit: 600_000 });
    expect(json.deals).toHaveLength(2);
    expect(json.deals.find((d: any) => d.dealId === deal1)).toMatchObject({ received: 8_000_000, waiting: false, profit: 600_000 });
    expect(json.deals.find((d: any) => d.dealId === deal2)).toMatchObject({ received: 0, waiting: true });
    expect(json.totals).toMatchObject({ count: 2, profit: 1_200_000, received: 8_000_000 });
  });

  it("bog'lanmagan pullar: bog'lanmagan turli kirim + tasdiq kutayotganlar sababi bilan", async () => {
    const mine = (await get(`/api/income-reports/unlinked?${RANGE}&counterpartyId=${buyerCp}`)).json;
    expect(mine.unlinked.map((r: any) => r.id)).toEqual([advanceId]);
    expect(mine.totals).toMatchObject({ unlinkedTotal: 2_500_000, unlinkedCount: 1, reviewTotal: 300_000, reviewCount: 1 });
    expect(mine.review[0]).toMatchObject({ incomeType: 'OTHER', reviewReason: `${TAG}_sabab`, amount: 300_000 });
    const all = (await get(`/api/income-reports/unlinked?${RANGE}`)).json;
    expect(all.unlinked.some((r: any) => r.id === linkedId)).toBe(false); // chekka bog'langan
    expect(all.unlinked.some((r: any) => r.id === advanceId)).toBe(true);
  });

  it("kontragent bo'yicha: kirimlar ro'yxati bog'lanishlari bilan; umumiy jadval", async () => {
    const one = (await get(`/api/income-reports/by-counterparty?${RANGE}&counterpartyId=${providerCp}`)).json;
    expect(one.counterparty).toMatchObject({ id: providerCp, group: 'PROVIDER' });
    expect(one.totalPaid).toBe(8_000_000);
    expect(one.incomes).toHaveLength(1);
    expect(one.incomes[0].links[0]).toMatchObject({ kind: 'DEAL', dealId: deal1, amount: 8_000_000 });
    expect(one.incomes[0].links[0].dealNumber).toBeGreaterThan(0);
    expect(one.buyer).toBeNull();

    // storno qilingan qarz kirimlar ro'yxatiga kirmaydi
    const lender = (await get(`/api/income-reports/by-counterparty?${RANGE}&counterpartyId=${lenderCp}`)).json;
    expect(lender.incomes).toHaveLength(0);
    expect(lender.totalPaid).toBe(0);

    const all = (await get(`/api/income-reports/by-counterparty?${RANGE}`)).json;
    expect(all.rows.find((r: any) => r.id === buyerCp)).toMatchObject({ incomeTotal: 2_800_000, incomeCount: 2, isBuyer: false, saleDebt: null });
    expect(all.rows.find((r: any) => r.id === lenderCp)).toMatchObject({ incomeTotal: 0 });
    expect((await get('/api/income-reports/by-counterparty?counterpartyId=yoq-bunday')).status).toBe(404);
  });

  it('Excel: har bir hisobot xlsx fayl qaytaradi', async () => {
    const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    for (const path of ['by-type', 'by-counterparty', `by-counterparty?counterpartyId=${providerCp}`, 'cheque-profit', 'unlinked', 'providers']) {
      const { status, res } = await get(`/api/income-reports/${path}${path.includes('?') ? '&' : '?'}${RANGE}&format=xlsx`);
      expect(status).toBe(200);
      expect(res.headers.get('content-type')).toContain(XLSX);
      const buf = Buffer.from(await res.arrayBuffer());
      expect(buf.subarray(0, 2).toString()).toBe('PK'); // zip imzosi
      expect(buf.length).toBeGreaterThan(1000);
    }
  });

  it('tozalashdan keyin kassa qoldiqlari asl holiga qaytadi', async () => {
    // (afterAll dagi tozalashni shu yerda bajarib, qoldiqlarni tekshiramiz; afterAll qolganini o'chiradi)
    for (const p of pairs.splice(0)) await deleteTransferPair(p);
    const rows = await prisma.ddsTransaction.findMany({ where: { id: { in: made } }, select: { id: true, stornoOfId: true } });
    for (const r of rows.filter((x) => x.stornoOfId)) await deleteDds(r.id);
    for (const r of rows.filter((x) => !x.stornoOfId)) await deleteDds(r.id);
    for (const b of await prisma.accountBalance.findMany()) {
      expect(Number(b.balance)).toBe(balancesBefore.get(String(b.account)) ?? 0);
    }
  });
});
