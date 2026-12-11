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
import { INCOME_TYPES, incomeAmountUzs, incomeProblem } from '../src/services/calculation.service';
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

  it('kontragent: faqat moliyachi/admin qo\'shadi, takror nom rad etiladi', async () => {
    expect((await call('POST', '/api/dds/counterparties', 'CASHIER', { name: `${TAG}_yangi`, group: 'BUYER' })).status).toBe(403);
    expect((await call('POST', '/api/dds/counterparties', 'CFO', { name: `${TAG}_yangi`, group: 'BUYER' })).status).toBe(201);
    expect((await call('POST', '/api/dds/counterparties', 'CFO', { name: `${TAG}_YANGI`, group: 'DEBTOR' })).status).toBe(409);
  });
});
