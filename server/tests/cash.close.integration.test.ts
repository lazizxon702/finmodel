/**
 * Kunlik kassa yopish — qoida testlari + INTEGRATSION test (faqat lokal baza).
 *
 * Integratsion qism haqiqiy bazaga yozadi, shuning uchun FAQAT lokal bazada ishlaydi (aks holda skip).
 * Sinov yozuvlari haqiqiy ma'lumot bilan kesishmaydigan kunlarda (2001-08-15, 2001-08-16) yaratiladi;
 * oxirida DDS yozuvlari ledger.deleteDds orqali, CashDayClose va jurnal yozuvlari to'g'ridan-to'g'ri o'chiriladi —
 * hisob qoldiqlari boshlang'ich holatga qaytadi. Avtotestda kassa boshlanish sanasi o'chiq (CASH_START=on emas),
 * shuning uchun kun oxiri qoldig'i = shu kungacha bo'lgan hamma DDS yozuvlari.
 */
import 'dotenv/config';
import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Autentifikatsiya o'rniga sinov sarlavhalari: x-test-role (rol) va x-test-user-id (foydalanuvchi ID)
vi.mock('../src/middleware/auth.middleware', () => ({
  authenticateToken: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ error: "Avtorizatsiya talab qilinadi (Token yo'q)" });
    req.user = {
      id: String(req.headers['x-test-user-id'] || '00000000-0000-0000-0000-000000000000'),
      username: 'close_test',
      fullName: 'Close Test',
      role,
    };
    next();
  },
  requireRoles: (roles: string[]) => (req: any, res: any, next: any) =>
    req.user && roles.includes(req.user.role)
      ? next()
      : res.status(403).json({ error: 'Ushbu amalni bajarish uchun huquqingiz yetarli emas' }),
}));

// Haqiqiy Telegram/push xabari ketmasin (lokal muhitda bot tokeni bor)
const notifyAdminsMock = vi.fn(async (_notice: { title: string; lines: string[]; url?: string }) => undefined);
vi.mock('../src/services/notification.service', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  notifyAdmins: (notice: { title: string; lines: string[]; url?: string }) => notifyAdminsMock(notice),
}));

import { prisma } from '../src/lib/prisma';
import {
  canWriteClosedDay,
  cashCloseDiff,
  cashCloseMatches,
  cashCloseProblem,
  cleanCashCloseFacts,
  isCashCloseYmd,
} from '../src/services/calculation.service';
import { createDds, deleteDds, getAccountBalances } from '../src/services/ledger.service';
import { LedgerError } from '../src/services/ledgerError';
import { assertDayOpen, getDayClose, systemBalancesAt } from '../src/services/cashClose.service';
import cashCloseRoutes from '../src/routes/cashClose.routes';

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

