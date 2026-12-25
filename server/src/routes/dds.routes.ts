import { AGENT_PAYOUT_CATEGORY, agencyDeals, applyAgentLinksInTx, planAgentPayout } from '../services/agentPayout.service';
import { carryAdvanceInTx, changePayPeriodInTx, providerMonthDetail, providerMonths } from '../services/providerMonths.service';
import { agentAgencies, agentsSummary, agentMonthDetail, agentMonths, carryAgentAdvanceInTx, refreshAgentLinks, refreshAgentLinksInTx } from '../services/agentMonths.service';
import { Router, Response, NextFunction } from 'express';
import { AccountType, DdsSource, ExpenseCategoryType, Prisma, Role, TransactionType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken, requireRoles } from '../middleware/auth.middleware';
import { requireAdminConfirm } from '../lib/security';
import { emitRealtime } from '../lib/realtime';
import { isScopedRole } from '../services/access.service';
import {
  CHECK_EXPENSE_CATEGORY,
  QODIR_PAYMENT_CATEGORY,
  STORE_INCOME_CATEGORY,
  TRUST_INCOME_CATEGORY,
  balanceDelta,
  formatTashkentDateTime,
  tashkentDayRange,
} from '../services/calculation.service';
import {
  LedgerError,
  applyPendingCheckExpenses,
  createDds,
  deleteDds,
  getAccountBalances,
  getStoredAccountBalances,
  getCashOpening,
  saveCashOpening,
  getTrustLedger,
  isQodirPaymentCategory,
  isStoreIncomeCategory,
  isTrustIncomeCategory,
  listPendingCheckExpenses,
  rebuildAccountBalances,
} from '../services/ledger.service';
import {
  CASH_START_YMD,
  cleanCashOpening,
  COUNTERPARTY_GROUPS,
  COUNTERPARTY_GROUP_LABELS,
  COUNTERPARTY_SEED,
  INCOME_TYPES,
  incomeAmountUzs,
  incomeCategoryFor,
  isLumpPayer,
  incomeProblem,
  isNoCommissionAgency,
  splitSubtypes,
  REBUS_STORES,
  tashkentMonthKey,
  incomeTypeOf,
} from '../services/calculation.service';
import { LIVE_DDS } from '../services/ledger.service';
import { createDdsInTx, createTransfer, deleteTransferPair, ddsEditScopeOf, stornoDds, updateDds } from '../services/ledger.service';
import { cleanDdsCriterion, cleanDdsExtras, ddsEditableFields, type DdsCriterionDef } from '../services/calculation.service';
import {
  DEBT_CARD_KINDS,
  LinkPlan,
  allocateAdvanceInTx,
  applyLinksInTx,
  counterpartyAdvances,
  buyerOfCounterparty,
  cleanProof,
  linkOptions,
  planDealLinks,
  payPeriodOf,
  poolParts,
  planLumpPayment,
  parseOverridePct,
  rbStoreNames,
  linkPoolFor,
  planDebtRepayment,
  proofRequired,
  serializeDebtCard,
} from '../services/incomeLink.service';
import { payBuyerDebt } from '../services/sale.service';
import { assertDayOpen } from '../services/cashClose.service';

/**
 * DDS (pul harakati) routelari. Yozish/o'chirish FAQAT ledger servis orqali:
 * DDS yozuvi, hisob qoldig'i (AccountBalance) va Trust daftari bitta DB tranzaksiyasida o'zgaradi.
 *
 *   GET    /api/dds                   — ro'yxat (dateTimeLabel, source, deal {id, dealNumber})
 *   GET    /api/dds/categories        — kategoriya nomlari (?detailed=true → obyektlar)
 *   GET    /api/dds/summary           — davr aylanmasi + haqiqiy hisob qoldiqlari (balances)
 *   POST   /api/dds                   — yangi kirim/chiqim → { ...tranzaksiya, balances, trust }
 *                                       ("Do'kondan tushum" kirimida body.storeId majburiy; "Qodir aka to'lovi" — chiqim)
 *   POST   /api/dds/rebuild-balances  — qoldiqlarni DDS yozuvlaridan qayta hisoblash (ADMIN)
 *   GET    /api/dds/check-expenses/preview — DDS'ga yozilmagan chek xarajatlari, sanadan boshlab (ADMIN)
 *   POST   /api/dds/check-expenses/apply   — ularni DDS'ga ommaviy yozish, bitim sanasi bilan (ADMIN)
 *   DELETE /api/dds/all               — hammasini o'chirish (ADMIN + tasdiqlash kodi)
 *   DELETE /api/dds/:id               — bitta yozuvni o'chirish (qoldiq orqaga qaytadi)
 */
const router = Router();

const WRITE_ROLES: Role[] = [Role.ADMIN, Role.MANAGER, Role.CASHIER, Role.CFO];
const DELETE_ROLES: Role[] = [Role.ADMIN, Role.MANAGER, Role.CFO];

const TYPES = Object.values(TransactionType) as string[];
const ACCOUNTS = Object.values(AccountType) as string[];
const EXPENSE_TYPES = Object.values(ExpenseCategoryType) as string[];

/** Bitta tranzaksiya uchun yuqori chegara: undan kattasi — ortiqcha nol terilgan xato (va float aniqligi buziladi) */
export const MAX_DDS_AMOUNT = 1_000_000_000_000;

/** Kirim TZ tekshiruvlari: avtotestlarda faqat INCOME_RULES=on bilan (eski testlar tursiz kirim yozadi) */
const incomeRulesOn = () => !process.env.VITEST || process.env.INCOME_RULES === 'on';
const STORNO_ROLES: Role[] = [Role.ADMIN, Role.CFO];
/** Asos fayli talabi: avtotestda faqat `INCOME_PROOF=on` bilan */
const proofRulesOn = () => !process.env.VITEST || process.env.INCOME_PROOF === 'on';
/** Qo'shimcha mezonlar spravochnigi (faollari va nofaollari) */
async function loadCriteria(): Promise<DdsCriterionDef[]> {
  return prisma.ddsCriterion.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
}
const ymdOfDate = (d: Date) => new Date(d.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Kontragentlar: jadval bo'sh bo'lsa TZ ro'yxati bir marta yoziladi */
async function listCounterparties() {
  if ((await prisma.counterparty.count()) === 0) {
    await prisma.counterparty.createMany({ data: COUNTERPARTY_SEED, skipDuplicates: true });
  }
  return prisma.counterparty.findMany({ where: { isActive: true }, orderBy: [{ group: 'asc' }, { name: 'asc' }] });
}

/** Shu kunning $ kursi; yo'q bo'lsa — undan oldingi eng yaqin kun kursi (taklif sifatida) */
async function rateFor(ymd: string) {
  const exact = await prisma.exchangeRate.findUnique({ where: { ymd } });
  if (exact) return { ymd, rate: Number(exact.rate), exact: true };
  const prev = await prisma.exchangeRate.findFirst({ where: { ymd: { lt: ymd } }, orderBy: { ymd: 'desc' } });
  return { ymd, rate: prev ? Number(prev.rate) : null, exact: false };
}

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
const tashkentToday = () => new Date(Date.now() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);

/** OPERATOR va AGENT pul harakatini ko'ra olmaydi */
const denyScopedRoles = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user || isScopedRole(req.user.role)) {
    return res.status(403).json({ error: "Sizda pul harakati (DDS) bo'limini ko'rish huquqi yo'q" });
  }
  next();
};

/**
 * Summani o'qiydi: son yoki "1 200 000", "1,200,000", "1.200.000", "1 200 000,50", "1200000.5", "1 200 000 so'm".
 * Tushunib bo'lmasa NaN qaytaradi (0 ga aylantirib yubormaydi — avval shu sababli 0 so'mlik yozuvlar paydo bo'lardi).
 */
export function parseAmountInput(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string') return NaN;
  // Bo'shliq (oddiy, NBSP, tor NBSP), apostrof va pastki chiziq — minglik ajratgichlar
  let s = value.replace(/[\s  '’ʻ`_]/g, '');
  s = s.replace(/(som|sum|uzs|сум|сўм)$/i, '');
  if (!s) return NaN;
  if (/^\d+$/.test(s)) return Number(s);
  // 1,200,000 yoki 1.200.000 — bir xil ajratgich, har guruhda 3 ta raqam → butun son
  if (/^\d{1,3}(,\d{3})+$/.test(s) || /^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));
  // 1,200,000.50
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) return Number(s.replace(/,/g, ''));
  // 1.200.000,50
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  // 1200000.50 yoki 1200000,50
  if (/^\d+[.,]\d+$/.test(s)) return Number(s.replace(',', '.'));
  return NaN;
}

/** So'rovdagi davr sababi (o'tgan oyga yozish/o'chirish uchun): periodReason yoki reason */
function periodReasonOf(body: Record<string, unknown>): string | null {
  const v = body.periodReason ?? body.reason;
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : null;
}

/** Forma sanasi → Date. Faqat sana kelsa: bugun bo'lsa hozirgi vaqt, aks holda Toshkent bo'yicha 12:00. */
function resolveDateTime(input: unknown): Date | undefined {
  if (input === undefined || input === null || input === '') return undefined; // ledger hozirgi vaqtni qo'yadi
  if (input instanceof Date) return input;
  const s = String(input).trim();
  const today = tashkentToday();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s === today ? new Date() : new Date(`${s}T12:00:00+05:00`);
  }
  // Formada vaqt maydoni yo'q — u doim "T12:00:00+05:00" yuboradi. Bugungi sana bo'lsa haqiqiy vaqtni yozamiz,
  // aks holda ro'yxatda hamma yozuv "12:00" bo'lib ko'rinadi (ertalab kiritilgani esa kelajak vaqtiga tushadi).
  if (s === `${today}T12:00:00+05:00`) return new Date();
  const d = new Date(s);
  if (isNaN(d.getTime())) {
    throw new LedgerError("Sana noto'g'ri formatda (YYYY-MM-DD yoki to'liq ISO ko'rinishida bo'lishi kerak)");
  }
  return d;
}

/** ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD → Toshkent kuni chegaralari */
function queryDayRange(startDate: unknown, endDate: unknown) {
  const ymd = (v: unknown) => {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v || '').trim());
    return m ? m[1] : null;
  };
  return tashkentDayRange(ymd(startDate), ymd(endDate));
}

type DdsRow = Prisma.DdsTransactionGetPayload<{ include: { deal: { select: { id: true; dealNumber: true } } } }>;

