/**
 * Davrlar (oy) — "yangi oydan ishlash" (TZ 1-bosqich, 2-bo'lim; 01.12.2026).
 * Qoidalarning o'zi (kim, qaysi holatda yoza oladi) — calculation.service.ts da (periodWriteProblem);
 * bu fayl bazadagi holatni o'qiydi/yozadi va xulosani yig'adi.
 */
import { Prisma, PeriodStatus, TransactionType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import {
  defaultPeriodStatus,
  isAgentPayoutCategory,
  isNoCommissionAgency,
  isLateEntry,
  monthRangeOf,
  periodWriteProblem,
  prevMonthKey,
  summarizeLedger,
  summarizeTrustLedger,
  tashkentMonthKey,
  type PeriodStatusName,
} from './calculation.service';
import { LedgerError } from './ledgerError';
import { LIVE_DDS, cashStartDate, getCashOpening } from './ledger.service';

type Db = Prisma.TransactionClient | typeof prisma;

const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isYm = (s: unknown): s is string => typeof s === 'string' && YM_RE.test(s);

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

// Bir jarayonda oyiga bir marta tekshiriladi (har so'rovda bazaga bormaslik uchun)
let ensuredFor = '';

/**
 * Joriy oy "Ochiq" bo'lib yaratiladi; undan oldingi "Ochiq" oylar "Tekshiruvda"ga o'tadi (oyning 1-sanasidagi
 * avtomatik o'tish — server doim yoniq bo'lmagani uchun birinchi murojaatda bajariladi).
 * O'tgan oy yozuvi yo'q bo'lsa — "Tekshiruvda" bo'lib yaratiladi (ishga tushirish: noyabr — tekshiruvda).
 */
export async function ensurePeriods(db: Db = prisma, now = new Date()): Promise<string> {
  const current = tashkentMonthKey(now);
  if (ensuredFor === current) return current;
  const prev = prevMonthKey(current);
  await db.period.upsert({ where: { ym: current }, create: { ym: current, status: 'OPEN' }, update: {} });
  await db.period.upsert({ where: { ym: prev }, create: { ym: prev, status: 'REVIEW' }, update: {} });
  await db.period.updateMany({ where: { status: 'OPEN', ym: { lt: current } }, data: { status: 'REVIEW' } });
  ensuredFor = current;
  return current;
}

/** Testlar uchun: keshni tozalaydi */
export function resetPeriodCache() {
  ensuredFor = '';
}

export async function getPeriodStatus(ym: string, db: Db = prisma, now = new Date()): Promise<PeriodStatusName> {
  const current = await ensurePeriods(db, now);
  const row = await db.period.findUnique({ where: { ym }, select: { status: true } });
  return (row?.status as PeriodStatusName) || defaultPeriodStatus(ym, current);
}

export interface PeriodActor {
  role?: string | null;
  reason?: string | null;
}

export interface PeriodCheck {
  ym: string;
  status: PeriodStatusName;
  /** Operatsiya sanasi kiritilgan oydan oldingi oyda — "Kechikib kiritilgan" */
  isLate: boolean;
  lateReason: string | null;
}

/**
 * Berilgan sanaga yozish/o'zgartirish mumkinmi. Mumkin bo'lmasa LedgerError (kod bilan) tashlaydi:
 *   PERIOD_CLOSED (403), PERIOD_ROLE (403), PERIOD_REASON (400 — sabab bilan qayta yuborilsa o'tadi).
 */
export async function assertPeriodWritable(date: Date, actor: PeriodActor = {}, db: Db = prisma, now = new Date()): Promise<PeriodCheck> {
  const ym = tashkentMonthKey(date);
  // Avtotestlar eski sanalar (2001-yil) bilan yozadi — ularda tekshiruv faqat PERIOD_CHECK=on bo'lganda ishlaydi.
  // VITEST o'zgaruvchisi faqat test jarayonida bo'ladi; jonli serverda tekshiruv har doim yoqilgan.
  if (process.env.VITEST && process.env.PERIOD_CHECK !== 'on') {
    return { ym, status: 'OPEN', isLate: false, lateReason: null };
  }
  const status = await getPeriodStatus(ym, db, now);
  const problem = periodWriteProblem(status, ym, actor.role, actor.reason);
  if (problem) throw new LedgerError(problem.message, problem.status, problem.code);
  const late = isLateEntry(date, now);
  const reason = String(actor.reason || '').trim();
  return { ym, status, isLate: late, lateReason: late && reason ? reason : null };
}

export async function listPeriods() {
  const current = await ensurePeriods();
  const rows = await prisma.period.findMany({ orderBy: { ym: 'desc' } });
  return {
    current,
    periods: rows.map((p) => ({ ym: p.ym, status: p.status, closedAt: p.closedAt, isCurrent: p.ym === current })),
  };
}

/** Oy xulosasi: kirim/chiqim, oy oxiridagi kassa qoldiqlari, hamkorlar qarzi, cheklar, kechikib kiritilganlar. */
export async function periodSummary(ym: string) {
  const { start, end } = monthRangeOf(ym);
  const inMonth = { gte: start, lte: end };
  // Kassa yangi oydan (01.12.2026): boshlanish oyidan boshlab qoldiq = boshlang'ich + shu sanadan beri;
  // undan oldingi oylar eski usulda (boshidan beri) ko'rsatiladi
  const cashStart = cashStartDate();
  const cashFrom = cashStart && end >= cashStart ? cashStart : null;
  const cashOpening = cashFrom ? await getCashOpening() : {};
  const [status, flows, upToEnd, deals, lateDds, lateDeals, storeRows, stores, trustRows] = await Promise.all([
    getPeriodStatus(ym),
    prisma.ddsTransaction.groupBy({ by: ['type'], where: { dateTime: inMonth, ...LIVE_DDS }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.ddsTransaction.groupBy({ by: ['account', 'type'], where: { dateTime: cashFrom ? { gte: cashFrom, lte: end } : { lte: end } }, _sum: { amount: true } }),
    prisma.deal.aggregate({
      where: { date: inMonth, approvalStatus: 'APPROVED' },
      _count: { _all: true },
      _sum: { withdrawnLimit: true, calculatedAmount: true, agentAmount: true, profit: true },
    }),
    prisma.ddsTransaction.count({ where: { dateTime: inMonth, isLate: true } }),
    prisma.deal.count({ where: { date: inMonth, isLate: true } }),
    prisma.storeLedgerEntry.groupBy({ by: ['storeId', 'type'], where: { dateTime: { lte: end } }, _sum: { amount: true } }),
    prisma.store.findMany({ select: { id: true, name: true } }),
    prisma.trustLedgerEntry.findMany({ where: { dateTime: { lte: end } }, select: { type: true, amount: true } }),
  ]);
  // Agentlarga qarz (oy oxiriga): tasdiqlangan cheklardagi agent ulushi jami − "Agentlarga to'lov" chiqimlari jami.
  // Ulush hisoblanmaydigan agentliklar (masalan Anvar) kirmaydi.
  const [agentGroups, agencies, expenseCats] = await Promise.all([
    prisma.deal.groupBy({ by: ['agencyId'], where: { date: { lte: end }, approvalStatus: 'APPROVED' }, _sum: { agentAmount: true } }),
    prisma.agency.findMany({ select: { id: true, name: true } }),
    prisma.ddsTransaction.groupBy({ by: ['categoryName'], where: { type: 'EXPENSE', dateTime: { lte: end }, ...LIVE_DDS }, _sum: { amount: true } }),
  ]);
  const agencyName = new Map(agencies.map((a) => [a.id, a.name]));
  const agentAccrued = agentGroups
    .filter((g) => !isNoCommissionAgency(g.agencyId ? agencyName.get(g.agencyId) : null))
    .reduce((sum, g) => sum + (Number(g._sum.agentAmount) || 0), 0);
  const agentPaid = expenseCats.filter((c) => isAgentPayoutCategory(c.categoryName)).reduce((sum, c) => sum + (Number(c._sum.amount) || 0), 0);

  const sumOf = (type: TransactionType) => r2(Number(flows.find((f) => f.type === type)?._sum.amount) || 0);
  const balances: Record<string, number> = { CASH: 0, BANK_CARD: 0, SETTLEMENT_ACCOUNT: 0, ...cashOpening };
  for (const g of upToEnd) {
    const v = Number(g._sum.amount) || 0;
    balances[g.account] = r2((balances[g.account] || 0) + (g.type === 'INCOME' ? v : -v));
  }
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const partners = [...new Set(storeRows.map((r) => r.storeId))]
    .map((storeId) => ({
      storeId,
      name: storeName.get(storeId) || '—',
      balance: summarizeLedger(storeRows.filter((r) => r.storeId === storeId).map((r) => ({ type: r.type, amount: Number(r._sum.amount) || 0 })))
        .balance,
    }))
    .filter((p) => Math.abs(p.balance) >= 0.01)
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  const trust = summarizeTrustLedger(trustRows.map((e) => ({ type: e.type, amount: Number(e.amount) })));

  return {
    ym,
    status,
    income: sumOf('INCOME'),
    expense: sumOf('EXPENSE'),
    ddsCount: flows.reduce((s, f) => s + f._count._all, 0),
    // Oy oxiridagi (= keyingi oy boshidagi) kassa qoldiqlari
    balances: { ...balances, total: r2(balances.CASH + balances.BANK_CARD + balances.SETTLEMENT_ACCOUNT) },
    deals: {
      count: deals._count._all,
      withdrawn: r2(Number(deals._sum.withdrawnLimit) || 0),
      payout: r2(Number(deals._sum.calculatedAmount) || 0),
      agent: r2(Number(deals._sum.agentAmount) || 0),
      profit: r2(Number(deals._sum.profit) || 0),
    },
    partners,
    trustBalance: r2(trust.balance),
    agents: { accrued: r2(agentAccrued), paid: r2(agentPaid), debt: r2(agentAccrued - agentPaid) },
    lateCount: lateDds + lateDeals,
    lateDds,
    lateDeals,
  };
}

/** "Kechikib kiritilganlar" hisoboti: shu oyga keyinroq kiritilgan DDS yozuvlari va cheklar. */
export async function listLateEntries(ym: string) {
  const { start, end } = monthRangeOf(ym);
  const inMonth = { gte: start, lte: end };
  const [dds, deals] = await Promise.all([
    prisma.ddsTransaction.findMany({
      where: { dateTime: inMonth, isLate: true },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, txNumber: true, dateTime: true, createdAt: true, type: true, account: true, categoryName: true,
        sourcePerson: true, amount: true, description: true, lateReason: true,
      },
    }),
    prisma.deal.findMany({
      where: { date: inMonth, isLate: true },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, dealNumber: true, date: true, createdAt: true, customerName: true, withdrawnLimit: true, lateReason: true,
        store: { select: { name: true } },
      },
    }),
  ]);
  return {
    dds: dds.map((d) => ({ ...d, amount: Number(d.amount) })),
    deals: deals.map((d) => ({ ...d, withdrawnLimit: Number(d.withdrawnLimit), storeName: d.store?.name || '' })),
  };
}

/** "Davrni yopish" — faqat "Tekshiruvda" turgan o'tgan oy; xulosa snapshot'da qotiriladi. */
export async function closePeriod(ym: string, userId: string) {
  const current = await ensurePeriods();
  if (ym >= current) throw new LedgerError("Joriy yoki kelgusi oyni yopib bo'lmaydi — faqat o'tgan oy yopiladi");
  const status = await getPeriodStatus(ym);
  if (status === 'CLOSED') throw new LedgerError('Bu davr allaqachon yopilgan', 409);
  const snapshot = await periodSummary(ym);
  const closedAt = new Date();
  const data = { status: PeriodStatus.CLOSED, closedAt, closedById: userId, snapshot: { ...snapshot, status: 'CLOSED' } as Prisma.InputJsonValue };
  await prisma.$transaction([
    prisma.period.upsert({ where: { ym }, create: { ym, ...data }, update: data }),
    prisma.auditLog.create({
      data: { userId, entity: 'Period', entityId: ym, action: 'CLOSE', newValues: { ...snapshot, status: 'CLOSED' } as Prisma.InputJsonValue },
    }),
  ]);
  return { ym, status: 'CLOSED' as const, closedAt, snapshot };
}
