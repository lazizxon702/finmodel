/**
 * Kassa yangi oydan (egasi, 01.12.2026) — INTEGRATSION test (faqat lokal baza): eski oy yozuvi joriy kassaga
 * qo'shilmaydi, yangi oy yozuvi qo'shiladi, boshlang'ich qoldiq qo'shiladi. Sinov yozuvlari oxirida o'chiriladi,
 * boshlang'ich qoldiq asl holiga qaytariladi.
 */
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { cleanCashOpening, cashOpeningKey } from '../src/services/calculation.service';
import { createDds, deleteDds, getAccountBalances, getCashOpening, getStoredAccountBalances, saveCashOpening } from '../src/services/ledger.service';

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

describe('boshlang\'ich qoldiq qiymati', () => {
  it('0 yoki undan katta son; bo\'shliq va vergul tozalanadi', () => {
    expect(cleanCashOpening('12 500 000')).toEqual({ value: 12_500_000 });
    expect(cleanCashOpening('')).toEqual({ value: 0 });
    expect('error' in cleanCashOpening('-5')).toBe(true);
    expect('error' in cleanCashOpening('abc')).toBe(true);
  });
});

describe.skipIf(!LOCAL)('Kassa yangi oydan (faqat lokal baza)', () => {
  const ids: string[] = [];
  let savedOpening: Record<string, number> = {};
  let userId = '';
  let hadRow = false;

  beforeAll(async () => {
    process.env.CASH_START = 'on';
    savedOpening = await getCashOpening();
    hadRow = !!(await prisma.appSetting.findUnique({ where: { key: cashOpeningKey('CASH') } }));
    userId = (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))!.id;
  });

  afterAll(async () => {
    for (const id of ids) await deleteDds(id).catch(() => undefined);
    if (hadRow) await saveCashOpening({ CASH: savedOpening.CASH }, userId, 'test: asl holiga qaytarish');
    else await prisma.appSetting.deleteMany({ where: { key: cashOpeningKey('CASH') } });
    await prisma.auditLog.deleteMany({ where: { entity: 'CashOpening', userId, newValues: { path: ['reason'], string_starts_with: 'test:' } } });
    delete process.env.CASH_START;
  });

  const add = async (ymd: string, amount: number) => {
    const tx = await createDds({ dateTime: new Date(`${ymd}T12:00:00+05:00`), type: 'INCOME', account: 'CASH', categoryName: 'zz kassa testi', amount, createdById: userId });
    ids.push(tx.id);
  };

  it('eski oy yozuvi joriy kassaga qo\'shilmaydi; yangi oy yozuvi qo\'shiladi; saqlangan (umumiy) qoldiq ikkalasini ham oladi', async () => {
    const before = await getAccountBalances();
    const storedBefore = await getStoredAccountBalances();
    await add('2026-11-20', 1_111_000);
    expect((await getAccountBalances()).CASH).toBe(before.CASH);
    await add('2026-12-01', 2_222_000);
    expect((await getAccountBalances()).CASH).toBe(before.CASH + 2_222_000);
    expect((await getStoredAccountBalances()).CASH).toBe(storedBefore.CASH + 3_333_000);
  });

  it('boshlang\'ich qoldiq kassaga qo\'shiladi va jurnalga yoziladi', async () => {
    const before = await getAccountBalances();
    const opening = await getCashOpening();
    await saveCashOpening({ CASH: opening.CASH + 5_000_000 }, userId, 'test: kassa sanaldi');
    expect((await getAccountBalances()).CASH).toBe(before.CASH + 5_000_000);
    const log = await prisma.auditLog.findFirst({ where: { entity: 'CashOpening', userId }, orderBy: { createdAt: 'desc' } });
    expect(log?.newValues).toMatchObject({ CASH: opening.CASH + 5_000_000, reason: 'test: kassa sanaldi' });
  });
});