/** Klientga ketadigan ko'rinish: summa — son, sana — Toshkent vaqti bilan yorliq */
function serializeTx(tx: DdsRow | (Omit<DdsRow, 'deal'> & { deal?: DdsRow['deal'] })) {
  return {
    id: tx.id,
    txNumber: tx.txNumber,
    dateTime: tx.dateTime,
    dateTimeLabel: formatTashkentDateTime(tx.dateTime), // DD.MM.YYYY HH:mm (Asia/Tashkent)
    type: tx.type,
    account: tx.account,
    expenseType: tx.expenseType,
    categoryName: tx.categoryName,
    sourcePerson: tx.sourcePerson,
    amount: Number(tx.amount),
    description: tx.description,
    createdById: tx.createdById,
    createdAt: tx.createdAt,
    // Davr: sanasi kiritilgan oydan oldingi oyda — "Kechikib kiritilgan" (+ sabab)
    isLate: tx.isLate,
    lateReason: tx.lateReason,
    // Kirim TZ: tur, valyuta, storno
    incomeType: tx.incomeType,
    incomeTypeLabel: incomeTypeOf(tx.incomeType)?.label || null,
    incomeSubtype: tx.incomeSubtype,
    counterpartyId: tx.counterpartyId,
    currency: tx.currency,
    amountCurrency: tx.amountCurrency === null ? null : Number(tx.amountCurrency),
    rate: tx.rate === null ? null : Number(tx.rate),
    stornoOfId: tx.stornoOfId,
    stornoReason: tx.stornoReason,
    stornedAt: tx.stornedAt,
    transferPairId: tx.transferPairId,
    // Provayder qaytargan pul: qaysi davr uchun (yozilmagan eski yozuv — to'lov sanasining oyi)
    payMonth: (tx.incomeType === 'PROVIDER_RETURN' || (tx.agencyId && tx.lump)) && !tx.stornoOfId ? tx.payMonth || tashkentMonthKey(tx.dateTime) : null,
    // Moliyachi tasdig'i va bog'lanishlar (ro'yxat so'rovida to'ldiriladi)
    needsReview: tx.needsReview,
    reviewReason: tx.reviewReason,
    confirmedAt: tx.confirmedAt,
    links: ((tx as any).links || []).map((l: any) => ({
      kind: l.kind,
      dealId: l.dealId,
      dealNumber: l.deal?.dealNumber ?? null,
      debtCardId: l.debtCardId,
      amount: Number(l.amount),
    })),
    attachmentCount: (tx as any)._count?.attachments ?? 0,
    correctsId: tx.correctsId,
    extra: Array.isArray((tx as any).extra) ? (tx as any).extra : [],
    source: tx.source, // MANUAL | DEAL_CHECK | TRUST_PAYMENT | SYNC | QODIR_PAYMENT | STORE_PAYMENT
    dealId: tx.dealId,
    deal: tx.deal ? { id: tx.deal.id, dealNumber: tx.deal.dealNumber } : null,
  };
}

/** Xatoni tushunarli javobga aylantiradi (Prisma ichki matni va fayl yo'llari klientga chiqmaydi) */
function sendError(res: Response, error: any, fallback: string) {
  if (error instanceof LedgerError) {
    // code: PERIOD_REASON — klient sabab so'rab qayta yuboradi
    return res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: "Bir xil yozuv allaqachon mavjud. Sahifani yangilab, qayta urinib ko'ring" });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({ error: "Bog'langan yozuv (foydalanuvchi yoki bitim) bazada topilmadi" });
    }
    if (error.code === 'P2025') return res.status(404).json({ error: 'Tranzaksiya topilmadi' });
  }
  console.error(fallback, error);
  return res.status(500).json({ error: fallback });
}

// GET /api/dds
router.get('/', authenticateToken, denyScopedRoles, async (req: AuthRequest, res: Response) => {
  try {
    const {
      type,
      account,
      expenseType,
      categoryName,
      source,
      startDate,
      endDate,
      search,
      page = '1',
      limit = '500',
      sortOrder = 'desc',
    } = req.query as any;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(5000, Math.max(1, parseInt(limit, 10) || 500));
    const skip = (pageNum - 1) * limitNum;

    const where: Prisma.DdsTransactionWhereInput = {
      amount: { gt: 0 },
    };
    const enumFilter = (value: any, allowed: string[], label: string) => {
      const v = String(value).toUpperCase();
      if (!allowed.includes(v)) throw new LedgerError(`Filtr qiymati noto'g'ri: ${label}`);
      return v;
    };
    if (type) where.type = enumFilter(type, TYPES, 'type') as TransactionType;
    if (account) where.account = enumFilter(account, ACCOUNTS, 'account') as AccountType;
    if (expenseType) where.expenseType = enumFilter(expenseType, EXPENSE_TYPES, 'expenseType') as ExpenseCategoryType;
    if (source) where.source = enumFilter(source, Object.values(DdsSource), 'source') as DdsSource;
    if (categoryName) where.categoryName = { contains: String(categoryName), mode: 'insensitive' };
    // Moliyachi tasdig'ini kutayotgan kirimlar
    if (String(req.query.review || '') === '1') where.needsReview = true;

    // Sana filtri — Toshkent kuni bo'yicha (00:00 dan 23:59:59.999 gacha, UTC+5)
    const range = queryDayRange(startDate, endDate);
    if (range.start || range.end) {
      where.dateTime = { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) };
    }

    if (search) {
      const q = String(search);
      where.OR = [
        { txNumber: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { categoryName: { contains: q, mode: 'insensitive' } },
        { sourcePerson: { contains: q, mode: 'insensitive' } },
      ];
    }

    const orderDir = sortOrder === 'asc' ? 'asc' : 'desc';

    const [totalCount, transactions] = await Promise.all([
      prisma.ddsTransaction.count({ where }),
      prisma.ddsTransaction.findMany({
        where,
        include: {
          deal: { select: { id: true, dealNumber: true } },
          links: { select: { kind: true, dealId: true, debtCardId: true, amount: true } },
          _count: { select: { attachments: true } },
        },
        orderBy: [{ dateTime: orderDir }, { createdAt: orderDir }],
        skip,
        take: limitNum,
      }),
    ]);

    // Bog'langan cheklar raqami (DdsLink → Deal)
    const linkDealIds = [...new Set(transactions.flatMap((x) => x.links.map((l) => l.dealId)).filter((x): x is string => !!x))];
    const dealNumbers = new Map(
      (linkDealIds.length ? await prisma.deal.findMany({ where: { id: { in: linkDealIds } }, select: { id: true, dealNumber: true } }) : []).map((d) => [d.id, d.dealNumber])
    );
    const withDeals = transactions.map((x) => ({ ...x, links: x.links.map((l) => ({ ...l, deal: l.dealId ? { dealNumber: dealNumbers.get(l.dealId) ?? null } : null })) }));

    return res.json({
      transactions: withDeals.map((x) => serializeTx(x as any)),
      pagination: {
        total: totalCount,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(totalCount / limitNum),
      },
    });
  } catch (error: any) {
    return sendError(res, error, 'DDS tranzaksiyalarini yuklashda xatolik');
  }
});

// GET /api/dds/categories — kategoriya nomlari. ?detailed=true → [{ name, type, expenseType, system }]
router.get('/categories', authenticateToken, denyScopedRoles, async (req: AuthRequest, res: Response) => {
  try {
    const raw = await prisma.ddsTransaction.groupBy({
      by: ['categoryName', 'type', 'expenseType'],
      _count: { _all: true },
    });

    // Tizim kategoriyalari doim ro'yxatda: Trust to'lovi (KIRIM), chek xarajati (CHIQIM),
    // Qodir aka bergan pul (KIRIM — 14.11.2026 dan u bizga qarzdor) va do'kondan tushum (KIRIM)
    const system = [
      { name: TRUST_INCOME_CATEGORY, type: TransactionType.INCOME, expenseType: ExpenseCategoryType.INCOME_TRANSFER },
      { name: CHECK_EXPENSE_CATEGORY, type: TransactionType.EXPENSE, expenseType: ExpenseCategoryType.COGS },
      { name: QODIR_PAYMENT_CATEGORY, type: TransactionType.INCOME, expenseType: ExpenseCategoryType.INCOME_TRANSFER },
      { name: STORE_INCOME_CATEGORY, type: TransactionType.INCOME, expenseType: ExpenseCategoryType.INCOME_TRANSFER },
    ];
    const byName = new Map<string, { name: string; type: string; expenseType: string; system: boolean; count: number }>();
    for (const s of system) byName.set(s.name, { ...s, system: true, count: 0 });
    for (const r of raw) {
      const name = (r.categoryName || '').trim();
      if (!name) continue;
      // "Trust daromadi" kabi variantlar yagona tizim nomiga birlashadi
      const key =
        r.type === TransactionType.INCOME && isTrustIncomeCategory(name)
          ? TRUST_INCOME_CATEGORY
          : r.type === TransactionType.EXPENSE && isQodirPaymentCategory(name)
            ? QODIR_PAYMENT_CATEGORY
            : r.type === TransactionType.INCOME && isStoreIncomeCategory(name)
              ? STORE_INCOME_CATEGORY
              : name;
      const existing = byName.get(key);
      if (existing) {
        existing.count += r._count._all;
        continue;
      }
      byName.set(key, { name: key, type: r.type, expenseType: r.expenseType, system: false, count: r._count._all });
    }

    const list = Array.from(byName.values()).sort(
      (a, b) => Number(b.system) - Number(a.system) || a.name.localeCompare(b.name)
    );
    const detailed = ['true', '1'].includes(String((req.query as any).detailed || '').toLowerCase());
    return res.json(detailed ? list : list.map((c) => c.name));
  } catch (error: any) {
    return sendError(res, error, 'Kategoriyalarni yuklashda xatolik');
  }
});

