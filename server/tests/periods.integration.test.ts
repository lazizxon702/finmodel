/**
 * Davrlar (oy) — INTEGRATSION test (faqat lokal baza): ledger orqali DDS yozishda davr qoidalari.
 * Vaqt qotirilgan: "bugun" = 2031-03-10 (haqiqiy ma'lumot bilan kesishmaydigan kelajak oylar):
 *   2031-03 — ochiq, 2031-02 — tekshiruvda, 2031-01 — yopilgan (test o'zi yopadi va oxirida tozalaydi).
 */
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createDds, deleteDds, getAccountBalances } from '../src/services/ledger.service';
import { LedgerError } from '../src/services/ledgerError';
import { assertPeriodWritable, getPeriodStatus, resetPeriodCache } from '../src/services/period.service';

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
const NOW = new Date('2031-03-10T11:00:00+05:00');
const MONTHS = ['2031-01', '2031-02', '2031-03'];
const TAG = `zz_period_${Date.now()}`;

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

async function codeOf(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn();
    return 'OK';
  } catch (e) {
    if (e instanceof LedgerError) return e.code || `HTTP_${e.status}`;
    throw e;
  }
}

describe.skipIf(!LOCAL)('Davrlar — ledger bilan (faqat lokal baza)', () => {
  const created: string[] = [];
  // ensurePeriods "bugun"dan oldingi hamma OCHIQ oyni tekshiruvga o'tkazadi — soxta "bugun" (2031) haqiqiy
  // oylarni ham o'tkazib yubormasligi uchun ularning holati saqlab olinadi va oxirida qaytariladi.
  let realRows: { ym: string; status: 'OPEN' | 'REVIEW' | 'CLOSED' }[] = [];

  beforeAll(async () => {
    process.env.PERIOD_CHECK = 'on';
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    resetPeriodCache();
    await prisma.period.deleteMany({ where: { ym: { in: MONTHS } } });
    realRows = await prisma.period.findMany({ select: { ym: true, status: true } });
  });

  afterAll(async () => {
    // Tozalash: tekshiruvni o'chirib (yopilgan oyga yozuv qolmagan bo'lsa ham) yozuvlarni qaytaramiz
    process.env.PERIOD_CHECK = 'off';
    for (const id of created) await deleteDds(id).catch(() => undefined);
    await prisma.period.deleteMany({ where: { ym: { in: MONTHS } } });
    await prisma.auditLog.deleteMany({ where: { entity: 'Period', entityId: { in: MONTHS } } });
    for (const r of realRows) await prisma.period.update({ where: { ym: r.ym }, data: { status: r.status } });
    vi.useRealTimers();
    resetPeriodCache();
    delete process.env.PERIOD_CHECK;
  });

  it('holatlar: joriy oy — ochiq, o\'tgan oy — tekshiruvda (avtomatik), undan oldingisi — yopilgan', async () => {
    expect(await getPeriodStatus('2031-03')).toBe('OPEN');
    expect(await getPeriodStatus('2031-02')).toBe('REVIEW');
    expect(await getPeriodStatus('2031-01')).toBe('CLOSED');
  });

  it('o\'tgan oyga: registrator yoza olmaydi; moliyachi sababsiz yoza olmaydi; sabab bilan — kechikib kiritilgan', async () => {
    const date = new Date('2031-02-25T12:00:00+05:00');
    expect(await codeOf(() => assertPeriodWritable(date, { role: 'REGISTRATURA', reason: 'sabab bor' }))).toBe('PERIOD_ROLE');
    expect(await codeOf(() => assertPeriodWritable(date, { role: 'CFO' }))).toBe('PERIOD_REASON');
    const ok = await assertPeriodWritable(date, { role: 'CFO', reason: 'Unutilgan chiqim' });
    expect(ok).toMatchObject({ ym: '2031-02', status: 'REVIEW', isLate: true, lateReason: 'Unutilgan chiqim' });
  });

  it('DDS: sanasi o\'tgan oyda — belgilanadi va qoldiq o\'zgaradi; rolsiz (ichki) yozuv rad etiladi', async () => {
    const before = await getAccountBalances();
    const base = {
      type: 'EXPENSE',
      account: 'CASH',
      expenseType: 'OPEX',
      categoryName: `${TAG} ijara`,
      amount: 1234,
      dateTime: new Date('2031-02-25T12:00:00+05:00'),
    };
    expect(await codeOf(() => createDds(base))).toBe('PERIOD_ROLE');

    const tx = await createDds({ ...base, actor: { role: 'CFO', reason: 'Fevral ijarasi kiritilmagan edi' } });
    created.push(tx.id);
    expect(tx.isLate).toBe(true);
    expect(tx.lateReason).toBe('Fevral ijarasi kiritilmagan edi');
    expect((await getAccountBalances()).CASH).toBeCloseTo(before.CASH - 1234, 2);

    // Joriy oyga — hamma, belgisiz
    const cur = await createDds({ ...base, dateTime: new Date('2031-03-09T12:00:00+05:00') });
    created.push(cur.id);
    expect(cur.isLate).toBe(false);

    // O'chirish ham davr qoidasidan o'tadi
    expect(await codeOf(() => deleteDds(tx.id, { role: 'MANAGER', reason: 'xato kiritilgan' }))).toBe('PERIOD_ROLE');
    expect(await codeOf(() => deleteDds(tx.id, { role: 'ADMIN' }))).toBe('PERIOD_REASON');
  });

  it('yopilgan oy: admin ham, sabab bilan ham yoza olmaydi va o\'chira olmaydi', async () => {
    await prisma.period.update({ where: { ym: '2031-02' }, data: { status: 'CLOSED', closedAt: new Date() } });
    const actor = { role: 'ADMIN', reason: 'juda muhim sabab' };
    expect(
      await codeOf(() =>
        createDds({ type: 'INCOME', account: 'CASH', categoryName: `${TAG} kirim`, amount: 10, dateTime: new Date('2031-02-10T12:00:00+05:00'), actor })
      )
    ).toBe('PERIOD_CLOSED');
    expect(await codeOf(() => deleteDds(created[0], actor))).toBe('PERIOD_CLOSED');
  });
});
