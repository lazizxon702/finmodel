/**
 * Kunlik kassa yopish. Kassir kechqurun har hisobdagi haqiqiy qoldiqni kiritadi; tizim qoldig'i (shu Toshkent kuni
 * oxiriga) bilan farq 0 bo'lsa kun yopiladi (CashDayClose yozuvi). Yopilgan kunga faqat ADMIN/CFO yozadi.
 * Qoidalar (farq, bardosh, tekshiruv) — calculation.service.ts oxirida.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { LedgerError } from './ledgerError';
import {
  CASH_CLOSE_ACCOUNTS,
  CashCloseAmounts,
  balanceDelta,
  canWriteClosedDay,
  cashCloseDiff,
  cashCloseMatches,
  cashCloseProblem,
  isCashCloseYmd,
  tashkentClock,
  tashkentDayRange,
} from './calculation.service';
import { cashStartDate, getCashOpening } from './ledger.service';

type Db = Prisma.TransactionClient | typeof prisma;

export type SystemBalances = CashCloseAmounts & { total: number };

const round2 = (n: number) => Math.round(n * 100) / 100;
const dmy = (ymd: string) => ymd.split('-').reverse().join('.');

function requireYmd(ymd: unknown): string {
  if (!isCashCloseYmd(ymd)) throw new LedgerError("Sana noto'g'ri — YYYY-MM-DD ko'rinishida bo'lishi kerak", 400, 'DAY_INVALID');
  return ymd;
}

/**
 * Berilgan Toshkent kuni OXIRIDAGI tizim qoldiqlari. Joriy qoldiq (ledger.getAccountBalances) bilan bir xil usul:
 * boshlang'ich qoldiq + kassa boshlanish sanasidan beri DDS yozuvlari — lekin faqat shu kun oxirigacha.
 * Kassa boshlanishidan oldingi kun (yoki avtotestda) — boshidan beri hamma yozuvlar, boshlang'ich qoldiqsiz
 * (period.service.periodSummary dagi oy oxiri qoldig'i bilan bir xil qoida).
 */
export async function systemBalancesAt(ymd: string, db: Db = prisma): Promise<SystemBalances> {
  const end = tashkentDayRange(null, requireYmd(ymd)).end!;
  const start = cashStartDate();
  const from = start && end >= start ? start : null;
  const [opening, grouped] = await Promise.all([
    from ? getCashOpening() : Promise.resolve({} as Record<string, number>),
    db.ddsTransaction.groupBy({ by: ['account', 'type'], where: { dateTime: from ? { gte: from, lte: end } : { lte: end } }, _sum: { amount: true } }),
  ]);
  const out = {} as CashCloseAmounts;
  for (const a of CASH_CLOSE_ACCOUNTS) out[a] = Number(opening[a]) || 0;
  for (const g of grouped) {
    const a = g.account as keyof CashCloseAmounts;
    out[a] = round2((out[a] || 0) + balanceDelta(g.type, Number(g._sum.amount) || 0));
  }
  return { ...out, total: round2(CASH_CLOSE_ACCOUNTS.reduce((s, a) => s + out[a], 0)) };
}

/** AuditLog.userId User jadvaliga bog'langan — foydalanuvchi bazada bo'lmasa jurnal userId'siz yoziladi */
async function auditUserId(db: Db, userId?: string | null): Promise<string | null> {
  if (!userId) return null;
  return (await db.user.findUnique({ where: { id: userId }, select: { id: true } }))?.id ?? null;
}

export async function getDayClose(ymd: string, db: Db = prisma) {
  return db.cashDayClose.findUnique({ where: { ymd } });
}

/** Yopilgan kunlar (oraliq ixtiyoriy), yangisi tepada; kim yopgani ismi bilan */
export async function listDayCloses(fromYmd?: string | null, toYmd?: string | null) {
  const range: { gte?: string; lte?: string } = {};
  if (fromYmd) range.gte = requireYmd(fromYmd);
  if (toYmd) range.lte = requireYmd(toYmd);
  const rows = await prisma.cashDayClose.findMany({ where: fromYmd || toYmd ? { ymd: range } : {}, orderBy: { ymd: 'desc' } });
  return withCloserNames(rows);
}