// GET /api/dds/summary
router.get('/summary', authenticateToken, denyScopedRoles, async (req: AuthRequest, res: Response) => {
  try {
    const { startDate, endDate } = req.query as any;
    const range = queryDayRange(startDate, endDate);

    // Storno juftlari jami kirim/chiqimga kirmaydi (o'chirilgan kirim "Kirim"dan kamayadi)
    const where: Prisma.DdsTransactionWhereInput = { amount: { gt: 0 }, ...LIVE_DDS };
    if (range.start || range.end) {
      where.dateTime = { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) };
    }

    const [periodTx, allGrouped, balances, stored, opening] = await Promise.all([
      prisma.ddsTransaction.findMany({
        where,
        select: { type: true, account: true, expenseType: true, categoryName: true, amount: true, source: true, transferPairId: true },
      }),
      prisma.ddsTransaction.groupBy({ by: ['account', 'type'], _sum: { amount: true } }),
      getAccountBalances(),
      getStoredAccountBalances(),
      getCashOpening(),
    ]);

    let totalIncome = 0;
    let totalExpense = 0;
    let totalCogs = 0;
    let totalOpex = 0;
    let totalTransferOut = 0;
    let trustReceived = 0;

    // Davr ichidagi aylanma — hisoblar kesimida
    const periodFlow: Record<string, { income: number; expense: number; net: number }> = {};
    for (const a of ACCOUNTS) periodFlow[a] = { income: 0, expense: 0, net: 0 };

    const categoryMap: { [cat: string]: { amount: number; type: ExpenseCategoryType } } = {};

    let totalInternalTransfer = 0;
    for (const tx of periodTx) {
      const amt = Number(tx.amount) || 0;
      // Ichki o'tkazma: hisoblar kesimida ko'rinadi, lekin umumiy kirim/chiqimga QO'SHILMAYDI (pul kompaniya ichida qoladi)
      if (tx.transferPairId) {
        if (tx.type === TransactionType.INCOME) {
          periodFlow[tx.account].income += amt;
          totalInternalTransfer += amt;
        } else periodFlow[tx.account].expense += amt;
        continue;
      }
      if (tx.type === TransactionType.INCOME) {
        totalIncome += amt;
        periodFlow[tx.account].income += amt;
        if (tx.source === DdsSource.TRUST_PAYMENT) trustReceived += amt;
      } else {
        totalExpense += amt;
        periodFlow[tx.account].expense += amt;

        if (tx.expenseType === ExpenseCategoryType.COGS) totalCogs += amt;
        else if (tx.expenseType === ExpenseCategoryType.OPEX) totalOpex += amt;
        else totalTransferOut += amt;

        const cat = tx.categoryName || 'Boshqa';
        if (!categoryMap[cat]) {
          categoryMap[cat] = { amount: 0, type: tx.expenseType };
        }
        categoryMap[cat].amount += amt;
      }
    }
    for (const a of ACCOUNTS) periodFlow[a].net = periodFlow[a].income - periodFlow[a].expense;

    // Tekshiruv: AccountBalance (saqlangan qoldiq) barcha DDS yozuvlari yig'indisiga tengmi.
    // Farq bo'lsa — kimdir DDS'ni ledger servisni chetlab yozgan/o'chirgan (masalan Sheets sinxronizatsiyasi).
    const computedBalances: Record<string, number> = {};
    for (const a of ACCOUNTS) computedBalances[a] = 0;
    for (const g of allGrouped) computedBalances[g.account] += balanceDelta(g.type, Number(g._sum.amount) || 0);
    computedBalances.total = ACCOUNTS.reduce((s, a) => s + computedBalances[a], 0);

    const balanceDrift: Record<string, number> = {};
    for (const a of [...ACCOUNTS, 'total']) {
      balanceDrift[a] = Math.round(((computedBalances[a] || 0) - (Number((stored as any)[a]) || 0)) * 100) / 100;
    }
    const balancesInSync = Object.values(balanceDrift).every((d) => Math.abs(d) < 0.01);
    if (!balancesInSync) {
      console.warn('[DDS] Hisob qoldiqlari DDS yozuvlari bilan mos emas (farq):', balanceDrift);
    }

    const netCashFlow = totalIncome - totalExpense;

    const classificationLabel = (t: ExpenseCategoryType) =>
      t === ExpenseCategoryType.COGS
        ? "O'zgaruvchan (COGS)"
        : t === ExpenseCategoryType.OPEX
          ? 'Operatsion (OPEX)'
          : "Pul o'tkazmasi";

    const categoriesBreakdown = Object.entries(categoryMap)
      .map(([catName, data]) => ({
        categoryName: catName,
        classification: classificationLabel(data.type),
        expenseType: data.type,
        amount: data.amount,
        sharePct: totalExpense > 0 ? data.amount / totalExpense : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return res.json({
      // Davr aylanmasi (sana filtri bo'lmasa — butun davr)
      totalInternalTransfer,
      totalIncome,
      totalExpense,
      totalCogs,
      totalOpex,
      totalTransferOut,
      trustReceived,
      netCashFlow,
      periodFlow,
      // Haqiqiy joriy qoldiqlar — AccountBalance jadvalidan (sana filtriga bog'liq emas)
      cashBalance: (balances as any).CASH,
      cardBalance: (balances as any).BANK_CARD,
      settlementBalance: (balances as any).SETTLEMENT_ACCOUNT,
      totalLiquidity: balances.total,
      balances,
      // Kassa shu sanadan hisoblanadi (eski oy qo'shilmaydi) va shu sanadagi boshlang'ich qoldiqlar
      cashStart: CASH_START_YMD,
      opening,
      // Nazorat: DDS yozuvlaridan qayta hisoblangan qoldiq va saqlangan qoldiq orasidagi farq
      computedBalances,
      balanceDrift,
      balancesInSync,
      categoriesBreakdown,
    });
  } catch (error: any) {
    return sendError(res, error, 'DDS hisobotini olishda xatolik');
  }
});

// POST /api/dds — yangi kirim/chiqim (ledger servis orqali: qoldiq va Trust daftari ham yangilanadi)
router.post('/', authenticateToken, requireRoles(WRITE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    const type = String(body.type ?? '').trim().toUpperCase();
    const account = String(body.account ?? '').trim().toUpperCase();
    const categoryName = typeof body.categoryName === 'string' ? body.categoryName.trim() : '';
    const rawExpenseType = String(body.expenseType ?? '').trim().toUpperCase();

    const typedIncome = type === TransactionType.INCOME && typeof body.incomeType === 'string' && body.incomeType.trim() !== '';
    if (!type || !account || (!categoryName && !typedIncome) || body.amount === undefined || body.amount === null || body.amount === '') {
      throw new LedgerError("Majburiy maydonlar to'ldirilmagan: operatsiya turi, hisob, kategoriya va summa");
    }

    // Kirim TZ: valyuta — USD bo'lsa body.amount DOLLARDA, so'mdagi summa = summa × kurs
    const currency = String(body.currency ?? 'UZS').trim().toUpperCase() || 'UZS';
    const rate = body.rate === undefined || body.rate === null || body.rate === '' ? null : parseAmountInput(body.rate);
    const amountCurrency = parseAmountInput(body.amount);
    if (currency === 'USD' && type === TransactionType.INCOME && !(Number(rate) > 0)) {
      throw new LedgerError('Dollardagi kirim kurssiz saqlanmaydi — kursni kiriting');
    }
    const amount = currency === 'USD' && !Number.isNaN(amountCurrency) ? incomeAmountUzs('USD', amountCurrency, rate) : amountCurrency;
    if (Number.isNaN(amount)) {
      throw new LedgerError("Summa noto'g'ri kiritilgan — faqat son bo'lishi kerak (masalan: 1 200 000)");
    }
    if (amount <= 0) throw new LedgerError("Summa 0 dan katta bo'lishi kerak");
    if (amount > MAX_DDS_AMOUNT) {
      throw new LedgerError("Summa juda katta (1 000 000 000 000 so'mdan oshmasligi kerak) — nollar sonini tekshiring");
    }

    if (rawExpenseType && !EXPENSE_TYPES.includes(rawExpenseType)) {
      throw new LedgerError("Xarajat toifasi noto'g'ri (COGS, OPEX yoki INCOME_TRANSFER bo'lishi kerak)");
    }
    // Kirimda xarajat toifasi ma'nosiz — forma standart "COGS" ni yuborib qo'ysa ham INCOME_TRANSFER yoziladi
    const expenseType = type === TransactionType.INCOME ? ExpenseCategoryType.INCOME_TRANSFER : rawExpenseType || undefined;

    if (type === TransactionType.EXPENSE && isTrustIncomeCategory(categoryName)) {
      throw new LedgerError(`"${TRUST_INCOME_CATEGORY}" kategoriyasi faqat KIRIM uchun (Trust bergan pul)`);
    }

    // Token eskirgan bo'lishi mumkin (baza tiklangan / foydalanuvchi o'chirilgan) — aks holda FK xatosi (500) chiqardi
    const author = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, fullName: true } });
    if (!author) {
      return res.status(401).json({ error: 'Sessiya eskirgan — tizimga qaytadan kiring' });
    }

    let sourcePerson =
      (typeof body.sourcePerson === 'string' && body.sourcePerson.trim()) || author.fullName || req.user!.fullName;
    const storeIdIn = typeof body.storeId === 'string' && body.storeId.trim() ? body.storeId.trim() : null;

    // ── Kirim TZ (11.12.2026): tur, kichik tur, kontragent — majburiy; takror — ogohlantirish ──
    let incomeFields: { incomeType?: string; incomeSubtype?: string | null; counterpartyId?: string | null } = {};
    let finalCategory = categoryName;
    let linkPlan: LinkPlan | null = null;
    /** "Cheklar bo'yicha" to'lovda tanlangan davr (cheklar ro'yxati shu davrdan) */
    let payPeriod: string | null = null;
    let linkPool: Awaited<ReturnType<typeof linkPoolFor>> | null = null;
    let linkCtx: { typeCode: string; cpId: string | null } | null = null;
    let buyerPay: { buyerId: string; amount: number } | null = null;
    let dueDate: Date | null = null;
    let proof: { fileName: string; mimeType: string; data: Buffer } | null = null;
    const reviewReasons: string[] = [];
    // TZ 13.12.2026: agentga to'lov — cheklarni tanlab (kutilgan chiqimlar)
    let agentPlan: Awaited<ReturnType<typeof planAgentPayout>> | null = null;
    /** Agentga to'lov: agentlik, davr va usul (umumiy summa — chek tanlanmaydi, egasi 25.12.2026) */
    let agentPay: { agency: { id: string; name: string }; month: string; lump: boolean } | null = null;
    const agentPayoutIn = body.agentPayout && typeof body.agentPayout === 'object' ? (body.agentPayout as Record<string, unknown>) : null;
    if (type === TransactionType.EXPENSE && agentPayoutIn) {
      const agencyId = typeof agentPayoutIn.agencyId === 'string' ? agentPayoutIn.agencyId : '';
      if (!agencyId) throw new LedgerError('Agentlik tanlanmagan');
      const ag = await prisma.agency.findUnique({ where: { id: agencyId }, select: { id: true, name: true } });
      if (!ag) throw new LedgerError('Agentlik topilmadi', 404);
      const paidAt = resolveDateTime(body.dateTime) || new Date();
      agentPay = { agency: ag, month: payPeriodOf(body.payMonth, paidAt), lump: agentPayoutIn.lump === true };
      sourcePerson = ag.name;
      if (agentPay.lump && isNoCommissionAgency(ag.name)) throw new LedgerError(`${ag.name}: bu agentlikka ulush hisoblanmaydi`);
      if (body.confirmDuplicate !== true) {
        const dup = await prisma.ddsTransaction.findFirst({
          where: {
            agencyId, type: TransactionType.EXPENSE, amount: Math.round(amount * 100) / 100, stornedAt: null, stornoOfId: null,
            dateTime: { gte: new Date(paidAt.getTime() - 86400000), lte: new Date(paidAt.getTime() + 86400000) },
          },
          select: { txNumber: true, dateTime: true },
        });
        if (dup) {
          return res.status(409).json({
            error: `Takror bo'lishi mumkin: ${ag.name}ga shu summa ${formatTashkentDateTime(dup.dateTime)} da yozilgan (${dup.txNumber}). Baribir saqlansinmi?`,
            code: 'POSSIBLE_DUPLICATE',
          });
        }
      }
      if (!agentPay.lump) agentPlan = await planAgentPayout(prisma, {
        agencyId,
        dealIds: Array.isArray(agentPayoutIn.dealIds) ? agentPayoutIn.dealIds.map((x) => String(x)) : [],
        amount: Math.round(amount * 100) / 100,
        dealAmounts: agentPayoutIn.dealAmounts && typeof agentPayoutIn.dealAmounts === 'object' ? (agentPayoutIn.dealAmounts as Record<string, number>) : null,
      });
    }
    const hasIncomeType =typeof body.incomeType === 'string' && body.incomeType.trim() !== '';
    if (type === TransactionType.INCOME && (hasIncomeType || incomeRulesOn())) {
      const cpId = typeof body.counterpartyId === 'string' && body.counterpartyId.trim() ? body.counterpartyId.trim() : null;
      const cp = cpId ? await prisma.counterparty.findUnique({ where: { id: cpId } }) : null;
      if (cpId && !cp) throw new LedgerError('Kontragent spravochnikda topilmadi');
      const subtypeRaw = typeof body.incomeSubtype === 'string' && body.incomeSubtype.trim() ? body.incomeSubtype.trim() : null;
      // Bir nechta kichik tur: "Rebus, Novza RB" ko'rinishida saqlanadi
      const subtype = subtypeRaw ? splitSubtypes(subtypeRaw).join(', ') || null : null;
      const rbStores = await rbStoreNames();
      const description0 = typeof body.description === 'string' ? body.description : '';
      const problem = incomeProblem({
        incomeType: String(body.incomeType || ''),
        incomeSubtype: subtype,
        extraSubtypes: rbStores,
        counterpartyGroup: cp?.group,
        hasCounterparty: !!cp,
        currency,
        rate,
        description: description0,
      });
      if (problem) return res.status(400).json({ error: problem, code: 'INCOME_RULE' });
      const def = incomeTypeOf(body.incomeType)!;
      if (def.code === 'TRANSFER') {
        return res.status(400).json({ error: "Ichki o'tkazma alohida yoziladi: qaysi hisobdan qaysi hisobga (ikki bog'liq yozuv)", code: 'INCOME_RULE' });
      }
      incomeFields = { incomeType: def.code, incomeSubtype: subtype, counterpartyId: def.groups.length ? cp!.id : null };
      finalCategory = incomeCategoryFor(def, subtype, !!storeIdIn);
      if (cp && def.groups.length) sourcePerson = cp.name;

      // ── 3–4-bosqich: bog'lash rejasi, moliyachi tasdig'i, asos fayli ──
      const amt = Math.round(amount * 100) / 100;
      if (cp && (def.code === 'PROVIDER_RETURN' || def.code === 'CASH_FOR_GOODS')) {
        // Bir nechta kontragent / kichik tur cheklari (egasi, 14.12.2026)
        linkPool = await linkPoolFor(cp, {
          subtype,
          extraCounterpartyIds: Array.isArray(body.extraCounterpartyIds) ? body.extraCounterpartyIds.map((x) => String(x)) : [],
        });
        if (linkPool.extraCounterparties.length) sourcePerson = [cp.name, ...linkPool.extraCounterparties.map((c) => c.name)].join(' + ');
        const overridePct = parseOverridePct(body.returnPct);
        if (overridePct && typeof overridePct === 'object') return res.status(400).json({ error: overridePct.error, code: 'INCOME_RULE' });
        // Umumiy summa (Uzum, Rebus — egasi 23.12.2026): chek tanlanmaydi, qarzdan ayriladi, ortgani oldindan to'lov
        if (body.lump === true && def.code === 'PROVIDER_RETURN') linkPlan = await planLumpPayment(prisma, { cp, parts: poolParts({ incomeSubtype: subtype, sourcePerson }), amount: amt, month: payPeriodOf(body.payMonth, resolveDateTime(body.dateTime) || new Date()) });
        else if (def.code === 'PROVIDER_RETURN' && body.payMonth) payPeriod = payPeriodOf(body.payMonth, new Date());
        linkPlan ??= await planDealLinks(prisma, {
          overridePct: typeof overridePct === 'number' ? overridePct : null,
          otherDeals: body.otherDeals === true,
          typeCode: def.code,
          cp: linkPool!.cp,
          dealIds: Array.isArray(body.dealIds) ? body.dealIds.map((x) => String(x)) : [],
          amount: amt,
          confirmDiff: body.confirmDiff === true,
          dealAmounts: body.dealAmounts && typeof body.dealAmounts === 'object' ? (body.dealAmounts as Record<string, number>) : null,
          description: typeof body.description === 'string' ? body.description : null,
        });
      } else if (cp && def.code === 'DEBT_REPAYMENT') {
        linkPlan = await planDebtRepayment(prisma, {
          cpId: cp.id,
          debtCardId: typeof body.debtCardId === 'string' && body.debtCardId.trim() ? body.debtCardId.trim() : null,
          amount: amt,
        });
      } else if (cp && def.code === 'SALE') {
        // Xaridor qarzi bo'lsa — eng eski sotuvdan yopiladi; ortig'i yoki sotuvsiz to'lov — avans (tasdiq kutadi)
        const buyer = await buyerOfCounterparty(cp);
        const debt = buyer?.debt || 0;
        if (buyer && debt > 0) buyerPay = { buyerId: buyer.id, amount: Math.min(amt, debt) };
        if (amt > debt + 0.5) reviewReasons.push(debt > 0 ? "Qarzdan ortiq to'lov — ortig'i avans" : "Sotuvga bog'lanmagan to'lov (avans)");
      }
      if (linkPlan?.reviewReason) reviewReasons.push(linkPlan.reviewReason);
      if (def.code === 'OTHER') reviewReasons.push('"Boshqa kirim" — moliyachi tasdiqlaydi');
      linkCtx = { typeCode: def.code, cpId: def.groups.length ? cp!.id : null };
      const dueRaw = typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? body.dueDate : null;
      dueDate = dueRaw ? new Date(`${dueRaw}T12:00:00+05:00`) : null;

      const proofIn = cleanProof(body.proof);
      if (proofIn && 'error' in proofIn) throw new LedgerError(proofIn.error);
      proof = proofIn && !('error' in proofIn) ? proofIn : null;
      if (!proof && proofRulesOn() && proofRequired(account, amt)) {
        return res.status(400).json({
          error: "Bank kartasiga kirim uchun asos fayli kerak (o'tkazma skrini yoki kvitansiya rasmi)",
          code: 'PROOF_REQUIRED',
        });
      }

      // Takror (TZ 2-tekshiruv): shu kontragent + shu summa ±1 kun — tasdiqsiz saqlanmaydi
      if (cp && def.groups.length && body.confirmDuplicate === true) reviewReasons.push('Takror ogohlantirishidan keyin saqlangan');
      if (cp && def.groups.length && body.confirmDuplicate !== true) {
        const at = resolveDateTime(body.dateTime) || new Date();
        const dup = await prisma.ddsTransaction.findFirst({
          where: {
            type: TransactionType.INCOME,
            counterpartyId: cp.id,
            amount: Math.round(amount * 100) / 100,
            stornedAt: null,
            dateTime: { gte: new Date(at.getTime() - 86400000), lte: new Date(at.getTime() + 86400000) },
          },
          select: { txNumber: true, dateTime: true },
        });
        if (dup) {
          return res.status(409).json({
            error: `Takror bo'lishi mumkin: ${cp.name}dan shu summa ${formatTashkentDateTime(dup.dateTime)} da yozilgan (${dup.txNumber}). Baribir saqlansinmi?`,
            code: 'POSSIBLE_DUPLICATE',
          });
        }
      }
    }
    const description = typeof body.description === 'string' && body.description.trim() ? body.description.trim() : null;

    // Qo'shimcha mezonlar (egasi, 15.12.2026): majburiylari to'ldirilmasa — saqlanmaydi
    const extrasRes = cleanDdsExtras(await loadCriteria(), body.extra, type);
    if ('error' in extrasRes) return res.status(400).json({ error: extrasRes.error, code: 'EXTRA_RULE' });
    const extras = extrasRes.value;

    // "Tuzatish": asl operatsiya raqami (TX-…) berilsa — yozuv unga havola qiladi (asl yozuv o'zgarmaydi)
    let correctsId: string | null = null;
    const correctsTx = typeof body.correctsTxNumber === 'string' ? body.correctsTxNumber.trim().toUpperCase() : '';
    if (correctsTx) {
      const original = await prisma.ddsTransaction.findUnique({ where: { txNumber: correctsTx }, select: { id: true } });
      if (!original) throw new LedgerError(`Tuzatilayotgan operatsiya topilmadi: ${correctsTx}`);
      correctsId = original.id;
    }

    const totalAmount = Math.round(amount * 100) / 100;
    const actor = { role: req.user!.role, reason: periodReasonOf(body) };
    const when = resolveDateTime(body.dateTime);
    // Kunlik kassa yopilgan bo'lsa — shu kunga faqat moliyachi/admin yozadi
    await assertDayOpen(when || new Date(), req.user!.role);

    // Xaridor qarzi: mavjud sotuv yadrosi orqali (eng eski sotuvdan), DDS yozuvlari kirim turi va kontragent bilan belgilanadi
    const paidToSales = buyerPay ? buyerPay.amount : 0;
    if (buyerPay) {
      const usdNote = currency === 'USD' ? ` (${amountCurrency} $ × ${rate})` : '';
      await payBuyerDebt(buyerPay.buyerId, {
        amount: paidToSales,
        account: account as AccountType,
        date: when || null,
        note: description ? `${description}${usdNote}` : usdNote.trim() || null,
        userId: author.id,
        actor,
        dds: incomeFields,
      });
    }
    const restAmount = Math.round((totalAmount - paidToSales) * 100) / 100;
    const keepCurrency = currency === 'USD' && paidToSales === 0;
    const reviewReason = reviewReasons.length ? reviewReasons.join('; ') : null;

    let created: Awaited<ReturnType<typeof createDds>>;
    if (restAmount > 0.004) {
      created = await prisma.$transaction(async (tx) => {
        const row = await createDdsInTx(tx, {
          correctsId,
          dateTime: when,
          type,
          account,
          expenseType,
          categoryName: agentPay ? AGENT_PAYOUT_CATEGORY : finalCategory,
          // Agent ulushi chek foydasidan allaqachon ayrilgan — to'lov P&L xarajati emas, majburiyatni yopadi
          ...(agentPay ? { expenseType: ExpenseCategoryType.INCOME_TRANSFER } : {}),
          ...incomeFields,
          currency: keepCurrency ? 'USD' : 'UZS',
          amountCurrency: keepCurrency ? amountCurrency : null,
          rate: keepCurrency ? rate : null,
          sourcePerson,
          amount: restAmount,
          description,
          createdById: author.id,
          // "Do'kondan tushum" kirimi uchun: qaysi do'konning qarzi kamayadi (ledger tekshiradi)
          storeId: storeIdIn,
          // Davr: o'tgan ("Tekshiruvda") oyga faqat moliyachi/admin, sabab bilan
          actor,
          needsReview: !!reviewReason,
          reviewReason,
        });
        // Provayder to'lovi qaysi oy uchun (TZ 24.12.2026)
        if (linkPlan?.month) await tx.ddsTransaction.update({ where: { id: row.id }, data: { payMonth: linkPlan.month, lump: true } });
        else if (payPeriod) await tx.ddsTransaction.update({ where: { id: row.id }, data: { payMonth: payPeriod } });
        if (linkCtx) await applyLinksInTx(tx, row, { ...linkCtx, plan: linkPlan, dueDate });
        if (agentPay) await tx.ddsTransaction.update({ where: { id: row.id }, data: { agencyId: agentPay.agency.id, lump: agentPay.lump, payMonth: agentPay.lump ? agentPay.month : null } });
        if (agentPlan) await applyAgentLinksInTx(tx, row.id, agentPlan.links);
        // Umumiy summa: agentlikning hamma umumiy to'lovlari o'z davri cheklariga (eng eskisidan) qayta taqsimlanadi
        if (agentPay) await refreshAgentLinksInTx(tx, agentPay.agency);
        return row;
      }, { timeout: 30_000 });
      emitRealtime('dds:updated', { id: created.id });
      if (created.source === DdsSource.TRUST_PAYMENT) emitRealtime('trust:updated', {});
      if (created.source === DdsSource.STORE_PAYMENT || created.source === DdsSource.QODIR_PAYMENT) emitRealtime('stores:updated', {});
    } else {
      // Hammasi sotuv qarziga ketdi — javob uchun shu to'lovning oxirgi DDS yozuvi
      const last = await prisma.ddsTransaction.findFirst({
        where: { source: DdsSource.SALE_PAYMENT, createdById: author.id, counterpartyId: incomeFields.counterpartyId || undefined },
        orderBy: { createdAt: 'desc' },
      });
      if (!last) throw new LedgerError("To'lov yozildi, lekin yozuvni o'qib bo'lmadi — sahifani yangilang", 500);
      created = last;
    }
    if (extras.length) {
      created = await prisma.ddsTransaction.update({ where: { id: created.id }, data: { extra: extras as unknown as Prisma.InputJsonValue } });
    }
    if (proof) {
      await prisma.ddsAttachment.create({
        data: { ddsTransactionId: created.id, fileName: proof.fileName, mimeType: proof.mimeType, size: proof.data.length, data: proof.data, createdById: author.id },
      });
    }
    // Kunning kursi hali yozilmagan bo'lsa — shu kirim kursi kun kursi bo'ladi
    if (currency === 'USD' && rate) {
      const ymd = ymdOfDate(created.dateTime);
      await prisma.exchangeRate.upsert({ where: { ymd }, create: { ymd, rate }, update: {} }).catch(() => undefined);
    }
    if (created.isLate) {
      await prisma.auditLog
        .create({
          data: {
            userId: author.id,
            entity: 'DdsTransaction',
            entityId: created.id,
            action: 'LATE_ENTRY',
            newValues: { txNumber: created.txNumber, dateTime: created.dateTime, amount: Number(created.amount), reason: created.lateReason },
          },
        })
        .catch(() => undefined);
    }

    const isTrustPayment = created.source === DdsSource.TRUST_PAYMENT;
    const [balances, trustLedger] = await Promise.all([
      getAccountBalances(),
      isTrustPayment ? getTrustLedger() : Promise.resolve(null),
    ]);

    return res.status(201).json({
      ...serializeTx(created),
      // Kirim TZ: nimaga bog'landi (klient xabari uchun)
      linked: {
        deals: linkPlan?.links.filter((l) => l.kind === 'DEAL').length || 0,
        paidToSales,
        advance: buyerPay || linkCtx?.typeCode === 'SALE' ? restAmount : linkPlan?.advance || 0,
        expected: linkPlan?.expected ?? null,
        // Umumiy summa rejimi: to'lovdan keyin qolgan qarz
        debtLeft: linkPlan?.debtLeft ?? null,
        payMonth: linkPlan?.month ?? null,
        agentDeals: agentPlan?.links.length || 0,
        ...(agentPay?.lump ? await agentPayState(agentPay.agency, agentPay.month) : {}),
      },
      balances,
      // Faqat Trust to'lovida: Trust hisob-kitobining yangi holati { totalDebt, totalPaid, balance }
      trust: trustLedger ? trustLedger.overall : null,
    });
  } catch (error: any) {
    return sendError(res, error, 'Tranzaksiyani saqlashda kutilmagan xatolik yuz berdi');
  }
});

