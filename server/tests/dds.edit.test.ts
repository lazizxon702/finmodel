/**
 * DDS: yozuvni tahrirlash va qo'shimcha mezonlar (egasi, 15.12.2026).
 * Sof qoidalar + INTEGRATSION (faqat lokal baza; sinov yozuvlari 2001-yil sanasi bilan, oxirida o'chiriladi).
 */
import 'dotenv/config';
import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/middleware/auth.middleware', () => ({
  authenticateToken: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ error: "token yo'q" });
    req.user = { id: String(req.headers['x-test-user-id'] || ''), username: 'edit_test', fullName: 'Edit Test', role };
    next();
  },
  requireRoles: (roles: string[]) => (req: any, res: any, next: any) =>
    req.user && roles.includes(req.user.role) ? next() : res.status(403).json({ error: "huquq yo'q" }),
}));

import { prisma } from '../src/lib/prisma';
import { deleteDds } from '../src/services/ledger.service';
import { cleanDdsCriterion, cleanDdsExtras, ddsEditScope, ddsEditableFields } from '../src/services/calculation.service';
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

describe("qo'shimcha mezonlar va tahrir doirasi (sof funksiyalar)", () => {
  const crit = [
    { id: 'a', name: 'Filial', kind: 'SELECT', options: ['Chilonzor', 'Yunusobod'], appliesTo: 'BOTH', required: true, isActive: true },
    { id: 'b', name: 'Loyiha kodi', kind: 'NUMBER', options: [], appliesTo: 'EXPENSE', required: false, isActive: true },
    { id: 'c', name: 'Eski', kind: 'TEXT', options: [], appliesTo: 'BOTH', required: true, isActive: false },
  ];

  it('majburiy mezon bo\'sh bo\'lsa — xato; nofaol va boshqa turdagisi hisobga olinmaydi', () => {
    expect(cleanDdsExtras(crit, {}, 'INCOME')).toEqual({ error: expect.stringMatching(/Filial/) });
    expect(cleanDdsExtras(crit, { a: 'Chilonzor', b: '12' }, 'INCOME')).toEqual({ value: [{ id: 'a', name: 'Filial', value: 'Chilonzor' }] });
    expect(cleanDdsExtras(crit, { a: 'Yunusobod', b: '1 500' }, 'EXPENSE')).toEqual({
      value: [
        { id: 'a', name: 'Filial', value: 'Yunusobod' },
        { id: 'b', name: 'Loyiha kodi', value: '1500' },
      ],
    });
  });

  it("ro'yxatda yo'q variant va son emas qiymat — xato", () => {
    expect(cleanDdsExtras(crit, { a: 'Sergeli' }, 'INCOME')).toEqual({ error: expect.stringMatching(/variant/) });
    expect(cleanDdsExtras(crit, { a: 'Chilonzor', b: 'abc' }, 'EXPENSE')).toEqual({ error: expect.stringMatching(/son/) });
  });

  it('spravochnik: tanlovda kamida 2 variant, nom 2–60 belgi', () => {
    expect(cleanDdsCriterion({ name: 'Filial', kind: 'SELECT', options: 'A' })).toEqual({ error: expect.stringMatching(/2 ta variant/) });
    expect(cleanDdsCriterion({ name: 'F' })).toEqual({ error: expect.stringMatching(/2–60/) });
    expect(cleanDdsCriterion({ name: ' Filial ', kind: 'select', options: 'A, B, A', appliesTo: 'income', required: true })).toEqual({
      value: { name: 'Filial', kind: 'SELECT', options: ['A', 'B'], appliesTo: 'INCOME', required: true },
    });
  });

  it('tahrir doirasi: qo\'lda — hammasi, chek — summasiz, bog\'langan — izoh, storno/o\'tkazma — yo\'q', () => {
    expect(ddsEditScope({ source: 'MANUAL' }).scope).toBe('FULL');
    expect(ddsEditScope({ source: 'DEAL_CHECK', dealId: 'x' }).scope).toBe('CHECK');
    expect(ddsEditScope({ source: 'MANUAL', linkCount: 2 }).scope).toBe('NOTE');
    expect(ddsEditScope({ source: 'SALE_PAYMENT', hasLedgerEntry: true }).scope).toBe('NOTE');
    expect(ddsEditScope({ source: 'SALE_PAYMENT', hasSalePayment: true }).scope).toBe('NOTE');
    expect(ddsEditScope({ source: 'STORE_PAYMENT', hasDaftarEntry: true }).scope).toBe('LEDGER');
    expect(ddsEditScope({ source: 'STORE_PAYMENT', hasDaftarEntry: true, linkCount: 3 }).scope).toBe('NOTE');
    expect(ddsEditScope({ source: 'MANUAL', stornedAt: new Date() }).scope).toBe('BLOCKED');
    expect(ddsEditScope({ source: 'MANUAL', transferPairId: 'p' }).scope).toBe('BLOCKED');
    expect(ddsEditableFields('CHECK')).toContain('amount');
    expect(ddsEditableFields('CHECK')).toContain('categoryName');
    expect(ddsEditableFields('LEDGER')).toContain('amount');
    expect(ddsEditableFields('NOTE')).not.toContain('amount');
    expect(ddsEditableFields('NOTE')).toContain('account');
    expect(ddsEditableFields('BLOCKED')).toEqual([]);
    expect(ddsEditableFields('FULL')).toContain('amount');
  });
});