describe('kassa yopish qoidalari', () => {
  const system = { CASH: 1_000_000, BANK_CARD: 250_000.4, SETTLEMENT_ACCOUNT: 0 };

  it('farq = haqiqiy − tizim, har hisob bo\'yicha', () => {
    expect(cashCloseDiff(system, { CASH: 900_000, BANK_CARD: 250_000.4, SETTLEMENT_ACCOUNT: 5 })).toEqual({
      CASH: -100_000,
      BANK_CARD: 0,
      SETTLEMENT_ACCOUNT: 5,
    });
  });

  it('1 so\'mdan kam farq — mos; 1 so\'m va undan ko\'p — mos emas', () => {
    expect(cashCloseMatches(cashCloseDiff(system, { CASH: 1_000_000, BANK_CARD: 250_000, SETTLEMENT_ACCOUNT: 0 }))).toBe(true);
    expect(cashCloseMatches({ CASH: 0.99, BANK_CARD: -0.99, SETTLEMENT_ACCOUNT: 0 })).toBe(true);
    expect(cashCloseMatches({ CASH: 1, BANK_CARD: 0, SETTLEMENT_ACCOUNT: 0 })).toBe(false);
    expect(cashCloseMatches({ CASH: 0, BANK_CARD: 0, SETTLEMENT_ACCOUNT: -1 })).toBe(false);
  });

  it('haqiqiy qoldiqlar: uchala hisob majburiy, 0 yoki undan katta son', () => {
    expect(cleanCashCloseFacts({ CASH: 5, BANK_CARD: '1 200 000', SETTLEMENT_ACCOUNT: 0 })).toEqual({
      facts: { CASH: 5, BANK_CARD: 1_200_000, SETTLEMENT_ACCOUNT: 0 },
    });
    expect('error' in cleanCashCloseFacts({ CASH: 5, BANK_CARD: 1 })).toBe(true);
    expect('error' in cleanCashCloseFacts({ CASH: -5, BANK_CARD: 1, SETTLEMENT_ACCOUNT: 0 })).toBe(true);
    expect('error' in cleanCashCloseFacts({ CASH: NaN, BANK_CARD: 1, SETTLEMENT_ACCOUNT: 0 })).toBe(true);
    expect('error' in cleanCashCloseFacts({ CASH: 'abc', BANK_CARD: 1, SETTLEMENT_ACCOUNT: 0 })).toBe(true);
    expect('error' in cleanCashCloseFacts(null)).toBe(true);
    expect('error' in cleanCashCloseFacts([1, 2, 3])).toBe(true);
  });

  it('sana va yopish sharti: noto\'g\'ri sana, kelajak kun, allaqachon yopilgan', () => {
    expect(isCashCloseYmd('2026-12-11')).toBe(true);
    expect(isCashCloseYmd('2026-02-30')).toBe(false);
    expect(isCashCloseYmd('11.12.2026')).toBe(false);
    expect(cashCloseProblem('2026-12-11', '2026-12-11', false)).toBeNull();
    expect(cashCloseProblem('2026-12-10', '2026-12-11', false)).toBeNull();
    expect(cashCloseProblem('2026-12-12', '2026-12-11', false)).toMatchObject({ status: 400, code: 'DAY_FUTURE' });
    expect(cashCloseProblem('2026-12-10', '2026-12-11', true)).toMatchObject({ status: 409, code: 'DAY_ALREADY_CLOSED' });
    expect(cashCloseProblem('xato', '2026-12-11', false)).toMatchObject({ status: 400, code: 'DAY_INVALID' });
  });

  it('yopilgan kunga faqat ADMIN va CFO yozadi', () => {
    expect(canWriteClosedDay('ADMIN')).toBe(true);
    expect(canWriteClosedDay('CFO')).toBe(true);
    for (const r of ['CASHIER', 'MANAGER', 'COO', 'OPERATOR', '', null, undefined]) expect(canWriteClosedDay(r)).toBe(false);
  });
});

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!LOCAL)('Kunlik kassa yopish (faqat lokal baza)', () => {
  const DAY = '2001-08-15';
  const NEXT = '2001-08-16';
  const ACCOUNTS = ['CASH', 'BANK_CARD', 'SETTLEMENT_ACCOUNT'] as const;
  let server: http.Server;
  let baseUrl = '';
  let adminId = '';
  let balancesBefore: Record<string, number>;
  let ddsCountBefore = 0;
  let expected: Record<string, number> = {};
  const ddsIds: string[] = [];

  const api = async (method: string, path: string, role: string | null, body?: unknown) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (role) headers['x-test-role'] = role;
    if (adminId) headers['x-test-user-id'] = adminId;
    const res = await fetch(baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const json: any = await res.json().catch(() => null);
    return { status: res.status, body: json };
  };

  const add = async (ymd: string, account: string, amount: number) => {
    const tx = await createDds({
      dateTime: new Date(`${ymd}T12:00:00+05:00`),
      type: 'INCOME',
      account,
      categoryName: 'zz kassa yopish testi',
      amount,
      createdById: adminId || null,
    });
    ddsIds.push(tx.id);
  };

  const wipeCloses = async () => {
    await prisma.cashDayClose.deleteMany({ where: { ymd: { in: [DAY, NEXT] } } });
    await prisma.auditLog.deleteMany({ where: { entity: 'CashDayClose', entityId: { in: [DAY, NEXT] } } });
  };

  beforeAll(async () => {
    delete process.env.DAY_CLOSE_CHECK;
    await wipeCloses(); // uzilib qolgan oldingi sinovdan qolgan bo'lsa
    balancesBefore = (await getAccountBalances()) as Record<string, number>;
    ddsCountBefore = await prisma.ddsTransaction.count();
    adminId = (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))?.id || '';

    // Kun oxiri qoldig'i manfiy bo'lsa (eski sinov qoldiqlari) haqiqiy qoldiq bilan tenglashtirib bo'lmaydi — 0 ga keltiramiz
    const start = await systemBalancesAt(DAY);
    for (const a of ACCOUNTS) if (start[a] < 0) await add(DAY, a, -start[a]);
    const base = await systemBalancesAt(DAY);
    await add(DAY, 'CASH', 1_234_000);
    await add(DAY, 'BANK_CARD', 400_000);
    await add(NEXT, 'CASH', 500_000); // keyingi kun yozuvi — DAY qoldig'iga kirmasligi kerak
    expected = { CASH: base.CASH + 1_234_000, BANK_CARD: base.BANK_CARD + 400_000, SETTLEMENT_ACCOUNT: base.SETTLEMENT_ACCOUNT };

    const app = express();
    app.use(express.json());
    app.use('/api/cash-close', cashCloseRoutes);
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    delete process.env.DAY_CLOSE_CHECK;
    await wipeCloses();
    for (const id of ddsIds) await deleteDds(id).catch(() => undefined);
    await new Promise((r) => server?.close(() => r(null)));
    // Hisob qoldiqlari va DDS yozuvlari soni boshlang'ich holatda
    const after = (await getAccountBalances()) as Record<string, number>;
    for (const a of [...ACCOUNTS, 'total']) expect(after[a]).toBeCloseTo(balancesBefore[a], 2);
    expect(await prisma.ddsTransaction.count()).toBe(ddsCountBefore);
    expect(await prisma.cashDayClose.count({ where: { ymd: { in: [DAY, NEXT] } } })).toBe(0);
  });

  it('kun oxiridagi tizim qoldig\'i: shu kungacha bo\'lgan yozuvlar, keyingi kun kirmaydi', async () => {
    const day = await systemBalancesAt(DAY);
    for (const a of ACCOUNTS) expect(day[a]).toBeCloseTo(expected[a], 2);
    expect(day.total).toBeCloseTo(expected.CASH + expected.BANK_CARD + expected.SETTLEMENT_ACCOUNT, 2);
    const next = await systemBalancesAt(NEXT);
    expect(next.CASH).toBeCloseTo(expected.CASH + 500_000, 2);
    expect(next.BANK_CARD).toBeCloseTo(expected.BANK_CARD, 2);
  });

  it('GET: tokensiz 401, begona rol 403; kassirga tizim qoldig\'i va canClose', async () => {
    expect((await api('GET', `/api/cash-close?date=${DAY}`, null)).status).toBe(401);
    expect((await api('GET', `/api/cash-close?date=${DAY}`, 'OPERATOR')).status).toBe(403);
    expect((await api('GET', '/api/cash-close?date=15.08.2001', 'CASHIER')).status).toBe(400);
    const res = await api('GET', `/api/cash-close?date=${DAY}`, 'CASHIER');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ymd: DAY, close: null, canClose: true });
    expect(res.body.system.CASH).toBeCloseTo(expected.CASH, 2);
    // Menejer ko'radi, lekin yopa olmaydi
    expect((await api('GET', `/api/cash-close?date=${DAY}`, 'MANAGER')).body.canClose).toBe(false);
    expect((await api('GET', '/api/cash-close?date=2999-01-01', 'CASHIER')).body.canClose).toBe(false);
  });

  it('farq bor → 409 CASH_DIFF (hisoblar bo\'yicha farq), kun yopilmaydi, adminlarga xabar', async () => {
    notifyAdminsMock.mockClear();
    const facts = { ...expected, CASH: expected.CASH - 34_000 };
    const res = await api('POST', '/api/cash-close', 'CASHIER', { date: DAY, facts });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CASH_DIFF');
    expect(res.body.diff).toEqual({ CASH: -34_000, BANK_CARD: 0, SETTLEMENT_ACCOUNT: 0 });
    expect(res.body.system.CASH).toBeCloseTo(expected.CASH, 2);
    expect(res.body.facts.CASH).toBeCloseTo(expected.CASH - 34_000, 2);
    expect(await getDayClose(DAY)).toBeNull();
    expect(notifyAdminsMock).toHaveBeenCalledTimes(1);
    expect(notifyAdminsMock.mock.calls[0][0].lines.join('\n')).toContain('Naqd');
  });

  it('noto\'g\'ri so\'rovlar: rol, kelajak kun, chala/yaroqsiz qoldiqlar', async () => {
    expect((await api('POST', '/api/cash-close', 'MANAGER', { date: DAY, facts: expected })).status).toBe(403);
    const future = await api('POST', '/api/cash-close', 'ADMIN', { date: '2999-01-01', facts: expected });
    expect(future.status).toBe(400);
    expect(future.body.code).toBe('DAY_FUTURE');
    expect((await api('POST', '/api/cash-close', 'CASHIER', { date: DAY, facts: { CASH: 1 } })).status).toBe(400);
    expect((await api('POST', '/api/cash-close', 'CASHIER', { date: DAY, facts: { ...expected, CASH: 'abc' } })).status).toBe(400);
    expect((await api('POST', '/api/cash-close', 'CASHIER', { date: DAY })).status).toBe(400);
    expect((await api('POST', '/api/cash-close', 'CASHIER', { facts: expected })).status).toBe(400);
    expect(await getDayClose(DAY)).toBeNull();
  });

  it('farq 0 → 201, yozuv va jurnal; ikkinchi marta yopib bo\'lmaydi', async () => {
    notifyAdminsMock.mockClear();
    // "1 200 000" ko'rinishidagi matn ham qabul qilinadi
    const facts = { ...expected, CASH: String(Math.round(expected.CASH)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') };
    const res = await api('POST', '/api/cash-close', 'CASHIER', { date: DAY, facts });
    expect(res.status).toBe(201);
    expect(res.body.ymd).toBe(DAY);
    expect(res.body.facts.CASH).toBeCloseTo(expected.CASH, 0);
    expect(notifyAdminsMock).not.toHaveBeenCalled();

    const row = await getDayClose(DAY);
    expect(row).not.toBeNull();
    expect((row!.system as any).BANK_CARD).toBeCloseTo(expected.BANK_CARD, 2);
    if (adminId) expect(row!.closedById).toBe(adminId);
    const log = await prisma.auditLog.findFirst({ where: { entity: 'CashDayClose', entityId: DAY, action: 'CLOSE' } });
    expect(log).not.toBeNull();

    const again = await api('POST', '/api/cash-close', 'CASHIER', { date: DAY, facts: expected });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('DAY_ALREADY_CLOSED');

    const get = await api('GET', `/api/cash-close?date=${DAY}`, 'CASHIER');
    expect(get.body.canClose).toBe(false);
    expect(get.body.close.ymd).toBe(DAY);
    const list = await api('GET', `/api/cash-close/list?from=${DAY}&to=${NEXT}`, 'MANAGER');
    expect(list.status).toBe(200);
    expect(list.body.map((r: any) => r.ymd)).toEqual([DAY]);
  });

  it('assertDayOpen: yopilgan kunga faqat ADMIN/CFO; avtotestda DAY_CLOSE_CHECK=on bo\'lmasa tekshirilmaydi', async () => {
    const inDay = new Date(`${DAY}T23:30:00+05:00`);
    // O'chiq holatda — hech narsa
    await expect(assertDayOpen(inDay, 'CASHIER')).resolves.toBeUndefined();

    process.env.DAY_CLOSE_CHECK = 'on';
    try {
      const err = await assertDayOpen(inDay, 'CASHIER').catch((e) => e);
      expect(err).toBeInstanceOf(LedgerError);
      expect(err).toMatchObject({ status: 400, code: 'DAY_CLOSED' });
      await expect(assertDayOpen(inDay, 'MANAGER')).rejects.toMatchObject({ code: 'DAY_CLOSED' });
      await expect(assertDayOpen(inDay, 'ADMIN')).resolves.toBeUndefined();
      await expect(assertDayOpen(inDay, 'CFO')).resolves.toBeUndefined();
      // Kun chegarasi Toshkent vaqti bilan: 16.08 00:10 (Toshkent) — ochiq kun; tranzaksiya ichida ham ishlaydi
      await expect(assertDayOpen(new Date(`${NEXT}T00:10:00+05:00`), 'CASHIER')).resolves.toBeUndefined();
      await expect(prisma.$transaction((tx) => assertDayOpen(inDay, 'CASHIER', tx))).rejects.toMatchObject({ code: 'DAY_CLOSED' });
    } finally {
      delete process.env.DAY_CLOSE_CHECK;
    }
  });

  it('qayta ochish: faqat ADMIN, sabab bilan; jurnalga yoziladi', async () => {
    expect((await api('DELETE', `/api/cash-close/${DAY}`, 'CFO', { reason: 'xato kiritilgan' })).status).toBe(403);
    expect((await api('DELETE', `/api/cash-close/${DAY}`, 'ADMIN', { reason: 'xa' })).status).toBe(400);
    expect(await getDayClose(DAY)).not.toBeNull();
    expect((await api('DELETE', `/api/cash-close/${NEXT}`, 'ADMIN', { reason: 'yopilmagan kun' })).status).toBe(404);

    const res = await api('DELETE', `/api/cash-close/${DAY}`, 'ADMIN', { reason: 'test: xato kiritilgan' });
    expect(res.status).toBe(200);
    expect(await getDayClose(DAY)).toBeNull();
    const log = await prisma.auditLog.findFirst({ where: { entity: 'CashDayClose', entityId: DAY, action: 'REOPEN' } });
    expect(log?.newValues).toMatchObject({ reason: 'test: xato kiritilgan' });

    process.env.DAY_CLOSE_CHECK = 'on';
    try {
      await expect(assertDayOpen(new Date(`${DAY}T12:00:00+05:00`), 'CASHIER')).resolves.toBeUndefined();
    } finally {
      delete process.env.DAY_CLOSE_CHECK;
    }
  });
});