// PUT /api/dds/opening — kassa boshlang'ich qoldig'i (ADMIN/CFO, sabab bilan; jurnalga yoziladi)
router.put('/opening', authenticateToken, requireRoles([Role.ADMIN, Role.CFO]), async (req: AuthRequest, res: Response) => {
  try {
    const reason = String(req.body?.reason ?? '').trim();
    if (reason.length < 5) return res.status(400).json({ error: 'Sabab yozilishi shart (kamida 5 belgi)' });
    const values: Record<string, number> = {};
    for (const a of ACCOUNTS) {
      if (req.body?.[a] === undefined) continue;
      const c = cleanCashOpening(req.body[a]);
      if ('error' in c) return res.status(400).json({ error: c.error });
      values[a] = c.value;
    }
    const opening = await saveCashOpening(values, req.user!.id, reason);
    return res.json({ opening, balances: await getAccountBalances() });
  } catch (error: any) {
    return sendError(res, error, "Boshlang'ich qoldiqni saqlashda xatolik");
  }
});

// POST /api/dds/rebuild-balances — hisob qoldiqlarini barcha DDS yozuvlaridan qayta hisoblaydi (ADMIN)
router.post('/rebuild-balances', authenticateToken, requireRoles([Role.ADMIN]), async (req: AuthRequest, res: Response) => {
  try {
    const before = await getAccountBalances();
    await rebuildAccountBalances();
    const balances = await getAccountBalances();
    emitRealtime('dds:updated', { rebuilt: true });
    return res.json({ success: true, before, balances });
  } catch (error: any) {
    return sendError(res, error, 'Qoldiqlarni qayta hisoblashda xatolik');
  }
});