describe.skipIf(!LOCAL)('DDS tahrir yo\'llari (faqat lokal baza)', () => {
  let server: http.Server;
  let base = '';
  let userId = '';
  const made: string[] = [];
  const TAG = `zz_edit_${Date.now()}`;
  let critId = '';

  const call = async (method: string, url: string, role: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-test-role': role, 'x-test-user-id': userId },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json: any = await res.json().catch(() => ({}));
    if (res.status === 201 && json?.id && url === '/api/dds') made.push(json.id);
    return { status: res.status, json };
  };
  const balances = async () => {
    const rows = await prisma.accountBalance.findMany();
    return Object.fromEntries(rows.map((r) => [r.account, Number(r.balance)]));
  };

  beforeAll(async () => {
    userId = (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))!.id;
    const app = express();
    app.use(express.json());
    app.use('/api/dds', ddsRoutes);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    for (const id of made) await deleteDds(id).catch(() => undefined);
    await prisma.ddsCriterion.deleteMany({ where: { name: { startsWith: TAG } } });
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("chiqimni tahrirlash: summa va hisob o'zgaradi, qoldiq to'g'ri ko'chadi, sababsiz — yo'q", async () => {
    const b0 = await balances();
    const c = await call('POST', '/api/dds', 'ADMIN', {
      type: 'EXPENSE', account: 'CASH', amount: 1_000_000, categoryName: `${TAG} xarajat`, expenseType: 'OPEX', dateTime: '2001-06-07',
    });
    expect(c.status).toBe(201);
    const id = c.json.id;

    const noReason = await call('PUT', `/api/dds/${id}`, 'ADMIN', { amount: 1_500_000 });
    expect(noReason.status).toBe(400);
    expect(noReason.json.code).toBe('EDIT_REASON');

    const cashier = await call('PUT', `/api/dds/${id}`, 'CASHIER', { amount: 1_500_000, editReason: 'xato summa' });
    expect(cashier.status).toBe(403);

    const info = await call('GET', `/api/dds/${id}/edit-info`, 'ADMIN');
    expect(info.json.scope).toBe('FULL');

    const e = await call('PUT', `/api/dds/${id}`, 'CFO', { amount: 1_500_000, account: 'BANK_CARD', description: 'tuzatildi', editReason: 'xato summa' });
    expect(e.status).toBe(200);
    expect(e.json.changed.sort()).toEqual(['account', 'amount', 'description']);
    expect(e.json.tx.amount).toBe(1_500_000);
    const b1 = await balances();
    expect(Math.round((b1.CASH ?? 0) - (b0.CASH ?? 0))).toBe(0);
    expect(Math.round((b1.BANK_CARD ?? 0) - (b0.BANK_CARD ?? 0))).toBe(-1_500_000);

    const log = await prisma.auditLog.findFirst({ where: { entity: 'DdsTransaction', entityId: id, action: 'UPDATE' }, orderBy: { createdAt: 'desc' } });
    expect((log?.oldValues as any)?.amount).toBe(1_000_000);
    expect((log?.newValues as any)?.reason).toBe('xato summa');
  });

  it('majburiy mezon: kiritilmasa saqlanmaydi, kiritilsa yozuvda turadi va tahrirlanadi', async () => {
    const cr = await call('POST', '/api/dds/criteria', 'ADMIN', { name: `${TAG} Filial`, kind: 'SELECT', options: ['A', 'B'], appliesTo: 'EXPENSE', required: true });
    expect(cr.status).toBe(201);
    critId = cr.json.id;
    expect((await call('POST', '/api/dds/criteria', 'CASHIER', { name: `${TAG} X` })).status).toBe(403);

    const body = { type: 'EXPENSE', account: 'CASH', amount: 10_000, categoryName: `${TAG} xarajat`, expenseType: 'OPEX', dateTime: '2001-06-08' };
    const bad = await call('POST', '/api/dds', 'ADMIN', body);
    expect(bad.status).toBe(400);
    expect(bad.json.code).toBe('EXTRA_RULE');

    const ok = await call('POST', '/api/dds', 'ADMIN', { ...body, extra: { [critId]: 'A' } });
    expect(ok.status).toBe(201);
    expect(ok.json.extra).toEqual([{ id: critId, name: `${TAG} Filial`, value: 'A' }]);

    const e = await call('PUT', `/api/dds/${ok.json.id}`, 'ADMIN', { extra: { [critId]: 'B' }, editReason: 'filial xato' });
    expect(e.status).toBe(200);
    expect(e.json.tx.extra[0].value).toBe('B');

    // Nofaol qilinsa — majburiy bo'lmay qoladi
    expect((await call('PUT', `/api/dds/criteria/${critId}`, 'ADMIN', { isActive: false })).status).toBe(200);
    expect((await call('POST', '/api/dds', 'ADMIN', { ...body, amount: 20_000 })).status).toBe(201);
  });
  it("storno qilingan kirim jami kirimdan ham, jami chiqimdan ham chiqadi (egasi, 21.12.2026)", async () => {
    const day = '2001-06-09';
    const q = `/api/dds/summary?startDate=${day}&endDate=${day}`;
    const before = (await call('GET', q, 'ADMIN')).json;
    const inc = await call('POST', '/api/dds', 'ADMIN', { type: 'INCOME', account: 'CASH', amount: 3_000_000, categoryName: `${TAG} kirim`, dateTime: day });
    expect(inc.status).toBe(201);
    const mid = (await call('GET', q, 'ADMIN')).json;
    expect(mid.totalIncome - before.totalIncome).toBe(3_000_000);
    const st = await call('POST', `/api/dds/${inc.json.id}/storno`, 'ADMIN', { reason: 'xato kiritilgan' });
    expect(st.status).toBe(201);
    made.push(st.json.storno.id);
    const after = (await call('GET', q, 'ADMIN')).json;
    expect(after.totalIncome).toBe(before.totalIncome);
    expect(after.totalExpense).toBe(before.totalExpense);
  });
});
