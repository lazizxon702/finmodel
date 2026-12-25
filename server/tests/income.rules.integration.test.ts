/**
 * Kirim TZ (11.12.2026), 1-bosqich — qoidalar va INTEGRATSION test (faqat lokal baza):
 * tur/kontragent majburiy, $ kurssiz saqlanmaydi, takror ogohlantirishi, o'chirish o'rniga storno.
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
    req.user = { id: String(req.headers['x-test-user-id'] || ''), username: 'inc_test', fullName: 'Inc Test', role };
    next();
  },
  requireRoles: (roles: string[]) => (req: any, res: any, next: any) =>
    req.user && roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'huquq yo\'q' }),
}));

import { prisma } from '../src/lib/prisma';
import { deleteDds } from '../src/services/ledger.service';
import { REBUS_STORES, subtypeDealFilter, INCOME_TYPES, incomeAmountUzs, incomeProblem, isRbStoreName, splitSubtypes } from '../src/services/calculation.service';
import { parseOverridePct } from '../src/services/incomeLink.service';
import ddsRoutes from '../src/routes/dds.routes';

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

describe('kirim qoidalari (sof funksiyalar)', () => {
  const ok = { incomeType: 'SALE', incomeSubtype: 'Telefonlar', counterpartyGroup: 'BUYER', hasCounterparty: true, currency: 'UZS' };

  it('9 ta tur; "Tushum" / "noma\'lum" degan tur yo\'q', () => {
    expect(INCOME_TYPES).toHaveLength(9);
    expect(INCOME_TYPES.filter((t) => t.pnl).map((t) => t.code)).toEqual(['SALE', 'PROVIDER_RETURN', 'CASH_FOR_GOODS', 'DAFTAR']);
    expect(incomeProblem({ ...ok, incomeType: 'Tushum' })).toMatch(/turi tanlanmagan/);
    expect(incomeProblem({ ...ok, incomeType: '' })).toMatch(/turi tanlanmagan/);
  });

  it('kichik tur va kontragent majburiy', () => {
    expect(incomeProblem(ok)).toBeNull();
    expect(incomeProblem({ ...ok, incomeSubtype: null })).toMatch(/kichik tur/);
    expect(incomeProblem({ ...ok, hasCounterparty: false })).toMatch(/Kontragent/);
  });

  it('xaridor puli qarz/investitsiya bo\'lib yozilmaydi (va aksincha)', () => {
    expect(incomeProblem({ incomeType: 'LOAN', counterpartyGroup: 'BUYER', hasCounterparty: true })).toMatch(/mos emas/);
    expect(incomeProblem({ incomeType: 'INVESTMENT', counterpartyGroup: 'BUYER', hasCounterparty: true })).toMatch(/mos emas/);
    expect(incomeProblem({ ...ok, counterpartyGroup: 'LENDER' })).toMatch(/mos emas/);
    expect(incomeProblem({ incomeType: 'LOAN', counterpartyGroup: 'LENDER', hasCounterparty: true })).toBeNull();
  });

  it('$ kurssiz — blok; 1 750$ × 11 950 = 20 912 500', () => {
    expect(incomeProblem({ ...ok, currency: 'USD' })).toMatch(/kurssiz/);
    expect(incomeProblem({ ...ok, currency: 'USD', rate: 11950 })).toBeNull();
    expect(incomeAmountUzs('USD', 1750, 11950)).toBe(20_912_500);
    expect(incomeAmountUzs('UZS', 1_000_000)).toBe(1_000_000);
  });

  it("bir nechta kichik tur; shu to'lov foizi 84 / 0,84 / noto'g'ri", () => {
    const pr = { incomeType: 'PROVIDER_RETURN', counterpartyGroup: 'PROVIDER', hasCounterparty: true };
    expect(incomeProblem({ ...pr, incomeSubtype: 'Rebus, Iman' })).toBeNull();
    expect(incomeProblem({ ...pr, incomeSubtype: 'Rebus, Novza RB' })).toMatch(/kichik tur/);
    expect(incomeProblem({ ...pr, incomeSubtype: 'Rebus, Novza RB', extraSubtypes: ['Novza RB'] })).toBeNull();
    expect(incomeProblem({ ...ok, incomeSubtype: 'Telefonlar, Novza RB', extraSubtypes: ['Novza RB'] })).toMatch(/kichik tur/); // faqat provayder to'lovida
    // Payme RB — Rebus emas (egasi, 24.12.2026)
    const rb = [...REBUS_STORES, 'Payme RB'];
    expect(incomeProblem({ ...pr, incomeSubtype: ['Rebus', ...REBUS_STORES].join(', '), extraSubtypes: rb })).toBeNull();
    expect(incomeProblem({ ...pr, incomeSubtype: 'Rebus, Payme RB', extraSubtypes: rb })).toMatch(/Payme RB — Rebus emas/);
    expect(incomeProblem({ ...pr, incomeSubtype: 'Payme RB', extraSubtypes: rb })).toBeNull();
    const keep = subtypeDealFilter('Rebus', ['Rebus', ...REBUS_STORES], ['Rebus', 'Iman']);
    for (const storeName of REBUS_STORES) expect(keep({ storeName, payer: 'Rebus' })).toBe(true);
    expect(keep({ storeName: 'Payme RB', providerName: 'Payme' })).toBe(false);
    expect(splitSubtypes(' Rebus , Novza RB,Rebus,')).toEqual(['Rebus', 'Novza RB']);
    expect(isRbStoreName('Novza RB')).toBe(true);
    expect(isRbStoreName('Rebus')).toBe(false);
    expect(parseOverridePct(84)).toBe(0.84);
    expect(parseOverridePct('84,5%')).toBe(0.845);
    expect(parseOverridePct('0.84')).toBe(0.84);
    expect(parseOverridePct('')).toBeNull();
    expect(parseOverridePct('abc')).toMatchObject({ error: expect.any(String) });
    expect(parseOverridePct(0)).toMatchObject({ error: expect.any(String) });
  });

  it('ichki o\'tkazmada kontragent kerak emas; "Boshqa kirim"da izoh majburiy', () => {
    expect(incomeProblem({ incomeType: 'TRANSFER', incomeSubtype: 'Hisob → kassa', hasCounterparty: false })).toBeNull();
    expect(incomeProblem({ incomeType: 'OTHER', incomeSubtype: 'Bonus', counterpartyGroup: 'OTHER', hasCounterparty: true })).toMatch(/izoh/);
    expect(incomeProblem({ incomeType: 'OTHER', incomeSubtype: 'Bonus', counterpartyGroup: 'OTHER', hasCounterparty: true, description: 'bonus' })).toBeNull();
  });
});

describe.skipIf(!LOCAL)('Kirim TZ — yo\'llar (faqat lokal baza)', () => {
  let server: http.Server;
  let base = '';
  let userId = '';
  let buyerId = '';
  let lenderId = '';
  const made: string[] = [];
  const TAG = `zz_inc_${Date.now()}`;

  const call = async (method: string, url: string, role: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-test-role': role, 'x-test-user-id': userId },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json: any = await res.json().catch(() => ({}));
    if (res.status === 201 && json?.id) made.push(json.id);
    if (json?.storno?.id) made.push(json.storno.id);
    return { status: res.status, json };
  };
  const income = (extra: Record<string, unknown>) => ({
    type: 'INCOME', account: 'CASH', amount: 1_234_567, dateTime: '2001-06-07', incomeType: 'SALE', incomeSubtype: 'Telefonlar', counterpartyId: buyerId, ...extra,
  });

  beforeAll(async () => {
    process.env.INCOME_RULES = 'on';
    userId = (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))!.id;
    buyerId = (await prisma.counterparty.create({ data: { name: `${TAG}_xaridor`, group: 'BUYER' } })).id;
    lenderId = (await prisma.counterparty.create({ data: { name: `${TAG}_qarz`, group: 'LENDER' } })).id;
    const app = express();
    app.use(express.json());
    app.use('/api/dds', ddsRoutes);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    delete process.env.INCOME_RULES;
    // avval storno yozuvlari (asl yozuvga havola), keyin asllari
    const rows = await prisma.ddsTransaction.findMany({ where: { id: { in: made } }, select: { id: true, stornoOfId: true } });
    for (const r of rows.filter((x) => x.stornoOfId)) await deleteDds(r.id).catch(() => undefined);
    for (const r of rows.filter((x) => !x.stornoOfId)) await deleteDds(r.id).catch(() => undefined);
    await prisma.debtCard.deleteMany({ where: { counterparty: { name: { startsWith: TAG } } } });
    await prisma.counterparty.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.exchangeRate.deleteMany({ where: { ymd: { startsWith: '2001-' } } });
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('tursiz yoki kontragentsiz kirim saqlanmaydi', async () => {
    const a = await call('POST', '/api/dds', 'CASHIER', { type: 'INCOME', account: 'CASH', amount: 1000, categoryName: 'Tushum', dateTime: '2001-06-07' });
    expect(a.status).toBe(400);
    expect(a.json.code).toBe('INCOME_RULE');
    const b = await call('POST', '/api/dds', 'CASHIER', income({ counterpartyId: null }));
    expect(b.status).toBe(400);
    const c = await call('POST', '/api/dds', 'CASHIER', income({ incomeType: 'LOAN', incomeSubtype: null }));
    expect(c.status).toBe(400); // xaridor + "qarz"
  });

  it('to\'g\'ri kirim saqlanadi; ikkinchisi — "takror" ogohlantirishi, tasdiq bilan o\'tadi', async () => {
    const a = await call('POST', '/api/dds', 'CASHIER', income({}));
    expect(a.status).toBe(201);
    expect(a.json).toMatchObject({ incomeType: 'SALE', incomeSubtype: 'Telefonlar', counterpartyId: buyerId, currency: 'UZS', sourcePerson: `${TAG}_xaridor` });
    const b = await call('POST', '/api/dds', 'CASHIER', income({ dateTime: '2001-06-08' }));
    expect(b.status).toBe(409);
    expect(b.json.code).toBe('POSSIBLE_DUPLICATE');
    const c = await call('POST', '/api/dds', 'CASHIER', income({ dateTime: '2001-06-08', confirmDuplicate: true }));
    expect(c.status).toBe(201);
  });

  it('$: kurssiz blok; kurs bilan so\'mda yoziladi va kun kursi saqlanadi', async () => {
    const a = await call('POST', '/api/dds', 'CASHIER', income({ currency: 'USD', amount: 1750, dateTime: '2001-06-10' }));
    expect(a.status).toBe(400);
    const b = await call('POST', '/api/dds', 'CASHIER', income({ currency: 'USD', amount: 1750, rate: 11950, dateTime: '2001-06-10' }));
    expect(b.status).toBe(201);
    expect(b.json).toMatchObject({ amount: 20_912_500, currency: 'USD', amountCurrency: 1750, rate: 11950 });
    const meta = await call('GET', '/api/dds/income-meta?date=2001-06-10', 'CASHIER');
    expect(meta.json.rate).toMatchObject({ rate: 11950, exact: true });
    expect(meta.json.types).toHaveLength(9);
  });

  it('kirim o\'chirilmaydi — faqat storno (moliyachi/admin, sabab bilan); kassa qaytadi', async () => {
    const a = await call('POST', '/api/dds', 'CASHIER', income({ incomeType: 'LOAN', incomeSubtype: null, counterpartyId: lenderId, amount: 7_000_000, dateTime: '2001-06-12' }));
    expect(a.status).toBe(201);
    const del = await call('DELETE', `/api/dds/${a.json.id}`, 'ADMIN');
    expect(del.status).toBe(400);
    expect(del.json.code).toBe('STORNO_ONLY');
    expect((await call('POST', `/api/dds/${a.json.id}/storno`, 'CASHIER', { reason: 'xato kiritilgan' })).status).toBe(403);
    expect((await call('POST', `/api/dds/${a.json.id}/storno`, 'CFO', { reason: '' })).status).toBe(400);
    const s = await call('POST', `/api/dds/${a.json.id}/storno`, 'CFO', { reason: 'xato kiritilgan' });
    expect(s.status).toBe(201);
    expect(s.json.storno).toMatchObject({ type: 'EXPENSE', amount: 7_000_000, stornoOfId: a.json.id, categoryName: 'Storno' });
    expect((await call('POST', `/api/dds/${a.json.id}/storno`, 'CFO', { reason: 'yana bir marta' })).status).toBe(409);
    const orig = await prisma.ddsTransaction.findUnique({ where: { id: a.json.id } });
    expect(orig?.stornedAt).not.toBeNull();
  });

  it("ichki o'tkazma: ikki bog'liq yozuv, yig'indiga kirmaydi, ikkalasi birga o'chadi", async () => {
    expect((await call('POST', '/api/dds', 'CASHIER', { type: 'INCOME', account: 'CASH', amount: 5, incomeType: 'TRANSFER', dateTime: '2001-06-14' })).status).toBe(400);
    expect((await call('POST', '/api/dds/transfer', 'CASHIER', { fromAccount: 'CASH', toAccount: 'CASH', amount: 1000, dateTime: '2001-06-14' })).status).toBe(400);
    const sumBefore = (await call('GET', '/api/dds/summary?startDate=2001-06-14&endDate=2001-06-14', 'ADMIN')).json;
    const tr = await call('POST', '/api/dds/transfer', 'CASHIER', { fromAccount: 'SETTLEMENT_ACCOUNT', toAccount: 'CASH', amount: 3_000_000, dateTime: '2001-06-14' });
    expect(tr.status).toBe(201);
    expect(tr.json).toMatchObject({ type: 'INCOME', account: 'CASH', amount: 3_000_000, incomeType: 'TRANSFER' });
    expect(tr.json.pair).toMatchObject({ type: 'EXPENSE', account: 'SETTLEMENT_ACCOUNT', amount: 3_000_000, transferPairId: tr.json.transferPairId });
    const sum = (await call('GET', '/api/dds/summary?startDate=2001-06-14&endDate=2001-06-14', 'ADMIN')).json;
    expect(sum.totalIncome).toBe(sumBefore.totalIncome);
    expect(sum.totalExpense).toBe(sumBefore.totalExpense);
    expect(sum.totalInternalTransfer).toBe((sumBefore.totalInternalTransfer || 0) + 3_000_000);
    expect((await call('POST', `/api/dds/${tr.json.id}/storno`, 'CFO', { reason: 'xato kiritilgan' })).status).toBe(409);
    const del = await call('DELETE', `/api/dds/${tr.json.pair.id}`, 'ADMIN');
    expect(del.status).toBe(200);
    expect(del.json.deletedIds).toHaveLength(2);
    expect(await prisma.ddsTransaction.count({ where: { transferPairId: tr.json.transferPairId } })).toBe(0);
  });

  it("provayder to'lovi cheklarga bog'lanadi: kutilgan summa = limit × foiz, kam/ko'p, avans, to'langan chek bloki", async () => {
    const store = await prisma.store.create({ data: { name: `${TAG}_prov` } });
    const provider = await prisma.provider.create({ data: { name: `${TAG}_provayder` } });
    const mkDeal = (n: number) =>
      prisma.deal.create({
        data: {
          dealNumber: 990_000_000 + (Date.now() % 1_000_000) * 10 + n, date: new Date('2001-06-20T07:00:00Z'), createdById: userId, sellerName: TAG,
          providerId: provider.id, storeId: store.id, customerName: `${TAG}_m${n}`, withdrawnLimit: 10_000_000, calculatedAmount: 7_800_000, approvalStatus: 'APPROVED',
        },
      });
    const [d1, d2] = [await mkDeal(1), await mkDeal(2)];
    const cp = await prisma.counterparty.create({ data: { name: `${TAG}_prov`, group: 'PROVIDER', returnPct: 0.87 } });
    try {
      const opts = await call('GET', `/api/dds/link-options?counterpartyId=${cp.id}&incomeType=PROVIDER_RETURN`, 'CASHIER');
      expect(opts.json.deals).toHaveLength(2);
      expect(opts.json.deals[0]).toMatchObject({ expected: 8_700_000, paid: 0, left: 8_700_000 });
      const body = (extra: Record<string, unknown>) => ({
        type: 'INCOME', account: 'CASH', dateTime: '2001-06-21', incomeType: 'PROVIDER_RETURN', incomeSubtype: 'Rebus', counterpartyId: cp.id, ...extra,
      });
      // TZ 13.12.2026: chek tanlanmagan — faqat izoh bilan, kontragent avansi bo'lib (tasdiq kutadi)
      expect((await call('POST', '/api/dds', 'CASHIER', body({ amount: 1_234_000 }))).json.code).toBe('ADVANCE_NOTE');
      const unlinked = await call('POST', '/api/dds', 'CASHIER', body({ amount: 1_234_000, description: 'avans, cheklar keyin' }));
      expect(unlinked.status).toBe(201);
      expect(unlinked.json.needsReview).toBe(true);
      expect(await prisma.ddsLink.count({ where: { ddsTransactionId: unlinked.json.id } })).toBe(0);
      // aniq summa — bog'lanadi, tasdiq kerak emas
      const ok = await call('POST', '/api/dds', 'CASHIER', body({ amount: 8_700_000, dealIds: [d1.id] }));
      expect(ok.status).toBe(201);
      expect(ok.json.needsReview).toBe(false);
      expect(await prisma.ddsLink.count({ where: { ddsTransactionId: ok.json.id, dealId: d1.id } })).toBe(1);
      // shu chek ikkinchi marta — blok
      const again = await call('POST', '/api/dds', 'CASHIER', body({ amount: 8_700_000, dealIds: [d1.id], confirmDuplicate: true }));
      expect(again.status).toBe(409);
      expect(again.json.code).toBe('DEAL_PAID');
      // kam keldi — saqlanadi, qoldiq chekda kutiladi
      const part = await call('POST', '/api/dds', 'CASHIER', body({ amount: 8_000_000, dealIds: [d2.id] }));
      expect(part.status).toBe(201);
      expect(part.json.needsReview).toBe(false);
      // qo'lda summa chek qoldig'idan ko'p — blok
      const over1 = await call('POST', '/api/dds', 'CASHIER', body({ amount: 1_000_000, dealIds: [d2.id], dealAmounts: { [d2.id]: 900_000 } }));
      expect(over1.json.code).toBe('OVER_LEFT');
      // ko'p keldi — qoldiq yopiladi, ortig'i avans, moliyachi tasdiqlaydi
      const over = await call('POST', '/api/dds', 'CASHIER', body({ amount: 1_000_000, dealIds: [d2.id], confirmDuplicate: true }));
      expect(over.status).toBe(201);
      expect(over.json.needsReview).toBe(true);
      expect(over.json.linked.advance).toBe(300_000);
      expect((await call('POST', `/api/dds/${over.json.id}/confirm`, 'CASHIER')).status).toBe(403);
      expect((await call('POST', `/api/dds/${over.json.id}/confirm`, 'CFO')).json.needsReview).toBe(false);
      // storno qilinsa chek yana "to'lanmagan" bo'ladi
      expect((await call('POST', `/api/dds/${ok.json.id}/storno`, 'CFO', { reason: 'xato chekka yozilgan' })).status).toBe(201);
      const after = await call('GET', `/api/dds/link-options?counterpartyId=${cp.id}&incomeType=PROVIDER_RETURN`, 'CASHIER');
      expect(after.json.deals.find((d: any) => d.dealId === d1.id)?.left).toBe(8_700_000);
      // avans: 1 234 000 + 300 000 → "Avansni taqsimlash" d1 ga
      const adv = await call('GET', `/api/dds/advances?counterpartyId=${cp.id}`, 'CASHIER');
      expect(adv.json.total).toBe(1_534_000);
      const alloc = await call('POST', '/api/dds/advances/allocate', 'CASHIER', { counterpartyId: cp.id, dealIds: [d1.id] });
      expect(alloc.json).toMatchObject({ allocated: 1_534_000, left: 0 });
      const fin = await call('GET', `/api/dds/link-options?counterpartyId=${cp.id}&incomeType=PROVIDER_RETURN`, 'CASHIER');
      expect(fin.json.deals.find((d: any) => d.dealId === d1.id)?.left).toBe(7_166_000);
    } finally {
      const mine = await prisma.ddsTransaction.findMany({ where: { counterpartyId: cp.id }, select: { id: true, stornoOfId: true } });
      for (const r of mine.filter((x) => x.stornoOfId)) await deleteDds(r.id).catch(() => undefined);
      for (const r of mine.filter((x) => !x.stornoOfId)) await deleteDds(r.id).catch(() => undefined);
      await prisma.deal.deleteMany({ where: { id: { in: [d1.id, d2.id] } } });
      await prisma.counterparty.delete({ where: { id: cp.id } });
      await prisma.provider.delete({ where: { id: provider.id } });
      await prisma.store.delete({ where: { id: store.id } });
    }
  });

  it("umumiy summa (lump): cheksiz, qarzdan ayriladi, ortig'i oldindan to'lov va keyingi to'lovda ishlatiladi", async () => {
    const store = await prisma.store.create({ data: { name: `${TAG}_lump_st` } });
    const provider = await prisma.provider.create({ data: { name: `${TAG}_lump` } });
    const cp = await prisma.counterparty.create({ data: { name: `${TAG}_lump`, group: 'PROVIDER', returnPct: 0.5 } });
    const mk = (i: number) =>
      prisma.deal.create({
        data: {
          dealNumber: 992_000_000 + i + (Date.now() % 1_000_000), date: new Date(`2001-06-1${i}T07:00:00Z`), createdById: userId, sellerName: TAG,
          providerId: provider.id, storeId: store.id, customerName: `${TAG}_l${i}`, withdrawnLimit: 2_000_000, calculatedAmount: 900_000, approvalStatus: 'APPROVED',
        },
      });
    const ids: string[] = [];
    const pay = (amount: number) =>
      call('POST', '/api/dds', 'CASHIER', { type: 'INCOME', account: 'CASH', incomeType: 'PROVIDER_RETURN', incomeSubtype: 'Boshqa provayder', counterpartyId: cp.id, amount, lump: true, payMonth: '2001-06' });
    try {
      ids.push((await mk(1)).id, (await mk(2)).id);
      const a = await pay(1_500_000);
      expect(a.status).toBe(201);
      expect(a.json.needsReview).toBe(false);
      expect(a.json.linked).toMatchObject({ debtLeft: 500_000, advance: 0, deals: 2 });
      const b = await pay(800_000);
      expect(b.json.linked).toMatchObject({ debtLeft: 0, advance: 300_000 });
      ids.push((await mk(3)).id);
      const o = await call('GET', `/api/dds/link-options?counterpartyId=${cp.id}&incomeType=PROVIDER_RETURN&period=2001-06`, 'CASHIER');
      expect(o.json.period).toMatchObject({ key: '2001-06', debt: 700_000, advance: 0, others: [] });
      const c = await pay(200_000);
      expect(c.json.linked).toMatchObject({ debtLeft: 500_000, advance: 0 });
      // Oyma-oy (TZ 24.12.2026): iyul puli iyun qarziga tegmaydi, ortig'i iyul avansi; keyingi oyga faqat qo'lda o'tadi
      const months = async () => (await call('GET', `/api/dds/provider-months?counterpartyId=${cp.id}`, 'CASHIER')).json.rows;
      const july = await call('POST', '/api/dds', 'CASHIER', { type: 'INCOME', account: 'CASH', incomeType: 'PROVIDER_RETURN', incomeSubtype: 'Boshqa provayder', counterpartyId: cp.id, amount: 70_000, lump: true, payMonth: '2001-07' });
      expect(july.json.linked).toMatchObject({ debtLeft: 0, advance: 70_000, payMonth: '2001-07' });
      expect(await months()).toMatchObject([{ ym: '2001-06', expected: 3_000_000, paid: 2_500_000, debt: 500_000 }, { ym: '2001-07', advance: 70_000 }]);
      const carry = { counterpartyId: cp.id, month: '2001-07', date: '2001-07-31', note: 'sinov' };
      expect((await call('POST', '/api/dds/provider-months/carry', 'CASHIER', carry)).status).toBe(403);
      expect((await call('POST', '/api/dds/provider-months/carry', 'ADMIN', carry)).json).toMatchObject({ toYm: '2001-08', amount: 70_000 });
      expect((await call('POST', '/api/dds/provider-months/carry', 'ADMIN', carry)).status).toBe(409);
      expect((await months()).map((r: any) => [r.ym, r.advance])).toEqual([['2001-06', 0], ['2001-08', 70_000]]);
      // Davrni tahrirlash (6.6): iyun to'lovi iyulga ko'chsa, iyun qarzi qaytadi va iyulda avans bo'ladi; qaytarilsa — avvalgidek
      const move = (payMonth: string) => call('PUT', `/api/dds/${c.json.id}`, 'ADMIN', { payMonth, editReason: 'sinov davri' });
      expect((await move('2001-07')).json.changed).toEqual(['payMonth']);
      expect((await months()).map((r: any) => [r.ym, r.debt, r.advance])).toEqual([['2001-06', 700_000, 0], ['2001-07', 0, 200_000], ['2001-08', 0, 70_000]]);
      expect((await move('2001-06')).status).toBe(200);
      expect((await months())[0]).toMatchObject({ ym: '2001-06', debt: 500_000 });
    } finally {
      const mine = await prisma.ddsTransaction.findMany({ where: { counterpartyId: cp.id }, select: { id: true } });
      for (const r of mine) await deleteDds(r.id).catch(() => undefined);
      await prisma.deal.deleteMany({ where: { id: { in: ids } } });
      await prisma.counterparty.delete({ where: { id: cp.id } });
      await prisma.provider.delete({ where: { id: provider.id } });
      await prisma.store.delete({ where: { id: store.id } });
    }
  });

  it("shu to'lov foizi (84%), bir nechta kichik tur ('... RB' do'koni cheklari) va boshqa kontragent cheklari", async () => {
    const store = await prisma.store.create({ data: { name: `${TAG} RB` } });
    const provider = await prisma.provider.create({ data: { name: `${TAG}_prv2` } });
    const deal = await prisma.deal.create({
      data: {
        dealNumber: 991_000_000 + (Date.now() % 1_000_000), date: new Date('2001-06-22T07:00:00Z'), createdById: userId, sellerName: TAG,
        providerId: provider.id, storeId: store.id, customerName: `${TAG}_m9`, withdrawnLimit: 10_000_000, calculatedAmount: 7_000_000, approvalStatus: 'APPROVED',
      },
    });
    const cp = await prisma.counterparty.create({ data: { name: `${TAG}_rebus`, group: 'PROVIDER' } });
    try {
      // "... RB" do'koni kichik turlar ro'yxatida, bir nechtasi tanlanadi
      const meta = await call('GET', '/api/dds/income-meta', 'CASHIER');
      const pr = meta.json.types.find((x: any) => x.code === 'PROVIDER_RETURN');
      expect(pr.multi).toBe(true);
      expect(pr.subtypes).toContain(`${TAG} RB`);
      // kontragentning o'z cheki yo'q; kichik turda do'kon tanlansa — uning cheki chiqadi
      const base0 = `/api/dds/link-options?counterpartyId=${cp.id}&incomeType=PROVIDER_RETURN`;
      expect((await call('GET', base0, 'CASHIER')).json.deals.find((d: any) => d.dealId === deal.id)).toBeUndefined();
      const bySub = await call('GET', `${base0}&subtype=${encodeURIComponent(`Rebus, ${TAG} RB`)}`, 'CASHIER');
      expect(bySub.json.deals.find((d: any) => d.dealId === deal.id)).toMatchObject({ left: 7_000_000 });
      // "boshqa kontragentlar cheklari" — belgisi bilan
      const others = await call('GET', `${base0}&others=1`, 'CASHIER');
      expect(others.json.deals.find((d: any) => d.dealId === deal.id)).toMatchObject({ foreign: true });
      const body = (extra: Record<string, unknown>) => ({
        type: 'INCOME', account: 'CASH', dateTime: '2001-06-23', incomeType: 'PROVIDER_RETURN', incomeSubtype: `Iman, ${TAG} RB`, counterpartyId: cp.id, dealIds: [deal.id], ...extra,
      });
      expect((await call('POST', '/api/dds', 'CASHIER', body({ amount: 8_400_000, returnPct: 'abc' }))).status).toBe(400);
      expect((await call('POST', '/api/dds', 'CASHIER', body({ amount: 8_400_000, incomeSubtype: 'Rebus, Yoq RB' }))).json.code).toBe('INCOME_RULE');
      // Rebus bilan faqat uning o'z do'konlari (REBUS_STORES) — egasi, 24.12.2026
      expect((await call('POST', '/api/dds', 'CASHIER', body({ amount: 8_400_000, returnPct: 84, incomeSubtype: `Rebus, ${TAG} RB` }))).json.code).toBe('INCOME_RULE');
      // 84% — chek to'liq yopiladi (10 000 000 × 84% = 8 400 000), ulush chekka yoziladi
      const ok = await call('POST', '/api/dds', 'CASHIER', body({ amount: 8_400_000, returnPct: 84 }));
      expect(ok.status).toBe(201);
      expect(ok.json.needsReview).toBe(false);
      expect(ok.json.incomeSubtype).toBe(`Iman, ${TAG} RB`);
      const d = await prisma.deal.findUnique({ where: { id: deal.id } });
      expect(Number(d?.shareValue)).toBe(0.84);
      expect(Number(d?.shareAmount)).toBe(8_400_000);
      expect(d?.shareCounterparty).toBe(cp.name);
      const after = await call('GET', `${base0}&subtype=${encodeURIComponent(`${TAG} RB`)}`, 'CASHIER');
      expect(after.json.deals.find((x: any) => x.dealId === deal.id)).toBeUndefined();
    } finally {
      const mine = await prisma.ddsTransaction.findMany({ where: { counterpartyId: cp.id }, select: { id: true, stornoOfId: true } });
      for (const r of mine.filter((x) => x.stornoOfId)) await deleteDds(r.id).catch(() => undefined);
      for (const r of mine.filter((x) => !x.stornoOfId)) await deleteDds(r.id).catch(() => undefined);
      await prisma.deal.delete({ where: { id: deal.id } });
      await prisma.counterparty.delete({ where: { id: cp.id } });
      await prisma.provider.delete({ where: { id: provider.id } });
      await prisma.store.delete({ where: { id: store.id } });
    }
  });

  it("bir nechta kontragent: asosiysi pulni yuborgan, qo'shimchasining cheklari ham yopiladi; kichik turdagi kontragent nomi ham", async () => {
    const store = await prisma.store.create({ data: { name: `${TAG}_ist` } });
    const provider = await prisma.provider.create({ data: { name: `${TAG}_prv3` } });
    const deal = await prisma.deal.create({
      data: {
        dealNumber: 992_000_000 + (Date.now() % 1_000_000), date: new Date('2001-06-24T07:00:00Z'), createdById: userId, sellerName: TAG,
        providerId: provider.id, storeId: store.id, customerName: `${TAG}_m10`, withdrawnLimit: 5_000_000, calculatedAmount: 4_000_000, approvalStatus: 'APPROVED',
      },
    });
    const main = await prisma.counterparty.create({ data: { name: `${TAG}_main`, group: 'PROVIDER' } });
    const iman = await prisma.counterparty.create({ data: { name: `${TAG}_ist`, group: 'PROVIDER' } });
    try {
      const meta = await call('GET', '/api/dds/income-meta', 'CASHIER');
      expect(meta.json.types.find((x: any) => x.code === 'PROVIDER_RETURN').multiCounterparty).toBe(true);
      expect(meta.json.types.find((x: any) => x.code === 'SALE')).toMatchObject({ multi: true, multiCounterparty: false });
      const base0 = `/api/dds/link-options?counterpartyId=${main.id}&incomeType=PROVIDER_RETURN`;
      expect((await call('GET', base0, 'CASHIER')).json.deals.find((d: any) => d.dealId === deal.id)).toBeUndefined();
      expect((await call('GET', `${base0}&extraCp=${iman.id}`, 'CASHIER')).json.deals.find((d: any) => d.dealId === deal.id)).toMatchObject({ left: 4_000_000 });
      // kichik turda kontragent nomi ("Iman" kabi) — uning cheklari ham
      expect((await call('GET', `${base0}&subtype=${encodeURIComponent(`Rebus, ${TAG}_ist`)}`, 'CASHIER')).json.deals.find((d: any) => d.dealId === deal.id)).toBeTruthy();
      const ok = await call('POST', '/api/dds', 'CASHIER', {
        type: 'INCOME', account: 'CASH', dateTime: '2001-06-25', amount: 4_000_000, incomeType: 'PROVIDER_RETURN', incomeSubtype: 'Rebus, Iman',
        counterpartyId: main.id, extraCounterpartyIds: [iman.id], dealIds: [deal.id],
      });
      expect(ok.status).toBe(201);
      expect(ok.json).toMatchObject({ counterpartyId: main.id, sourcePerson: `${TAG}_main + ${TAG}_ist`, needsReview: false });
      expect(await prisma.ddsLink.count({ where: { ddsTransactionId: ok.json.id, dealId: deal.id } })).toBe(1);
    } finally {
      const mine = await prisma.ddsTransaction.findMany({ where: { counterpartyId: main.id }, select: { id: true } });
      for (const r of mine) await deleteDds(r.id).catch(() => undefined);
      await prisma.deal.delete({ where: { id: deal.id } });
      await prisma.counterparty.deleteMany({ where: { id: { in: [main.id, iman.id] } } });
      await prisma.provider.delete({ where: { id: provider.id } });
      await prisma.store.delete({ where: { id: store.id } });
    }
  });

  it("qarz kartochkalari: bizga qarz qaytarilishi qoldiqdan oshmaydi; olingan qarz kartochka ochadi; storno orqaga qaytaradi", async () => {
    const debtor = await prisma.counterparty.create({ data: { name: `${TAG}_qarzdor`, group: 'DEBTOR' } });
    expect((await call('POST', '/api/dds/debt-cards', 'CASHIER', { counterpartyId: debtor.id, amount: 5_000_000 })).status).toBe(403);
    const card = await call('POST', '/api/dds/debt-cards', 'CFO', { counterpartyId: debtor.id, kind: 'THEY_OWE', amount: 5_000_000 });
    expect(card.status).toBe(201);
    const pay = (extra: Record<string, unknown>) => ({
      type: 'INCOME', account: 'CASH', dateTime: '2001-06-22', incomeType: 'DEBT_REPAYMENT', incomeSubtype: 'Biz bergan qarz', counterpartyId: debtor.id, ...extra,
    });
    const noCard = await call('POST', '/api/dds', 'CASHIER', pay({ amount: 1_000_000 })); // kartochkasiz — saqlanadi, tasdiq kutadi (14.12)
    expect(noCard.status).toBe(201);
    const noCardRow = (await prisma.ddsTransaction.findUnique({ where: { id: noCard.json.id }, include: { links: true } }))!;
    expect([noCardRow.needsReview, noCardRow.links.length]).toEqual([true, 0]);
    await deleteDds(noCard.json.id).catch(() => undefined);
    expect((await call('POST', '/api/dds', 'CASHIER', pay({ amount: 6_000_000, debtCardId: card.json.id }))).status).toBe(400); // qoldiqdan ko'p
    const p1 = await call('POST', '/api/dds', 'CASHIER', pay({ amount: 5_000_000, debtCardId: card.json.id }));
    expect(p1.status).toBe(201);
    expect((await prisma.debtCard.findUnique({ where: { id: card.json.id } }))!.closedAt).not.toBeNull();
    expect((await call('POST', `/api/dds/${p1.json.id}/storno`, 'ADMIN', { reason: 'sinov stornosi' })).status).toBe(201);
    const reopened = (await prisma.debtCard.findUnique({ where: { id: card.json.id } }))!;
    expect([Number(reopened.paid), reopened.closedAt]).toEqual([0, null]);

    const loan = await call('POST', '/api/dds', 'CASHIER', {
      type: 'INCOME', account: 'CASH', dateTime: '2001-06-23', amount: 2_000_000, incomeType: 'LOAN', incomeSubtype: 'Xususiy shaxs', counterpartyId: lenderId, dueDate: '2001-09-01',
    });
    expect(loan.status).toBe(201);
    const weOwe = await prisma.debtCard.findMany({ where: { counterpartyId: lenderId, kind: 'WE_OWE', closedAt: null, createdAt: { gte: new Date(Date.now() - 5000) } } });
    expect(weOwe.map((c) => Number(c.amount))).toEqual([2_000_000]);
    await prisma.debtCard.deleteMany({ where: { counterpartyId: { in: [debtor.id, lenderId] } } });
  });

  it("asos fayli: faqat bank kartasiga kirim faylsiz saqlanmaydi; naqd (katta summa ham) va hisob-raqam — faylsiz", async () => {
    process.env.INCOME_PROOF = 'on';
    try {
      const noFile = await call('POST', '/api/dds', 'CASHIER', income({ account: 'BANK_CARD', amount: 345_678, dateTime: '2001-06-24' }));
      expect([noFile.status, noFile.json.code]).toEqual([400, 'PROOF_REQUIRED']);
      const small = await call('POST', '/api/dds', 'CASHIER', income({ amount: 345_678, dateTime: '2001-06-24' }));
      expect(small.status).toBe(201); // naqd — fayl shart emas
      const bigCash = await call('POST', '/api/dds', 'CASHIER', income({ amount: 15_000_000, dateTime: '2001-06-24' }));
      expect(bigCash.status).toBe(201); // naqd 10 mln dan katta ham — fayl shart emas (12.12.2026)
      const bank = await call('POST', '/api/dds', 'CASHIER', income({ account: 'SETTLEMENT_ACCOUNT', amount: 345_677, dateTime: '2001-06-24' }));
      expect(bank.status).toBe(201); // hisob-raqam — fayl shart emas
      const withFile = await call('POST', '/api/dds', 'CASHIER', income({
        account: 'BANK_CARD', amount: 345_679, dateTime: '2001-06-24', proof: { fileName: 'skrin.png', mimeType: 'image/png', dataBase64: Buffer.from('rasm').toString('base64') },
      }));
      expect(withFile.status).toBe(201);
      const list = await call('GET', `/api/dds/${withFile.json.id}/attachments`, 'ADMIN');
      expect(list.json.attachments).toHaveLength(1);
      const bad = await call('POST', '/api/dds', 'CASHIER', income({ account: 'BANK_CARD', amount: 1, proof: { fileName: 'x.exe', mimeType: 'application/x-msdownload', dataBase64: 'AAAA' } }));
      expect(bad.status).toBe(400);
    } finally {
      delete process.env.INCOME_PROOF;
    }
  });

  it('kontragent: faqat moliyachi/admin qo\'shadi, takror nom rad etiladi', async () => {
    expect((await call('POST', '/api/dds/counterparties', 'CASHIER', { name: `${TAG}_yangi`, group: 'BUYER' })).status).toBe(403);
    expect((await call('POST', '/api/dds/counterparties', 'CFO', { name: `${TAG}_yangi`, group: 'BUYER' })).status).toBe(201);
    expect((await call('POST', '/api/dds/counterparties', 'CFO', { name: `${TAG}_YANGI`, group: 'DEBTOR' })).status).toBe(409);
  });
});