/** from (majburiy) / to (ixtiyoriy) — YYYY-MM-DD; bitim sanasi Toshkent kuni bo'yicha olinadi */
function checkExpenseRange(fromRaw: unknown, toRaw: unknown) {
  const ymd = (value: unknown, label: string, required: boolean): string | null => {
    const s = value === undefined || value === null ? '' : String(value).trim();
    if (!s) {
      if (required) throw new LedgerError(`"${label}" sanasi majburiy (YYYY-MM-DD ko'rinishida)`);
      return null;
    }
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
    if (!d || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
      throw new LedgerError(`"${label}" sanasi noto'g'ri — YYYY-MM-DD ko'rinishida bo'lishi kerak (masalan 2026-11-10)`);
    }
    return s;
  };
  const from = ymd(fromRaw, 'from', true)!;
  const to = ymd(toRaw, 'to', false);
  if (to && to < from) throw new LedgerError('"to" sanasi "from" sanasidan oldin bo\'lishi mumkin emas');
  return { from, to, range: tashkentDayRange(from, to) };
}

// GET /api/dds/check-expenses/preview?from=YYYY-MM-DD&to=YYYY-MM-DD — DDS'ga hali yozilmagan chek xarajatlari (ADMIN)
router.get('/check-expenses/preview', authenticateToken, requireRoles([Role.ADMIN]), async (req: AuthRequest, res: Response) => {
  try {
    const { from, to, range } = checkExpenseRange((req.query as any).from, (req.query as any).to);
    const pending = await listPendingCheckExpenses(range);
    return res.json({
      from,
      to,
      count: pending.count,
      total: pending.total,
      items: pending.items.map((i) => ({
        dealId: i.dealId,
        dealNumber: i.dealNumber,
        date: i.date,
        dateLabel: formatTashkentDateTime(i.date),
        customerName: i.customerName,
        storeName: i.storeName,
        amount: i.amount,
      })),
      // Qodir aka cheklari xarajatga olinmaydi; total — bitimlardagi "mijozga berilgan summa" yig'indisi
      qodirSkipped: { count: pending.qodirCount, total: pending.qodirTotal },
      zeroSkipped: { count: pending.zeroCount },
    });
  } catch (error: any) {
    return sendError(res, error, "Chek xarajatlari ro'yxatini yuklashda xatolik");
  }
});

// POST /api/dds/check-expenses/apply { from, to?, account? } — chek xarajatlarini DDS'ga ommaviy yozish (ADMIN).
// Har bir yozuv BITIM SANASI bilan yoziladi. Idempotent: yozilgani qayta yozilmaydi.
router.post('/check-expenses/apply', authenticateToken, requireRoles([Role.ADMIN]), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const { range } = checkExpenseRange(body.from, body.to);

    const rawAccount = body.account === undefined || body.account === null ? '' : String(body.account).trim().toUpperCase();
    if (rawAccount && !ACCOUNTS.includes(rawAccount)) {
      throw new LedgerError("Hisob turi noto'g'ri (CASH, BANK_CARD yoki SETTLEMENT_ACCOUNT bo'lishi kerak)");
    }
    const account = (rawAccount || AccountType.CASH) as AccountType;

    // Token eskirgan bo'lishi mumkin — aks holda har bir yozuv FK xatosi bilan yiqilardi
    const author = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true } });
    if (!author) return res.status(401).json({ error: 'Sessiya eskirgan — tizimga qaytadan kiring' });

    // Ko'rsatilgan ro'yxat bilan hozirgi holat mos kelishi shart — orada yangi bitim tasdiqlangan bo'lsa,
    // foydalanuvchi ko'rmagan summa yozilib ketmasin.
    if (body.expectedCount !== undefined || body.expectedTotal !== undefined) {
      const now = await listPendingCheckExpenses(range);
      const expCount = Number(body.expectedCount);
      const expTotal = Number(body.expectedTotal);
      if (now.count !== expCount || Math.abs(now.total - expTotal) > 0.5) {
        return res.status(409).json({
          error: "Ro'yxat o'zgargan — «Ko'rsatish» tugmasini qayta bosing va yangi ro'yxatni tekshiring",
          count: now.count,
          total: now.total,
        });
      }
    }

    const result = await applyPendingCheckExpenses(range, { account, createdById: author.id });
    const balances = await getAccountBalances();
    return res.json({
      success: result.failed.length === 0,
      created: result.created,
      skipped: result.skipped,
      total: result.total,
      failed: result.failed,
      balances,
    });
  } catch (error: any) {
    return sendError(res, error, "Chek xarajatlarini DDS'ga yozishda xatolik");
  }
});