/** Yozuvlarga yopgan foydalanuvchi ismini qo'shadi (CashDayClose'da User bog'lanishi yo'q) */
export async function withCloserNames<T extends { closedById: string | null }>(rows: T[]): Promise<(T & { closedByName: string | null })[]> {
  const ids = [...new Set(rows.map((r) => r.closedById).filter((x): x is string => !!x))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.fullName]));
  return rows.map((r) => ({ ...r, closedByName: r.closedById ? names.get(r.closedById) ?? null : null }));
}

export type CloseDayResult =
  | { closed: true; row: Awaited<ReturnType<typeof getDayClose>> & object; system: SystemBalances; facts: CashCloseAmounts; diff: CashCloseAmounts }
  | { closed: false; row: null; system: SystemBalances; facts: CashCloseAmounts; diff: CashCloseAmounts };

/**
 * Kunni yopishga urinish. Farq bo'lsa yozuv yaratilmaydi ({ closed: false, diff }). Farq 0 bo'lsa CashDayClose
 * yozuvi va jurnal (AuditLog CLOSE) bitta tranzaksiyada yoziladi.
 * Xato (LedgerError): noto'g'ri sana, kelajak kun (400), allaqachon yopilgan (409).
 */
export async function closeDay(ymd: string, facts: CashCloseAmounts, userId?: string | null, now = new Date()): Promise<CloseDayResult> {
  const problem = cashCloseProblem(ymd, tashkentClock(now).ymd, isCashCloseYmd(ymd) ? !!(await getDayClose(ymd)) : false);
  if (problem) throw new LedgerError(problem.message, problem.status, problem.code);
  return prisma.$transaction(async (tx) => {
    const system = await systemBalancesAt(ymd, tx);
    const diff = cashCloseDiff(system, facts);
    if (!cashCloseMatches(diff)) return { closed: false as const, row: null, system, facts, diff };
    const row = await tx.cashDayClose.create({ data: { ymd, facts, system, closedById: userId || null } });
    await tx.auditLog.create({
      data: { userId: await auditUserId(tx, userId), entity: 'CashDayClose', entityId: ymd, action: 'CLOSE', newValues: { facts, system } },
    });
    return { closed: true as const, row, system, facts, diff };
  });
}

/** Kunni qayta ochish (yozuv o'chiriladi). Sabab berilsa jurnalga (AuditLog REOPEN) yoziladi. */
export async function reopenDay(ymd: string, userId?: string | null, reason?: string | null) {
  requireYmd(ymd);
  return prisma.$transaction(async (tx) => {
    const row = await tx.cashDayClose.findUnique({ where: { ymd } });
    if (!row) throw new LedgerError('Bu kun yopilmagan', 404, 'DAY_NOT_CLOSED');
    await tx.cashDayClose.delete({ where: { ymd } });
    await tx.auditLog.create({
      data: {
        userId: await auditUserId(tx, userId),
        entity: 'CashDayClose',
        entityId: ymd,
        action: 'REOPEN',
        oldValues: { facts: row.facts, system: row.system, closedById: row.closedById, closedAt: row.closedAt.toISOString() } as Prisma.InputJsonValue,
        newValues: { reason: reason || null },
      },
    });
    return row;
  });
}

/**
 * Yozuv sanasi yopilgan kunga tushsa va rol ADMIN/CFO bo'lmasa — LedgerError (400, DAY_CLOSED).
 * DDS yaratish/o'chirish/storno oldidan chaqiriladi. Avtotestda faqat DAY_CLOSE_CHECK=on bilan ishlaydi
 * (testlar eski sanalar bilan yozadi) — jonli serverda har doim yoqilgan.
 */
export async function assertDayOpen(dateTime: Date, role?: string | null, db: Db = prisma): Promise<void> {
  if (process.env.VITEST && process.env.DAY_CLOSE_CHECK !== 'on') return;
  if (canWriteClosedDay(role)) return;
  const ymd = tashkentClock(dateTime).ymd;
  const row = await db.cashDayClose.findUnique({ where: { ymd }, select: { ymd: true } });
  if (row) {
    throw new LedgerError(`${dmy(ymd)} kuni kassa yopilgan — bu kunga faqat admin yoki moliyachi yozadi/o'chiradi`, 400, 'DAY_CLOSED');
  }
}