// DELETE /api/dds/all — barcha tranzaksiyalarni o'chirish (qoldiqlar 0, Trust to'lovlari ham o'chadi)
router.delete('/all', authenticateToken, requireRoles([Role.ADMIN]), requireAdminConfirm, async (req: AuthRequest, res: Response) => {
  try {
    // Trust daftaridagi PAYMENT yozuvlari DDS bilan birga o'chadi (onDelete: Cascade)
    const result = await prisma.ddsTransaction.deleteMany({});
    await rebuildAccountBalances();
    const balances = await getAccountBalances();
    emitRealtime('dds:updated', { cleared: true });
    emitRealtime('trust:updated', {});
    emitRealtime('stores:updated', {});
    return res.json({
      success: true,
      deletedCount: result.count,
      balances,
      message: "Barcha kirim-chiqim operatsiyalari o'chirildi. Balans 0 qilindi.",
    });
  } catch (error: any) {
    return sendError(res, error, 'Tranzaksiyalarni tozalashda xatolik');
  }
});

// GET /api/dds/income-meta?date=YYYY-MM-DD — kirim formasi uchun: turlar, kontragentlar, kun kursi
router.get('/income-meta', authenticateToken, requireRoles(WRITE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : tashkentToday();
    const [counterparties, rate, rbStores] = await Promise.all([listCounterparties(), rateFor(date), rbStoreNames()]);
    return res.json({
      // Provayder to'lovi kichik turlariga "... RB" do'konlari qo'shiladi (egasi, 14.12.2026); bir nechtasi tanlanadi
      // multi — kichik tur bir nechta tanlanadi (hamma turlarda); multiCounterparty — provayder to'lovida bir nechta kontragent
      types: INCOME_TYPES.map((x) => ({
        ...x,
        subtypes: x.code === 'PROVIDER_RETURN' ? [...x.subtypes, ...rbStores.filter((s) => !x.subtypes.includes(s))] : x.subtypes,
        // Rebus tanlansa — faqat uning do'konlari chiqadi (egasi, 24.12.2026)
        ...(x.code === 'PROVIDER_RETURN' ? { payerStores: { Rebus: REBUS_STORES } } : {}),
        multi: x.subtypes.length > 0,
        multiCounterparty: x.code === 'PROVIDER_RETURN' || x.code === 'CASH_FOR_GOODS',
      })),
      groups: COUNTERPARTY_GROUPS.map((code) => ({ code, label: COUNTERPARTY_GROUP_LABELS[code] })),
      counterparties: counterparties.map((c) => ({ id: c.id, name: c.name, group: c.group, returnPct: c.returnPct === null ? null : Number(c.returnPct), matchNames: c.matchNames, lump: isLumpPayer(c.name) })),
      rate,
      canEditDirectory: STORNO_ROLES.includes(req.user!.role),
    });
  } catch (error: any) {
    return sendError(res, error, "Kirim ma'lumotnomasini yuklashda xatolik");
  }
});

// POST /api/dds/counterparties — yangi kontragent (faqat moliyachi/admin)
router.post('/counterparties', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const name = String(req.body?.name || '').trim();
    const group = String(req.body?.group || '').trim().toUpperCase();
    if (name.length < 2) throw new LedgerError('Kontragent nomi kiritilmagan');
    if (!(COUNTERPARTY_GROUPS as string[]).includes(group)) throw new LedgerError("Kontragent guruhi noto'g'ri");
    const exists = await prisma.counterparty.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
    if (exists) throw new LedgerError(`"${exists.name}" spravochnikda allaqachon bor (bir shaxs — bitta kartochka)`, 409);
    const created = await prisma.counterparty.create({ data: { name, group, phone: String(req.body?.phone || '').trim() || null } });
    await prisma.auditLog
      .create({ data: { userId: req.user!.id, entity: 'Counterparty', entityId: created.id, action: 'CREATE', newValues: { name, group } } })
      .catch(() => undefined);
    return res.status(201).json({ id: created.id, name: created.name, group: created.group });
  } catch (error: any) {
    return sendError(res, error, "Kontragentni qo'shishda xatolik");
  }
});

// PUT /api/dds/rate — kunning $ kursi (moliyachi/admin) { date, rate }
router.put('/rate', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const ymd = String(req.body?.date || '');
    const rate = parseAmountInput(req.body?.rate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new LedgerError("Sana noto'g'ri (YYYY-MM-DD)");
    if (!(rate > 0) || rate > 1_000_000) throw new LedgerError("Kurs noto'g'ri");
    await prisma.exchangeRate.upsert({ where: { ymd }, create: { ymd, rate }, update: { rate } });
    await prisma.auditLog
      .create({ data: { userId: req.user!.id, entity: 'ExchangeRate', entityId: ymd, action: 'UPDATE', newValues: { rate } } })
      .catch(() => undefined);
    return res.json({ ymd, rate, exact: true });
  } catch (error: any) {
    return sendError(res, error, 'Kursni saqlashda xatolik');
  }
});

// GET /api/dds/link-options?counterpartyId&incomeType — kirimni nimaga bog'lash mumkin (cheklar / qarz kartochkalari / xaridor qarzi)
router.get('/link-options', authenticateToken, requireRoles(WRITE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const cp = await prisma.counterparty.findUnique({ where: { id: String(req.query.counterpartyId || '') } });
    if (!cp) return res.json({ deals: [], debtCards: [], buyer: null, returnPct: null });
    const subtype = String(req.query.subtype || '');
    const pool = await linkPoolFor(cp, {
      subtype,
      extraCounterpartyIds: String(req.query.extraCp || '').split(',').map((x) => x.trim()).filter(Boolean),
    });
    const incomeType = String(req.query.incomeType || '').toUpperCase();
    const out = await linkOptions(incomeType === 'PROVIDER_RETURN' ? cp : pool.cp, incomeType, {
      otherDeals: req.query.others === '1',
      period: req.query.period ? payPeriodOf(req.query.period, new Date()) : null,
      parts: [...splitSubtypes(subtype), ...pool.extraCounterparties.map((c) => c.name)],
    });
    return res.json({ ...out, returnPct: cp.returnPct === null ? null : Number(cp.returnPct) });
  } catch (error: any) {
    return sendError(res, error, "Bog'lash variantlarini yuklashda xatolik");
  }
});

// ── TZ 13.12.2026: kontragent avansi va agentga to'lov variantlari ──
// GET /api/dds/advances?counterpartyId= — kontragentning cheklarga taqsimlanmagan avansi
router.get('/advances', authenticateToken, requireRoles(WRITE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const cpId = String(req.query.counterpartyId || '');
    if (!cpId) return res.json({ rows: [], total: 0 });
    return res.json(await counterpartyAdvances(cpId));
  } catch (error: any) {
    return sendError(res, error, 'Avansni yuklashda xatolik');
  }
});

// POST /api/dds/advances/allocate { counterpartyId, dealIds } — "Avansni taqsimlash" (eng eski chekdan)
router.post('/advances/allocate', authenticateToken, requireRoles(WRITE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const cp = await prisma.counterparty.findUnique({ where: { id: String(body.counterpartyId || '') } });
    if (!cp) throw new LedgerError('Kontragent topilmadi', 404);
    const dealIds = Array.isArray(body.dealIds) ? body.dealIds.map((x) => String(x)) : [];
    const result = await prisma.$transaction((tx) => allocateAdvanceInTx(tx, cp, dealIds));
    await prisma.auditLog
      .create({ data: { userId: req.user!.id, entity: 'Counterparty', entityId: cp.id, action: 'ADVANCE_ALLOCATE', newValues: { dealIds, ...result } as any } })
      .catch(() => undefined);
    emitRealtime('dds:updated', {});
    return res.json(result);
  } catch (error: any) {
    return sendError(res, error, 'Avansni taqsimlashda xatolik');
  }
});

// ── Provayder qarzi oyma-oy (TZ 24.12.2026) ──
const providerOf = async (id: unknown) => {
  const cp = await prisma.counterparty.findUnique({ where: { id: String(id || '') } });
  if (!cp || cp.group !== 'PROVIDER') throw new LedgerError('Provayder topilmadi', 404);
  return cp;
};
const MONTH_READ_ROLES: Role[] = [...WRITE_ROLES, Role.COO, Role.VIEWER];

// GET /api/dds/provider-months?counterpartyId= — oylar jadvali; &period= — davr filtri; &month=2026-12 — shu oy cheklari va to'lovlari
router.get('/provider-months', authenticateToken, requireRoles(MONTH_READ_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    if (!req.query.counterpartyId) {
      const rows = await prisma.counterparty.findMany({ where: { group: 'PROVIDER', isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
      return res.json({ providers: rows });
    }
    const cp = await providerOf(req.query.counterpartyId);
    return res.json(req.query.month ? await providerMonthDetail(cp, String(req.query.month)) : await providerMonths(cp, req.query.period ? payPeriodOf(req.query.period, new Date()) : null));
  } catch (error: any) {
    return sendError(res, error, "Oylar bo'yicha qarzni yuklashda xatolik");
  }
});

// POST /api/dds/provider-months/carry { counterpartyId, month, date, note } — "Qoldiqni keyingi oyga o'tkazish" (pul harakati yaratilmaydi)
router.post('/provider-months/carry', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const cp = await providerOf(body.counterpartyId);
    const date = resolveDateTime(body.date) || new Date();
    const result = await prisma.$transaction(
      (tx) => carryAdvanceInTx(tx, cp, { ym: String(body.month || ''), date, note: String(body.note || ''), userId: req.user!.id }),
      { timeout: 30_000 }
    );
    await prisma.auditLog
      .create({ data: { userId: req.user!.id, entity: 'Counterparty', entityId: cp.id, action: 'ADVANCE_CARRY', newValues: { ...result, date, note: String(body.note || '').trim() } as any } })
      .catch(() => undefined);
    emitRealtime('dds:updated', {});
    return res.json(result);
  } catch (error: any) {
    return sendError(res, error, "Qoldiqni o'tkazishda xatolik");
  }
});

// ── Agentlarga qarzimiz oyma-oy (egasi 25.12.2026: Rebus kabi, faqat pulni biz beramiz) ──
const agencyOf = async (id: unknown) => {
  const ag = await prisma.agency.findUnique({ where: { id: String(id || '') }, select: { id: true, name: true } });
  if (!ag) throw new LedgerError('Agentlik topilmadi', 404);
  return ag;
};
/** To'lovdan keyingi holat (saqlandi xabari uchun) */
async function agentPayState(agency: { id: string; name: string }, month: string) {
  const { totals } = await agentMonths(agency, month);
  return { debtLeft: totals.debt, advance: totals.debt > 0.5 ? 0 : totals.advance, payMonth: month };
}

// GET /api/dds/agent-months — agentliklar; ?period= — hammasining shu davr qarzi; ?agencyId= — oylar jadvali (&period=); &month= — shu davr cheklari va to'lovlari
router.get('/agent-months', authenticateToken, requireRoles(MONTH_READ_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    if (!req.query.agencyId) return res.json(req.query.period ? await agentsSummary(payPeriodOf(req.query.period, new Date())) : { providers: await agentAgencies() });
    const ag = await agencyOf(req.query.agencyId);
    return res.json(req.query.month ? await agentMonthDetail(ag, String(req.query.month)) : await agentMonths(ag, req.query.period ? payPeriodOf(req.query.period, new Date()) : null));
  } catch (error: any) {
    return sendError(res, error, "Agentlarga qarzni yuklashda xatolik");
  }
});

// POST /api/dds/agent-months/carry { agencyId, month, date, note } — avansni keyingi oyga o'tkazish (pul harakati yaratilmaydi)
router.post('/agent-months/carry', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const ag = await agencyOf(body.agencyId);
    const date = resolveDateTime(body.date) || new Date();
    const result = await prisma.$transaction(
      (tx) => carryAgentAdvanceInTx(tx, ag, { ym: String(body.month || ''), date, note: String(body.note || ''), userId: req.user!.id }),
      { timeout: 30_000 }
    );
    await prisma.auditLog
      .create({ data: { userId: req.user!.id, entity: 'Agency', entityId: ag.id, action: 'ADVANCE_CARRY', newValues: { ...result, date, note: String(body.note || '').trim() } as any } })
      .catch(() => undefined);
    emitRealtime('dds:updated', {});
    return res.json(result);
  } catch (error: any) {
    return sendError(res, error, "Qoldiqni o'tkazishda xatolik");
  }
});

// GET /api/dds/agent-deals?agencyId=&agentId=&onlyReceived=1 — agentga to'lov formasi uchun: to'lanmagan agent ulushlari
router.get('/agent-deals', authenticateToken, requireRoles(WRITE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const agencyId = String(req.query.agencyId || '');
    if (!agencyId) return res.json({ deals: [] });
    const deals = await agencyDeals({
      agencyId,
      agentId: req.query.agentId ? String(req.query.agentId) : null,
      onlyUnpaid: true,
      onlyReceived: String(req.query.onlyReceived || '') === '1',
    });
    return res.json({ deals });
  } catch (error: any) {
    return sendError(res, error, 'Agent cheklarini yuklashda xatolik');
  }
});

// PUT /api/dds/counterparties/:id — kontragent kartochkasi: guruh, qaytarish foizi, mos nomlar, faollik (moliyachi/admin)
router.put('/counterparties/:id', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const data: Prisma.CounterpartyUpdateInput = {};
    if (typeof body.group === 'string') {
      if (!(COUNTERPARTY_GROUPS as readonly string[]).includes(body.group)) throw new LedgerError("Guruh noto'g'ri");
      data.group = body.group;
    }
    if (body.returnPct !== undefined) {
      const pct = body.returnPct === null || body.returnPct === '' ? null : Number(body.returnPct);
      // 87 yoki 0.87 — ikkalasi ham qabul qilinadi
      const norm = pct === null ? null : pct > 1 ? pct / 100 : pct;
      if (norm !== null && !(norm > 0 && norm <= 1)) throw new LedgerError("Qaytarish foizi 1 dan 100 gacha bo'lishi kerak");
      data.returnPct = norm;
    }
    if (body.matchNames !== undefined) data.matchNames = String(body.matchNames || '').trim() || null;
    if (typeof body.isActive === 'boolean') data.isActive = body.isActive;
    const before = await prisma.counterparty.findUnique({ where: { id: req.params.id } });
    if (!before) return res.status(404).json({ error: 'Kontragent topilmadi' });
    const row = await prisma.counterparty.update({ where: { id: req.params.id }, data });
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          entity: 'Counterparty',
          entityId: row.id,
          action: 'UPDATE',
          oldValues: { group: before.group, returnPct: before.returnPct === null ? null : Number(before.returnPct), matchNames: before.matchNames, isActive: before.isActive },
          newValues: { group: row.group, returnPct: row.returnPct === null ? null : Number(row.returnPct), matchNames: row.matchNames, isActive: row.isActive },
        },
      })
      .catch(() => undefined);
    return res.json({ id: row.id, name: row.name, group: row.group, returnPct: row.returnPct === null ? null : Number(row.returnPct), matchNames: row.matchNames, isActive: row.isActive });
  } catch (error: any) {
    return sendError(res, error, 'Kontragentni saqlashda xatolik');
  }
});

// GET /api/dds/debt-cards — qarz / kapital kartochkalari (?open=1 — faqat ochiqlari)
router.get('/debt-cards', authenticateToken, requireRoles([...WRITE_ROLES, Role.COO, Role.VIEWER]), async (req: AuthRequest, res: Response) => {
  try {
    const cards = await prisma.debtCard.findMany({
      where: String(req.query.open || '') === '1' ? { closedAt: null } : {},
      include: { counterparty: { select: { name: true } } },
      orderBy: [{ closedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }],
    });
    return res.json({ cards: cards.map(serializeDebtCard) });
  } catch (error: any) {
    return sendError(res, error, 'Qarz kartochkalarini yuklashda xatolik');
  }
});

// POST /api/dds/debt-cards — qarz kartochkasini qo'lda ochish (masalan, "bizga qarzdor") { counterpartyId, kind, amount, dueDate?, title?, note? }
router.post('/debt-cards', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const kind = String(body.kind || 'THEY_OWE').toUpperCase();
    if (!DEBT_CARD_KINDS.includes(kind)) throw new LedgerError("Kartochka turi noto'g'ri");
    const amount = parseAmountInput(body.amount);
    if (!(amount > 0)) throw new LedgerError("Summa 0 dan katta bo'lishi kerak");
    const cp = await prisma.counterparty.findUnique({ where: { id: String(body.counterpartyId || '') } });
    if (!cp) throw new LedgerError('Kontragent spravochnikda topilmadi');
    const due = typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? new Date(`${body.dueDate}T12:00:00+05:00`) : null;
    const card = await prisma.debtCard.create({
      data: {
        counterpartyId: cp.id,
        kind,
        amount: Math.round(amount * 100) / 100,
        dueDate: due,
        title: typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : null,
        note: typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null,
        createdById: req.user!.id,
      },
      include: { counterparty: { select: { name: true } } },
    });
    await prisma.auditLog
      .create({ data: { userId: req.user!.id, entity: 'DebtCard', entityId: card.id, action: 'CREATE', newValues: { counterparty: cp.name, kind, amount: Number(card.amount) } } })
      .catch(() => undefined);
    return res.status(201).json(serializeDebtCard(card));
  } catch (error: any) {
    return sendError(res, error, 'Qarz kartochkasini saqlashda xatolik');
  }
});

// GET /api/dds/attachments/:attId — asos faylining o'zi
router.get('/attachments/:attId', authenticateToken, denyScopedRoles, async (req: AuthRequest, res: Response) => {
  try {
    const att = await prisma.ddsAttachment.findUnique({ where: { id: req.params.attId } });
    if (!att) return res.status(404).json({ error: 'Fayl topilmadi' });
    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(att.fileName)}"`);
    return res.send(Buffer.from(att.data));
  } catch (error: any) {
    return sendError(res, error, 'Faylni yuklashda xatolik');
  }
});

// GET /api/dds/:id/attachments — yozuvning asos fayllari ro'yxati
router.get('/:id/attachments', authenticateToken, denyScopedRoles, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await prisma.ddsAttachment.findMany({
      where: { ddsTransactionId: req.params.id },
      select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    return res.json({ attachments: rows });
  } catch (error: any) {
    return sendError(res, error, 'Fayllarni yuklashda xatolik');
  }
});

// POST /api/dds/:id/attachments — asos faylini keyin biriktirish { proof: { fileName, mimeType, dataBase64 } }
router.post('/:id/attachments', authenticateToken, requireRoles(WRITE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const proofIn = cleanProof(req.body?.proof);
    if (!proofIn) throw new LedgerError('Fayl yuborilmadi');
    if ('error' in proofIn) throw new LedgerError(proofIn.error);
    const row = await prisma.ddsTransaction.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!row) return res.status(404).json({ error: 'Tranzaksiya topilmadi' });
    const att = await prisma.ddsAttachment.create({
      data: { ddsTransactionId: row.id, fileName: proofIn.fileName, mimeType: proofIn.mimeType, size: proofIn.data.length, data: proofIn.data, createdById: req.user!.id },
      select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true },
    });
    return res.status(201).json(att);
  } catch (error: any) {
    return sendError(res, error, 'Faylni saqlashda xatolik');
  }
});

// POST /api/dds/:id/confirm — moliyachi tasdig'i (takror / farq / avans / "boshqa kirim" belgilari olinadi)
router.post('/:id/confirm', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const row = await prisma.ddsTransaction.findUnique({ where: { id: req.params.id } });
    if (!row) return res.status(404).json({ error: 'Tranzaksiya topilmadi' });
    if (row.stornedAt) throw new LedgerError('Storno qilingan yozuv tasdiqlanmaydi', 409);
    const updated = await prisma.ddsTransaction.update({
      where: { id: row.id },
      data: { needsReview: false, confirmedAt: new Date(), confirmedById: req.user!.id },
      include: { deal: { select: { id: true, dealNumber: true } } },
    });
    await prisma.auditLog
      .create({ data: { userId: req.user!.id, entity: 'DdsTransaction', entityId: row.id, action: 'CONFIRM', oldValues: { reviewReason: row.reviewReason } } })
      .catch(() => undefined);
    emitRealtime('dds:updated', { id: row.id });
    return res.json(serializeTx(updated));
  } catch (error: any) {
    return sendError(res, error, 'Tasdiqlashda xatolik');
  }
});

// POST /api/dds/transfer — ichki o'tkazma { fromAccount, toAccount, amount, dateTime?, description? } → ikki bog'liq yozuv
router.post('/transfer', authenticateToken, requireRoles(WRITE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const amount = parseAmountInput(body.amount);
    if (!(amount > 0)) throw new LedgerError("Summa 0 dan katta bo'lishi kerak");
    if (amount > MAX_DDS_AMOUNT) throw new LedgerError('Summa juda katta — nollar sonini tekshiring');
    await assertDayOpen(resolveDateTime(body.dateTime) || new Date(), req.user!.role);
    const rows = await createTransfer({
      fromAccount: String(body.fromAccount || ''),
      toAccount: String(body.toAccount || ''),
      amount: Math.round(amount * 100) / 100,
      dateTime: resolveDateTime(body.dateTime),
      description: typeof body.description === 'string' && body.description.trim() ? body.description.trim() : null,
      createdById: req.user!.id,
      sourcePerson: req.user!.fullName,
      actor: { role: req.user!.role, reason: periodReasonOf(body) },
    });
    return res.status(201).json({ ...serializeTx(rows.in), pair: serializeTx(rows.out), balances: await getAccountBalances(), trust: null });
  } catch (error: any) {
    return sendError(res, error, "O'tkazmani saqlashda xatolik");
  }
});

// POST /api/dds/:id/storno — yozuvni bekor qilish (o'chirmasdan, teskari yozuv bilan) { reason }
router.post('/:id/storno', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const reason = String(req.body?.reason || '').trim();
    await assertDayOpen(new Date(), req.user!.role);
    const { orig, reversed } = await stornoDds(req.params.id, {
      reason,
      createdById: req.user!.id,
      actor: { role: req.user!.role, reason },
    });
    await refreshAgentLinks(orig.agencyId);
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          entity: 'DdsTransaction',
          entityId: orig.id,
          action: 'STORNO',
          oldValues: { txNumber: orig.txNumber, amount: Number(orig.amount), categoryName: orig.categoryName },
          newValues: { reason, stornoTxNumber: reversed.txNumber },
        },
      })
      .catch(() => undefined);
    return res.status(201).json({ success: true, storno: serializeTx(reversed), balances: await getAccountBalances() });
  } catch (error: any) {
    return sendError(res, error, 'Storno qilishda xatolik');
  }
});

// DELETE /api/dds/:id — yozuvni o'chiradi, hisob qoldig'i va Trust to'lovi orqaga qaytadi
router.delete('/:id', authenticateToken, requireRoles(DELETE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    // Ichki o'tkazma: bitta yozuvi alohida o'chirilmaydi — ikkalasi birga
    const target = await prisma.ddsTransaction.findUnique({ where: { id: req.params.id }, select: { type: true, transferPairId: true, dateTime: true } });
    if (target) await assertDayOpen(target.dateTime, req.user!.role);
    if (target?.transferPairId) {
      const reasonT = periodReasonOf({ ...(req.query as Record<string, unknown>), ...((req.body as Record<string, unknown>) || {}) });
      const rows = await deleteTransferPair(target.transferPairId, { role: req.user!.role, reason: reasonT });
      await prisma.auditLog
        .create({
          data: {
            userId: req.user!.id,
            entity: 'DdsTransaction',
            entityId: req.params.id,
            action: 'DELETE',
            oldValues: { transfer: rows.map((r) => ({ txNumber: r.txNumber, type: r.type, account: r.account, amount: Number(r.amount) })) },
          },
        })
        .catch(() => undefined);
      return res.json({ success: true, message: "O'tkazma o'chirildi (ikkala yozuv)", deletedIds: rows.map((r) => r.id), balances: await getAccountBalances() });
    }
    // Kirim TZ: o'tkazilgan KIRIM o'chirilmaydi — faqat storno (tarixda qoladi)
    if (incomeRulesOn()) {
      const row = target;
      if (row?.type === TransactionType.INCOME) {
        return res.status(400).json({ error: "Kirim o'chirilmaydi — \"Storno\" qiling (sabab bilan, yozuv tarixda qoladi)", code: 'STORNO_ONLY' });
      }
    }
    const reason = periodReasonOf({ ...(req.query as Record<string, unknown>), ...((req.body as Record<string, unknown>) || {}) });
    const removed = await deleteDds(req.params.id, { role: req.user!.role, reason });
    await refreshAgentLinks(removed.agencyId);
    await prisma.auditLog
      .create({
        data: {
          userId: req.user!.id,
          entity: 'DdsTransaction',
          entityId: removed.id,
          action: 'DELETE',
          oldValues: {
            txNumber: removed.txNumber, dateTime: removed.dateTime, type: removed.type, account: removed.account,
            categoryName: removed.categoryName, amount: Number(removed.amount), description: removed.description,
          },
          ...(reason ? { newValues: { reason } } : {}),
        },
      })
      .catch(() => undefined);
    const balances = await getAccountBalances();
    return res.json({
      success: true,
      message: "Tranzaksiya o'chirildi",
      deleted: { id: removed.id, txNumber: removed.txNumber, amount: Number(removed.amount), source: removed.source },
      balances,
    });
  } catch (error: any) {
    return sendError(res, error, "Tranzaksiyani o'chirishda xatolik");
  }
});

// ─────────────── Qo'shimcha mezonlar (egasi, 15.12.2026) ───────────────
// GET /api/dds/criteria — ro'yxat (forma va spravochnik uchun); ?all=1 — nofaollari bilan
router.get('/criteria', authenticateToken, denyScopedRoles, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await loadCriteria();
    return res.json(req.query.all === '1' ? rows : rows.filter((r) => r.isActive));
  } catch (error: any) {
    return sendError(res, error, 'Mezonlarni yuklashda xatolik');
  }
});

// POST /api/dds/criteria — yangi mezon (ADMIN/CFO)
router.post('/criteria', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const c = cleanDdsCriterion((req.body || {}) as Record<string, unknown>);
    if ('error' in c) return res.status(400).json({ error: c.error });
    const dup = await prisma.ddsCriterion.findUnique({ where: { name: c.value.name } });
    if (dup) return res.status(409).json({ error: `"${c.value.name}" mezoni allaqachon bor` });
    const max = await prisma.ddsCriterion.aggregate({ _max: { sortOrder: true } });
    const row = await prisma.ddsCriterion.create({ data: { ...c.value, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
    await prisma.auditLog.create({ data: { userId: req.user!.id, entity: 'DdsCriterion', entityId: row.id, action: 'CREATE', newValues: c.value } }).catch(() => undefined);
    return res.status(201).json(row);
  } catch (error: any) {
    return sendError(res, error, 'Mezonni saqlashda xatolik');
  }
});

// PUT /api/dds/criteria/:id — tahrir / faolligi (ADMIN/CFO). O'chirilmaydi — nofaol qilinadi (eski yozuvlardagi qiymat qoladi)
router.put('/criteria/:id', authenticateToken, requireRoles(STORNO_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const old = await prisma.ddsCriterion.findUnique({ where: { id: req.params.id } });
    if (!old) return res.status(404).json({ error: 'Mezon topilmadi' });
    const body = (req.body || {}) as Record<string, unknown>;
    const c = cleanDdsCriterion({ ...old, ...body });
    if ('error' in c) return res.status(400).json({ error: c.error });
    if (c.value.name !== old.name && (await prisma.ddsCriterion.findUnique({ where: { name: c.value.name } }))) {
      return res.status(409).json({ error: `"${c.value.name}" mezoni allaqachon bor` });
    }
    const row = await prisma.ddsCriterion.update({
      where: { id: old.id },
      data: { ...c.value, ...(typeof body.isActive === 'boolean' ? { isActive: body.isActive } : {}) },
    });
    await prisma.auditLog
      .create({ data: { userId: req.user!.id, entity: 'DdsCriterion', entityId: row.id, action: 'UPDATE', oldValues: old as any, newValues: row as any } })
      .catch(() => undefined);
    return res.json(row);
  } catch (error: any) {
    return sendError(res, error, 'Mezonni saqlashda xatolik');
  }
});

// ─────────────── Yozuvni tahrirlash (egasi, 15.12.2026) ───────────────
const EDIT_ROLES: Role[] = [Role.ADMIN, Role.CFO];

// GET /api/dds/:id/edit-info — qaysi maydonlar o'zgaradi (forma uchun)
router.get('/:id/edit-info', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const info = await ddsEditScopeOf(prisma, req.params.id);
    return res.json({ scope: info.scope, reason: info.reason || null, fields: ddsEditableFields(info.scope), tx: serializeTx(info.row as any) });
  } catch (error: any) {
    return sendError(res, error, "Yozuvni o'qishda xatolik");
  }
});

// PUT /api/dds/:id — tahrirlash (ADMIN/CFO, sabab majburiy; eski/yangi qiymatlar jurnalga yoziladi)
router.put('/:id', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const editReason = typeof body.editReason === 'string' ? body.editReason.trim() : '';
    if (editReason.length < 5) return res.status(400).json({ error: "Tahrir sababini yozing (kamida 5 belgi)", code: 'EDIT_REASON' });
    const current = await prisma.ddsTransaction.findUnique({ where: { id: req.params.id }, select: { type: true, dateTime: true } });
    if (!current) return res.status(404).json({ error: 'Tranzaksiya topilmadi' });
    const input: Parameters<typeof updateDds>[1] = {};
    if (body.dateTime !== undefined && body.dateTime !== '') {
      const d = resolveDateTime(body.dateTime);
      if (d) {
        // Faqat sana kelsa va kun o'zgarmagan bo'lsa — vaqt saqlanadi
        input.dateTime = ymdOfDate(d) === ymdOfDate(current.dateTime) ? current.dateTime : d;
      }
    }
    if (body.account !== undefined) input.account = String(body.account);
    if (body.amount !== undefined && body.amount !== '') {
      const n = parseAmountInput(body.amount);
      if (Number.isNaN(n)) throw new LedgerError("Summa noto'g'ri kiritilgan");
      if (n > MAX_DDS_AMOUNT) throw new LedgerError('Summa juda katta — nollar sonini tekshiring');
      input.amount = n;
    }
    if (body.categoryName !== undefined) input.categoryName = String(body.categoryName);
    if (body.expenseType !== undefined && body.expenseType !== '') input.expenseType = String(body.expenseType);
    if (body.sourcePerson !== undefined) input.sourcePerson = String(body.sourcePerson);
    if (body.description !== undefined) input.description = body.description === null ? null : String(body.description);
    if (body.extra !== undefined) {
      const ex = cleanDdsExtras(await loadCriteria(), body.extra, current.type);
      if ('error' in ex) return res.status(400).json({ error: ex.error, code: 'EXTRA_RULE' });
      input.extra = ex.value;
    }
    // Kunlik kassa: eski va yangi kun yopilgan bo'lsa — faqat admin/moliyachi (EDIT_ROLES shularning o'zi)
    await assertDayOpen(current.dateTime, req.user!.role);
    if (input.dateTime) await assertDayOpen(input.dateTime, req.user!.role);
    const actor = { role: req.user!.role, reason: periodReasonOf(body) || editReason };
    const payPeriod = body.payMonth ? payPeriodOf(body.payMonth, current.dateTime) : null;
    const { before, after, changed } = await updateDds(req.params.id, input, actor, payPeriod ? async (tx) => ((await changePayPeriodInTx(tx, req.params.id, payPeriod)) ? 'payMonth' : null) : undefined);
    if (changed.length) {
      const pick = (r: any) => Object.fromEntries(changed.map((k) => [k, r[k] instanceof Date ? r[k].toISOString() : r[k] != null && typeof r[k] === 'object' && 'toFixed' in r[k] ? Number(r[k]) : r[k]]));
      await prisma.auditLog
        .create({
          data: {
            userId: req.user!.id,
            entity: 'DdsTransaction',
            entityId: before.id,
            action: 'UPDATE',
            oldValues: { txNumber: before.txNumber, ...pick(before) },
            newValues: { ...pick(after), reason: editReason },
          },
        })
        .catch(() => undefined);
    }
    return res.json({ success: true, changed, tx: serializeTx(after as any), balances: await getAccountBalances() });
  } catch (error: any) {
    return sendError(res, error, 'Tahrirlashda xatolik');
  }
});

export default router;
