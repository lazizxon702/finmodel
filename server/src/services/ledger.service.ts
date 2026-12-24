import { withProfitExtras } from './profitRules.service';
import { randomUUID } from 'crypto';
import { revertLinksInTx } from './incomeLink.service';
import {
  AccountType,
  DdsSource,
  ExpenseCategoryType,
  Prisma,
  StoreEntryType,
  TransactionType,
  TrustEntryType,
} from '@prisma/client';
import { prisma } from '../lib/prisma';
import { emitRealtime } from '../lib/realtime';
import {
  CHECK_EXPENSE_CATEGORY,
  ROUNDING_CATEGORY,
  QODIR_PAYMENT_CATEGORY,
  STORE_INCOME_CATEGORY,
  STORE_LEDGER_START_YMD,
  QODIR_LEDGER_START_YMD,
  TRUST_INCOME_CATEGORY,
  balanceDelta,
  calcCheckExpense,
  checkExpenseDate,
  CalculationService,
  calcStoreDebtParts,
  calcTrustDebt,
  calcTrustReceivable,
  isQodirPaymentCategory,
  isQodirStore,
  isStoreIncomeCategory,
  isTrustDeal,
  isTrustIncomeCategory,
  storeSettlementKind,
  summarizeLedger,
  summarizeTrustLedger,
} from './calculation.service';
import { notifyDealDecision } from './notification.service';
import { CASH_START_YMD, cashOpeningKey, ddsEditScope, ddsEditableFields, type DdsExtraValue } from './calculation.service';

/**
 * Pul harakati yadrosi. DDS yozuvi, hisob qoldig'i va Trust daftari HAR DOIM shu yerdan,
 * bitta DB tranzaksiyasida o'zgaradi — routelar to'g'ridan-to'g'ri prisma.ddsTransaction.create chaqirmasin.
 */

type Tx = Prisma.TransactionClient;

/** Bildirishnomani kutadi, lekin ko'pi bilan ms millisekund; xato yoki kechikish asosiy amalni buzmaydi */
async function settleWithin(p: Promise<unknown>, ms = 5000): Promise<void> {
  await Promise.race([p.catch(() => undefined), new Promise((r) => setTimeout(r, ms))]);
}

import { LedgerError } from './ledgerError';
import { assertPeriodWritable, type PeriodActor } from './period.service';
export { LedgerError };

const ACCOUNTS = Object.values(AccountType) as string[];

/**
 * Aylanma hisobotlari uchun filtr (egasi, 21.12.2026: "kirim o'chirilsa jamidan kamaymayapti"): storno qilingan yozuv
 * va uning teskari (storno) yozuvi jami kirim/chiqim, P&L, kategoriya va oy yig'indilariga KIRMAYDI — xuddi o'chirilgandek.
 * Kassa qoldig'iga ta'siri yo'q: juftlik bir hisobda, bir summada bir-birini yopadi.
 */
export const LIVE_DDS = { stornedAt: null, stornoOfId: null } as const;
const TYPES = Object.values(TransactionType) as string[];
const EXPENSE_TYPES = Object.values(ExpenseCategoryType) as string[];

// Kategoriya aniqlagichlari calculation.service'da; eski importlar buzilmasligi uchun shu yerdan ham eksport qilinadi
export { isTrustIncomeCategory, isQodirPaymentCategory, isStoreIncomeCategory };

const DDS_STORE_SOURCES: DdsSource[] = [DdsSource.QODIR_PAYMENT, DdsSource.STORE_PAYMENT];

/** Spravochnikdagi "Qodir aka" do'koni (yozilish variantlari bilan); yo'q bo'lsa null */
export async function findQodirStore(db: Tx | typeof prisma = prisma) {
  const exact = await db.store.findUnique({ where: { name: 'Qodir aka' } });
  if (exact) return exact;
  const candidates = await db.store.findMany({
    where: { OR: [{ name: { contains: 'odir', mode: 'insensitive' } }, { name: { contains: 'одир', mode: 'insensitive' } }] },
    orderBy: { name: 'asc' },
  });
  return candidates.find((c) => isQodirStore(c.name)) || null;
}

/** Navbatdagi noyob TX raqami. Advisory lock — parallel so'rovlarda bir xil raqam chiqmaydi. */
async function nextTxNumber(tx: Tx): Promise<string> {
  await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(778899)`);
  const rows = await tx.$queryRawUnsafe<{ max: number | null }[]>(
    `SELECT MAX(CAST(SUBSTRING("txNumber" FROM 4) AS BIGINT))::float8 AS max
       FROM "DdsTransaction"
      WHERE "txNumber" ~ '^TX-[0-9]{1,8}$'`
  );
  const max = Math.max(1000, Number(rows[0]?.max) || 0);
  return `TX-${max + 1}`;
}

async function applyBalance(tx: Tx, account: AccountType, delta: number) {
  await tx.accountBalance.upsert({
    where: { account },
    create: { account, balance: delta },
    update: { balance: { increment: delta } },
  });
}

export interface CreateDdsInput {
  dateTime?: Date | string | null;
  type: TransactionType | string;
  account: AccountType | string;
  expenseType?: ExpenseCategoryType | string | null;
  categoryName: string;
  sourcePerson?: string | null;
  amount: number | string;
  description?: string | null;
  createdById?: string | null;
  dealId?: string | null;
  source?: DdsSource;
  /** "Do'kondan tushum" kirimi uchun majburiy: qaysi do'konning qarzi kamayadi */
  storeId?: string | null;
  /**
   * Davr tekshiruvi (01.12.2026): sana "Tekshiruvda" turgan oyga tushsa — yozuvchining roli va sababi kerak
   * (faqat moliyachi/admin). Berilmasa bunday oyga yozilmaydi; ochiq oyga — har doim yoziladi.
   */
  actor?: PeriodActor;
  /** "Tuzatish": qaysi (o'tgan oydagi) operatsiya tuzatilmoqda — DdsTransaction.id */
  correctsId?: string | null;
  /** Kirim TZ (11.12.2026): tur, kichik tur, kontragent, valyuta. `amount` har doim so'mda. */
  incomeType?: string | null;
  incomeSubtype?: string | null;
  counterpartyId?: string | null;
  currency?: string | null;
  amountCurrency?: number | null;
  rate?: number | null;
  /** Storno yozuvi: qaysi yozuvni bekor qiladi + sabab */
  stornoOfId?: string | null;
  stornoReason?: string | null;
  /** Ichki o'tkazma jufti (ikki yozuvda bir xil) */
  transferPairId?: string | null;
  /** Moliyachi tasdig'i kutadi (takror, kutilgan summadan farq, avans, "boshqa kirim") */
  needsReview?: boolean;
  reviewReason?: string | null;
}

/**
 * DDS tranzaksiyasini yozadi va:
 *   1) tegishli kassa/karta/hisob qoldig'ini o'zgartiradi (kirim → +, chiqim → −);
 *   2) agar bu Trust bergan pul bo'lsa ("Trust 1 daromadi" kirimi) — Trust qarzidan ayiradi;
 *   3) "Qodir aka to'lovi" CHIQIMI — Qodir aka daftariga PAYMENT (bizning unga qarzimiz kamayadi), toifasi COGS;
 *   4) "Do'kondan tushum" KIRIMI (storeId bilan) — tanlangan do'kon daftariga PAYMENT (do'kon qarzi kamayadi).
 */
export async function createDdsInTx(tx: Tx, input: CreateDdsInput) {
  const type = String(input.type || '').toUpperCase();
  const account = String(input.account || '').toUpperCase();
  const amount = Number(input.amount);
  const categoryName = (input.categoryName || '').trim();

  if (!TYPES.includes(type)) throw new LedgerError("Tranzaksiya turi noto'g'ri (INCOME yoki EXPENSE bo'lishi kerak)");
  if (!ACCOUNTS.includes(account))
    throw new LedgerError("Hisob turi noto'g'ri (CASH, BANK_CARD yoki SETTLEMENT_ACCOUNT bo'lishi kerak)");
  if (!Number.isFinite(amount) || amount <= 0) throw new LedgerError("Summa 0 dan katta son bo'lishi kerak");
  if (!categoryName) throw new LedgerError('Kategoriya kiritilmagan');

  let expenseType = String(input.expenseType || '').toUpperCase();
  if (!EXPENSE_TYPES.includes(expenseType)) {
    expenseType = type === 'INCOME' ? ExpenseCategoryType.INCOME_TRANSFER : ExpenseCategoryType.OPEX;
  }

  const dateTime = input.dateTime ? new Date(input.dateTime) : new Date();
  if (isNaN(dateTime.getTime())) throw new LedgerError("Sana noto'g'ri formatda");

  const trustPayment = type === 'INCOME' && (input.source === DdsSource.TRUST_PAYMENT || isTrustIncomeCategory(categoryName));
  const qodirPayment = !trustPayment && (input.source === DdsSource.QODIR_PAYMENT || isQodirPaymentCategory(categoryName));
  const storePayment =
    !trustPayment && !qodirPayment && (input.source === DdsSource.STORE_PAYMENT || isStoreIncomeCategory(categoryName));

  // Do'kon daftariga tushadigan to'lov: qaysi do'kon, qaysi kategoriya va manba bilan yozilishi
  let storeTarget: { id: string; name: string } | null = null;
  let finalCategory = trustPayment ? TRUST_INCOME_CATEGORY : categoryName;
  let sourcePerson = (input.sourcePerson || '').trim() || 'Tizim';
  let source: DdsSource = trustPayment ? DdsSource.TRUST_PAYMENT : input.source || DdsSource.MANUAL;

  if (qodirPayment) {
    // 14.11.2026 dan: Qodir aka BIZGA qarzdor — u bergan pul KIRIM bo'lib yoziladi va qarzini kamaytiradi
    // (qarzidan ortig'i / oldindan bergani — depozit bo'lib turadi)
    if (type !== 'INCOME') {
      throw new LedgerError(`"${QODIR_PAYMENT_CATEGORY}" kategoriyasi faqat KIRIM uchun (Qodir aka bergan pul)`);
    }
    storeTarget = await findQodirStore(tx);
    if (!storeTarget) throw new LedgerError("\"Qodir aka\" do'koni spravochnikda topilmadi — avval do'konni qo'shing");
    finalCategory = QODIR_PAYMENT_CATEGORY;
    source = DdsSource.QODIR_PAYMENT;
    // Qarz qaytishi — daromad emas: P&L tushumiga qo'shilmaydi
    expenseType = ExpenseCategoryType.INCOME_TRANSFER;
    sourcePerson = storeTarget.name;
  } else if (storePayment) {
    if (type !== 'INCOME') {
      throw new LedgerError(`"${STORE_INCOME_CATEGORY}" kategoriyasi faqat KIRIM uchun (do'kon bergan pul)`);
    }
    const storeId = typeof input.storeId === 'string' ? input.storeId.trim() : '';
    if (!storeId) throw new LedgerError(`"${STORE_INCOME_CATEGORY}" uchun do'kon tanlanishi shart`);
    storeTarget = await tx.store.findUnique({ where: { id: storeId }, select: { id: true, name: true } });
    if (!storeTarget) throw new LedgerError("Tanlangan do'kon topilmadi");
    const kind = storeSettlementKind(storeTarget.name);
    if (kind === 'TRUST') {
      throw new LedgerError(
        `Trust bilan hisob-kitob "${TRUST_INCOME_CATEGORY}" kirimi orqali yuritiladi — bu kategoriyada tanlab bo'lmaydi`
      );
    }
    finalCategory = STORE_INCOME_CATEGORY;
    source = DdsSource.STORE_PAYMENT;
    expenseType = ExpenseCategoryType.INCOME_TRANSFER;
    sourcePerson = storeTarget.name;
  }

  // Davr: yopilgan oyga yozilmaydi; "Tekshiruvda" oyga — faqat moliyachi/admin sabab bilan
  const period = await assertPeriodWritable(dateTime, input.actor, tx);

  const txNumber = await nextTxNumber(tx);
  const created = await tx.ddsTransaction.create({
    data: {
      txNumber,
      dateTime,
      isLate: period.isLate,
      lateReason: period.lateReason,
      correctsId: input.correctsId || null,
      type: type as TransactionType,
      account: account as AccountType,
      expenseType: expenseType as ExpenseCategoryType,
      categoryName: finalCategory,
      sourcePerson,
      amount,
      description: input.description || null,
      createdById: input.createdById || null,
      dealId: input.dealId || null,
      source,
      incomeType: input.incomeType || null,
      incomeSubtype: input.incomeSubtype || null,
      counterpartyId: input.counterpartyId || null,
      currency: String(input.currency || 'UZS').toUpperCase(),
      amountCurrency: input.amountCurrency ?? null,
      rate: input.rate ?? null,
      stornoOfId: input.stornoOfId || null,
      stornoReason: input.stornoReason || null,
      transferPairId: input.transferPairId || null,
      needsReview: !!input.needsReview,
      reviewReason: input.reviewReason || null,
    },
  });

  await applyBalance(tx, account as AccountType, balanceDelta(type, amount));

  if (trustPayment) {
    await tx.trustLedgerEntry.create({
      data: {
        type: TrustEntryType.PAYMENT,
        amount,
        dateTime,
        ddsTransactionId: created.id,
        note: input.description || 'Trust bergan pul',
        createdById: input.createdById || null,
      },
    });
  }

  if (storeTarget) {
    await tx.storeLedgerEntry.create({
      data: {
        storeId: storeTarget.id,
        type: StoreEntryType.PAYMENT,
        amount,
        dateTime,
        ddsTransactionId: created.id,
        note: input.description || (qodirPayment ? 'Qodir aka bergan pul' : `${storeTarget.name}: do'kondan tushum`),
        createdById: input.createdById || null,
      },
    });
  }

  return created;
}

/** DDS yozuvi (tranzaksiya bilan o'ralgan) + real vaqt hodisalari */
export async function createDds(input: CreateDdsInput) {
  const created = await prisma.$transaction((tx) => createDdsInTx(tx, input));
  emitRealtime('dds:updated', { id: created.id });
  if (created.source === DdsSource.TRUST_PAYMENT) emitRealtime('trust:updated', {});
  if (DDS_STORE_SOURCES.includes(created.source)) emitRealtime('stores:updated', {});
  return created;
}

/**
 * DDS yozuvini BERILGAN tranzaksiya ichida o'chiradi va hisob qoldig'ini orqaga qaytaradi
 * (sotuvni qaytarish kabi bir nechta amal bitta tranzaksiyada bajarilishi kerak bo'lgan joylar uchun).
 */
export async function deleteDdsInTx(tx: Tx, id: string, actor?: PeriodActor) {
  const existing = await tx.ddsTransaction.findUnique({ where: { id } });
  if (!existing) throw new LedgerError('Tranzaksiya topilmadi', 404);
  // Davr: yopilgan oy yozuvi o'chirilmaydi; "Tekshiruvda" oyniki — faqat moliyachi/admin sabab bilan
  await assertPeriodWritable(existing.dateTime, actor, tx);
  // Trust va do'kon daftarlaridagi bog'liq PAYMENT yozuvi onDelete: Cascade orqali o'chadi
  await tx.ddsTransaction.delete({ where: { id } });
  await applyBalance(tx, existing.account, -balanceDelta(existing.type, Number(existing.amount)));
  return existing;
}

/**
 * DDS yozuvi summasini BERILGAN tranzaksiya ichida kamaytiradi (sana, hisob, turi o'zgarmaydi) va hisob qoldig'ini tuzatadi.
 * Sotuv narxi xato yozilganda sotuv to'lovining kirimi shu bilan to'g'rilanadi. Yangi summa 0 bo'lsa — deleteDdsInTx ishlatiladi.
 */
export async function reduceDdsAmountInTx(tx: Tx, id: string, amount: number, actor?: PeriodActor) {
  const existing = await tx.ddsTransaction.findUnique({ where: { id } });
  if (!existing) throw new LedgerError('Tranzaksiya topilmadi', 404);
  const old = Number(existing.amount);
  if (!(amount > 0) || amount >= old) throw new LedgerError("Yangi summa 0 dan katta va eskisidan kichik bo'lishi kerak");
  await assertPeriodWritable(existing.dateTime, actor, tx);
  const updated = await tx.ddsTransaction.update({ where: { id }, data: { amount } });
  await applyBalance(tx, existing.account, balanceDelta(existing.type, amount) - balanceDelta(existing.type, old));
  return updated;
}

/**
 * STORNO (Kirim TZ, 11.12.2026): o'tkazilgan yozuv O'CHIRILMAYDI — teskari yozuv yaratiladi (kirim → chiqim, o'sha hisob va summa),
 * asl yozuvga `stornedAt` qo'yiladi, tarixda ikkalasi qoladi. Trust / do'kon daftaridagi bog'liq to'lov bekor bo'ladi (qarz qaytadi).
 * Sotuv to'loviga bog'langan yozuv storno qilinmaydi (sotuv bo'limidan qaytariladi).
 */
export async function stornoDds(id: string, opts: { reason: string; createdById?: string | null; actor?: PeriodActor }) {
  const reason = (opts.reason || '').trim();
  if (reason.length < 5) throw new LedgerError('Storno sababi yozilishi shart (kamida 5 belgi)');
  const row = await prisma.$transaction(async (tx) => {
    const orig = await tx.ddsTransaction.findUnique({ where: { id }, include: { salePayment: { select: { id: true } } } });
    if (!orig) throw new LedgerError('Tranzaksiya topilmadi', 404);
    if (orig.stornedAt) throw new LedgerError('Bu yozuv allaqachon storno qilingan', 409);
    if (orig.stornoOfId) throw new LedgerError("Storno yozuvining o'zi storno qilinmaydi", 409);
    if (orig.salePayment) throw new LedgerError("Sotuv to'loviga bog'langan yozuv — Sotuvlar bo'limidan qaytariladi", 409);
    if (orig.dealId) throw new LedgerError("Chekka bog'langan yozuv storno qilinmaydi", 409);
    if (orig.transferPairId) throw new LedgerError("Ichki o'tkazma storno qilinmaydi — ikkala yozuvi birga o'chiriladi", 409);
    await tx.trustLedgerEntry.deleteMany({ where: { ddsTransactionId: id } });
    await tx.storeLedgerEntry.deleteMany({ where: { ddsTransactionId: id } });
    // Qarz kartochkalaridagi ta'sir orqaga qaytadi (chek bog'lanishlari hisobdan o'zi chiqadi)
    await revertLinksInTx(tx, { id: orig.id, incomeType: orig.incomeType });
    const reversed = await createDdsInTx(tx, {
      type: orig.type === 'INCOME' ? 'EXPENSE' : 'INCOME',
      account: orig.account,
      expenseType: ExpenseCategoryType.INCOME_TRANSFER,
      categoryName: STORNO_CATEGORY,
      sourcePerson: orig.sourcePerson,
      amount: Number(orig.amount),
      description: `Storno ${orig.txNumber}: ${reason}`,
      createdById: opts.createdById || null,
      source: DdsSource.MANUAL,
      actor: opts.actor,
      counterpartyId: orig.counterpartyId,
      currency: orig.currency,
      amountCurrency: orig.amountCurrency === null ? null : Number(orig.amountCurrency),
      rate: orig.rate === null ? null : Number(orig.rate),
      stornoOfId: orig.id,
      stornoReason: reason,
    });
    await tx.ddsTransaction.update({ where: { id }, data: { stornedAt: new Date(), needsReview: false } });
    return { orig, reversed };
  });
  emitRealtime('dds:updated', { id });
  emitRealtime('trust:updated', {});
  emitRealtime('stores:updated', {});
  return row;
}

/** Ichki o'tkazma kategoriyasi */
export const TRANSFER_CATEGORY = "Ichki o'tkazma";

/**
 * ICHKI O'TKAZMA (Kirim TZ, 8-tur): bitta amal ikki bog'liq yozuv yaratadi — `fromAccount` dan chiqim, `toAccount` ga kirim
 * (ikkalasi INCOME_TRANSFER, bir xil `transferPairId`). Umumiy qoldiq o'zgarmaydi; DDS yig'indisida kirim/chiqim sanalmaydi.
 */
export async function createTransfer(input: {
  fromAccount: string;
  toAccount: string;
  amount: number;
  dateTime?: Date | string | null;
  description?: string | null;
  createdById?: string | null;
  sourcePerson?: string | null;
  actor?: PeriodActor;
}) {
  const from = String(input.fromAccount || '').toUpperCase();
  const to = String(input.toAccount || '').toUpperCase();
  if (!ACCOUNTS.includes(from) || !ACCOUNTS.includes(to)) throw new LedgerError("Hisob noto'g'ri");
  if (from === to) throw new LedgerError("O'tkazma bir xil hisob ichida bo'lmaydi — ikki xil hisobni tanlang");
  const pairId = randomUUID();
  const base = {
    amount: input.amount,
    dateTime: input.dateTime,
    expenseType: ExpenseCategoryType.INCOME_TRANSFER,
    categoryName: TRANSFER_CATEGORY,
    sourcePerson: input.sourcePerson || null,
    description: input.description || null,
    createdById: input.createdById || null,
    source: DdsSource.MANUAL,
    actor: input.actor,
    transferPairId: pairId,
  };
  const rows = await prisma.$transaction(async (tx) => {
    const out = await createDdsInTx(tx, { ...base, type: 'EXPENSE', account: from });
    const inn = await createDdsInTx(tx, { ...base, type: 'INCOME', account: to, incomeType: 'TRANSFER' });
    return { out, in: inn };
  });
  emitRealtime('dds:updated', { id: rows.in.id });
  return rows;
}

/** O'tkazma juftining ikkala yozuvini birga o'chiradi (bittasini alohida o'chirib bo'lmaydi) */
export async function deleteTransferPair(pairId: string, actor?: PeriodActor) {
  const removed = await prisma.$transaction(async (tx) => {
    const rows = await tx.ddsTransaction.findMany({ where: { transferPairId: pairId } });
    if (!rows.length) throw new LedgerError("O'tkazma topilmadi", 404);
    for (const r of rows) await deleteDdsInTx(tx, r.id, actor);
    return rows;
  });
  emitRealtime('dds:updated', {});
  return removed;
}

/** Storno yozuvining kategoriyasi (P&L'ga kirmaydi — INCOME_TRANSFER) */
export const STORNO_CATEGORY = 'Storno';

/** DDS yozuvini o'chiradi va qoldiqni (hamda Trust to'lovini) orqaga qaytaradi */
export async function deleteDds(id: string, actor?: PeriodActor) {
  const removed = await prisma.$transaction(async (tx) => {
    // Sotuv to'loviga bog'langan yozuv alohida o'chirilmaydi — aks holda sotuvdagi "olingan pul" kassa bilan mos kelmay qoladi
    const salePayment = await tx.salePayment.findUnique({
      where: { ddsTransactionId: id },
      select: { sale: { select: { saleNumber: true } } },
    });
    if (salePayment) {
      throw new LedgerError(
        `Bu yozuv №${salePayment.sale.saleNumber} sotuv to'loviga bog'langan — uni Sotuvlar bo'limida sotuvni qaytarish orqali bekor qiling`,
        409
      );
    }
    return deleteDdsInTx(tx, id, actor);
  });
  emitRealtime('dds:updated', { id });
  if (removed.source === DdsSource.TRUST_PAYMENT) emitRealtime('trust:updated', {});
  if (DDS_STORE_SOURCES.includes(removed.source)) emitRealtime('stores:updated', {});
  return removed;
}

export interface UpdateDdsInput {
  dateTime?: Date;
  account?: string;
  amount?: number;
  categoryName?: string;
  expenseType?: string;
  sourcePerson?: string;
  description?: string | null;
  extra?: DdsExtraValue[];
}

/** Yozuvning tahrir doirasi (FULL / CHECK / NOTE / BLOCKED) — bog'lanishlarni bazadan o'qib */
export async function ddsEditScopeOf(tx: Tx, id: string) {
  const row = await tx.ddsTransaction.findUnique({
    where: { id },
    include: { _count: { select: { links: true } }, trustEntry: { select: { id: true } }, storeEntry: { select: { id: true } }, salePayment: { select: { id: true } } },
  });
  if (!row) throw new LedgerError('Tranzaksiya topilmadi', 404);
  const scope = ddsEditScope({
    source: row.source,
    transferPairId: row.transferPairId,
    stornoOfId: row.stornoOfId,
    stornedAt: row.stornedAt,
    linkCount: row._count.links,
    hasDaftarEntry: !!(row.trustEntry || row.storeEntry),
    hasSalePayment: !!row.salePayment,
    dealId: row.dealId,
  });
  return { row, ...scope };
}

/**
 * DDS yozuvini TAHRIRLASH (egasi, 15.12.2026). Faqat doiraga kiradigan maydonlar o'zgaradi; hisob yoki summa o'zgarsa
 * qoldiq eski hisobdan qaytarilib, yangisiga yoziladi. Eski va yangi sana davri tekshiriladi. Qaytaradi: { before, after, changed }.
 */
/** `alsoInTx` — shu tranzaksiyada bajariladigan qo'shimcha o'zgarish (provayder to'lovi davri); o'zgargan maydon nomini qaytaradi */
export async function updateDds(id: string, input: UpdateDdsInput, actor?: PeriodActor, alsoInTx?: (tx: Prisma.TransactionClient) => Promise<string | null>) {
  const result = await prisma.$transaction(async (tx) => {
    const { row: before, scope, reason } = await ddsEditScopeOf(tx, id);
    if (scope === 'BLOCKED') throw new LedgerError(reason || 'Bu yozuv tahrirlanmaydi', 409);
    const allowed = ddsEditableFields(scope);
    const data: Prisma.DdsTransactionUpdateInput = {};
    const changed: string[] = [];
    const want = (k: keyof UpdateDdsInput) => input[k] !== undefined;
    for (const k of Object.keys(input) as (keyof UpdateDdsInput)[]) {
      if (input[k] === undefined) continue;
      if (!allowed.includes(k)) {
        throw new LedgerError(
          "Bu yozuv cheklar / qarz kartochkasi / sotuvga taqsimlangan — summasi o'zgarmaydi (o'chirib, qayta kiriting)",
          400,
          'EDIT_SCOPE'
        );
      }
    }
    let account = before.account as string;
    let amount = Number(before.amount);
    if (want('account') && input.account !== before.account) {
      const a = String(input.account).toUpperCase();
      if (!ACCOUNTS.includes(a)) throw new LedgerError("Hisob turi noto'g'ri");
      account = a;
      data.account = a as AccountType;
      changed.push('account');
    }
    if (want('amount')) {
      const n = Math.round(Number(input.amount) * 100) / 100;
      if (!Number.isFinite(n) || n <= 0) throw new LedgerError("Summa 0 dan katta son bo'lishi kerak");
      if (n !== amount) {
        amount = n;
        data.amount = n;
        changed.push('amount');
      }
    }
    if (want('dateTime')) {
      const d = input.dateTime!;
      if (isNaN(d.getTime())) throw new LedgerError("Sana noto'g'ri formatda");
      if (d.getTime() !== before.dateTime.getTime()) {
        await assertPeriodWritable(before.dateTime, actor, tx);
        const period = await assertPeriodWritable(d, actor, tx);
        data.dateTime = d;
        data.isLate = period.isLate;
        data.lateReason = period.lateReason;
        changed.push('dateTime');
      }
    }
    if (want('categoryName')) {
      const c = String(input.categoryName).trim();
      if (!c) throw new LedgerError('Kategoriya kiritilmagan');
      if (c !== before.categoryName) { data.categoryName = c; changed.push('categoryName'); }
    }
    if (want('expenseType') && before.type === 'EXPENSE') {
      const e = String(input.expenseType).toUpperCase();
      if (!EXPENSE_TYPES.includes(e)) throw new LedgerError("Xarajat toifasi noto'g'ri");
      if (e !== before.expenseType) { data.expenseType = e as ExpenseCategoryType; changed.push('expenseType'); }
    }
    if (want('sourcePerson')) {
      const p = String(input.sourcePerson).trim();
      if (p && p !== before.sourcePerson) { data.sourcePerson = p; changed.push('sourcePerson'); }
    }
    if (want('description')) {
      const d = input.description ? String(input.description).trim() || null : null;
      if (d !== before.description) { data.description = d; changed.push('description'); }
    }
    if (want('extra')) {
      const next = input.extra && input.extra.length ? input.extra : null;
      if (JSON.stringify(next) !== JSON.stringify(before.extra ?? null)) {
        data.extra = next === null ? Prisma.DbNull : (next as unknown as Prisma.InputJsonValue);
        changed.push('extra');
      }
    }
    const also = alsoInTx ? await alsoInTx(tx) : null;
    if (also) changed.push(also);
    if (!changed.length) return { before, after: before, changed };
    // Sana o'zgarmasa ham — tahrir o'sha oyda yoziladi
    if (!changed.includes('dateTime')) await assertPeriodWritable(before.dateTime, actor, tx);
    if (changed.includes('account') || changed.includes('amount')) {
      await applyBalance(tx, before.account, -balanceDelta(before.type, Number(before.amount)));
      await applyBalance(tx, account as AccountType, balanceDelta(before.type, amount));
    }
    const after = await tx.ddsTransaction.update({ where: { id }, data });
    // Bog'liq daftar yozuvlari ham shu sana/summa bilan yuradi
    const sync: { dateTime?: Date; amount?: number } = {};
    if (changed.includes('dateTime')) sync.dateTime = after.dateTime;
    if (changed.includes('amount') && scope === 'LEDGER') sync.amount = amount;
    if (sync.dateTime || sync.amount !== undefined) {
      await tx.storeLedgerEntry.updateMany({ where: { ddsTransactionId: id }, data: sync });
      await tx.trustLedgerEntry.updateMany({ where: { ddsTransactionId: id }, data: sync });
    }
    if (sync.dateTime) await tx.salePayment.updateMany({ where: { ddsTransactionId: id }, data: { date: sync.dateTime } });
    return { before, after, changed };
  }, { timeout: 30_000 });
  if (result.changed.length) emitRealtime('dds:updated', { id });
  return result;
}

/** Hisob qoldiqlarini barcha DDS yozuvlaridan qayta hisoblaydi (tiklash/tekshiruv uchun) */
export async function rebuildAccountBalances() {
  return prisma.$transaction(async (tx) => {
    const grouped = await tx.ddsTransaction.groupBy({ by: ['account', 'type'], _sum: { amount: true } });
    const totals: Record<string, number> = {};
    for (const a of ACCOUNTS) totals[a] = 0;
    for (const g of grouped) totals[g.account] += balanceDelta(g.type, Number(g._sum.amount) || 0);
    for (const a of ACCOUNTS) {
      await tx.accountBalance.upsert({
        where: { account: a as AccountType },
        create: { account: a as AccountType, balance: totals[a] },
        update: { balance: totals[a] },
      });
    }
    return totals;
  });
}

/** Saqlangan (boshidan beri yig'ilgan) qoldiq — faqat DDS yozuvlari bilan moslikni tekshirish uchun */
export async function getStoredAccountBalances() {
  const rows = await prisma.accountBalance.findMany();
  const out: Record<string, number> = {};
  for (const a of ACCOUNTS) out[a] = 0;
  for (const r of rows) out[r.account] = Number(r.balance);
  return { ...out, total: Object.values(out).reduce((s, v) => s + v, 0) };
}

/** Kassa hisobi boshlanadigan sana. Avtotestda (2001-yil sanalari bilan yozadi) — boshidan, CASH_START=on bo'lmasa */
export function cashStartDate(): Date | null {
  if (process.env.VITEST && process.env.CASH_START !== 'on') return null;
  return new Date(`${CASH_START_YMD}T00:00:00+05:00`);
}

/** Kassa boshlanish sanasidagi boshlang'ich qoldiqlar (AppSetting "cash_opening.<hisob>"; yo'q bo'lsa 0) */
export async function getCashOpening(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const a of ACCOUNTS) out[a] = 0;
  if (!cashStartDate()) return out;
  const rows = await prisma.appSetting.findMany({ where: { key: { in: ACCOUNTS.map(cashOpeningKey) } } });
  for (const r of rows) {
    const a = r.key.slice('cash_opening.'.length);
    out[a] = Number(r.value) || 0;
  }
  return out;
}

/** Boshlang'ich qoldiqni saqlaydi (sabab bilan, jurnalga yoziladi) */
export async function saveCashOpening(values: Record<string, number>, userId: string, reason: string) {
  const before = await getCashOpening();
  for (const a of ACCOUNTS) {
    if (values[a] === undefined) continue;
    const key = cashOpeningKey(a);
    await prisma.appSetting.upsert({
      where: { key },
      create: { key, value: String(values[a]), description: `Kassa boshlang'ich qoldig'i (${CASH_START_YMD}) — ${a}` },
      update: { value: String(values[a]) },
    });
  }
  const after = await getCashOpening();
  await prisma.auditLog.create({
    data: { userId, entity: 'CashOpening', entityId: CASH_START_YMD, action: 'UPDATE', oldValues: before, newValues: { ...after, reason } },
  });
  emitRealtime('dds:updated', { opening: true });
  return after;
}

/**
 * Joriy hisob qoldiqlari (egasi, 01.12.2026 — kassa yangi oydan): boshlang'ich qoldiq + CASH_START_YMD dan keyingi
 * DDS yozuvlari. Eski oy yozuvlari qo'shilmaydi.
 */
export async function getAccountBalances() {
  const start = cashStartDate();
  if (!start) return getStoredAccountBalances();
  const [opening, grouped] = await Promise.all([
    getCashOpening(),
    prisma.ddsTransaction.groupBy({ by: ['account', 'type'], where: { dateTime: { gte: start } }, _sum: { amount: true } }),
  ]);
  const out: Record<string, number> = { ...opening };
  for (const g of grouped) out[g.account] = Math.round(((out[g.account] || 0) + balanceDelta(g.type, Number(g._sum.amount) || 0)) * 100) / 100;
  return { ...out, total: Math.round(Object.values(out).reduce((s, v) => s + v, 0) * 100) / 100 };
}

/**
 * Bitimning Trust qarzini daftar bilan moslashtiradi:
 *   tasdiqlangan Trust bitimi → DEBT yozuvi (TO'LIQ yechilgan limit — Trust bizga shuni beradi), aks holda yozuv o'chiriladi.
 *   Deal.trustDebtAmount esa limit × 16% bo'lib qoladi (Trust daromadi, P&L).
 * Bitim yaratilganda, tahrirlanganda, tasdiqlanganda va rad etilganda chaqiriladi.
 */
export async function syncTrustDebtForDeal(tx: Tx, dealId: string) {
  const deal = await tx.deal.findUnique({
    where: { id: dealId },
    include: { store: { select: { name: true } }, provider: { select: { name: true } } },
  });
  if (!deal) return 0;

  const trust = isTrustDeal(deal.store?.name, deal.provider?.name);
  const debt = trust && deal.approvalStatus === 'APPROVED' ? calcTrustReceivable(Number(deal.withdrawnLimit)) : 0;

  if (debt > 0) {
    await tx.trustLedgerEntry.upsert({
      where: { dealId },
      create: {
        type: TrustEntryType.DEBT,
        amount: debt,
        dateTime: deal.date,
        dealId,
        note: `Bitim #${deal.dealNumber}: yechilgan limit (to'liq)`,
      },
      update: { amount: debt, dateTime: deal.date, note: `Bitim #${deal.dealNumber}: yechilgan limit (to'liq)` },
    });
  } else {
    await tx.trustLedgerEntry.deleteMany({ where: { dealId } });
  }

  const plannedDebt = trust ? calcTrustDebt(Number(deal.withdrawnLimit)) : 0;
  if (Number(deal.trustDebtAmount) !== plannedDebt) {
    await tx.deal.update({ where: { id: dealId }, data: { trustDebtAmount: plannedDebt } });
  }
  return debt;
}

/**
 * Bitimning do'kon bilan hisob-kitob qarzini do'kon daftari bilan moslashtiradi:
 *   tasdiqlangan, daftar boshlangan kundan keyingi, Trust bo'lmagan do'kon bitimi → DEBT yozuvi
 *   (summa = mijozga berilgan summa); aks holda yozuv o'chiriladi. Bitimning do'koni o'zgarsa yozuv yangi do'konga ko'chadi.
 * syncTrustDebtForDeal chaqirilgan hamma joyda chaqiriladi.
 */
/** Faol komissiya qoidalari (sale.service bilan aylanma import bo'lmasligi uchun shu yerda alohida o'qiladi) */
async function loadRulesForLedger(db: Tx | typeof prisma) {
  const rules = await db.commissionRule.findMany({ where: { isActive: true }, include: { store: true, provider: true, agency: true } });
  return withProfitExtras(rules.map((r) => ({
    storeName: r.store?.name || null,
    providerName: r.provider?.name || null,
    agencyName: r.agency?.name || null,
    ratePercent: Number(r.ratePercent),
    profitPercent: r.profitPercent === null ? null : Number(r.profitPercent),
    validFrom: r.validFrom,
    validTo: r.validTo,
    priority: r.priority,
  })), db);
}

interface DealForStoreDebt {
  calculatedAmount: unknown;
  withdrawnLimit: unknown;
  customerLimit: unknown;
  approvalStatus: string;
  date: Date;
  store?: { name: string } | null;
  provider?: { name: string } | null;
  agency?: { name: string } | null;
}

/**
 * Bitimning do'kon qarzi tarkibi. Qodir aka: chek + agent ulushi + bizning 6% foyda (joriy qoidalar bo'yicha
 * calculateDeal bilan hisoblanadi); boshqa do'konlar: faqat chek. `rules` berilmasa bazadan o'qiladi.
 */
export async function storeDebtPartsForDeal(
  db: Tx | typeof prisma,
  deal: DealForStoreDebt,
  rules?: Awaited<ReturnType<typeof loadRulesForLedger>>
) {
  let agentAmount = 0;
  let expectedProfit = 0;
  if (isQodirStore(deal.store?.name)) {
    const calc = CalculationService.calculateDeal(
      {
        customerLimit: Number(deal.customerLimit) || 0,
        withdrawnLimit: Number(deal.withdrawnLimit) || 0,
        calculatedAmount: Number(deal.calculatedAmount) || 0,
        storeName: deal.store?.name || '',
        providerName: deal.provider?.name || '',
        date: deal.date,
        agencyName: deal.agency?.name,
      },
      rules || (await loadRulesForLedger(db))
    );
    agentAmount = calc.agentAmount;
    expectedProfit = calc.expectedProfit;
  }
  return calcStoreDebtParts({
    calculatedAmount: Number(deal.calculatedAmount),
    storeName: deal.store?.name,
    approvalStatus: deal.approvalStatus,
    date: deal.date,
    agentAmount,
    expectedProfit,
  });
}

export async function syncStoreDebtForDeal(tx: Tx, dealId: string) {
  const deal = await tx.deal.findUnique({
    where: { id: dealId },
    include: { store: { select: { name: true } }, provider: { select: { name: true } }, agency: { select: { name: true } } },
  });
  if (!deal) return 0;

  const parts = await storeDebtPartsForDeal(tx, deal);
  const debt = parts.total;

  if (debt > 0) {
    const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');
    const note =
      parts.agent > 0 || parts.profit > 0
        ? `Bitim #${deal.dealNumber}: chek ${fmt(parts.check)} + agent ulushi ${fmt(parts.agent)} + foyda ${fmt(parts.profit)}`
        : `Bitim #${deal.dealNumber}: mijozga berilgan summa`;
    await tx.storeLedgerEntry.upsert({
      where: { dealId },
      create: { storeId: deal.storeId, type: StoreEntryType.DEBT, amount: debt, dateTime: deal.date, dealId, note },
      update: { storeId: deal.storeId, amount: debt, dateTime: deal.date, note },
    });
  } else {
    await tx.storeLedgerEntry.deleteMany({ where: { dealId } });
  }
  return debt;
}

/**
 * Chek xarajati: mijozga berilgan summa DDS CHIQIMI bo'lib yoziladi (Qodir aka cheki — istisno).
 * Bitta bitim uchun faqat bir marta yoziladi; qayta chaqirilsa mavjud yozuv qaytadi.
 */
export async function createCheckExpenseInTx(
  tx: Tx,
  dealId: string,
  opts: {
    account?: AccountType | string;
    amount?: number;
    createdById?: string | null;
    sourcePerson?: string | null;
    /** DDS yozuvining sanasi; berilmasa — hozirgi vaqt (ommaviy ko'chirishda bitim sanasi beriladi) */
    dateTime?: Date;
  } = {}
) {
  const deal = await tx.deal.findUnique({ where: { id: dealId }, include: { store: { select: { name: true } } } });
  if (!deal) throw new LedgerError('Bitim topilmadi', 404);

  const existing = await tx.ddsTransaction.findFirst({ where: { dealId, source: DdsSource.DEAL_CHECK } });
  if (existing) return { transaction: existing, created: false, skippedReason: null as string | null };

  const base = Number(opts.amount) > 0 ? Number(opts.amount) : Number(deal.calculatedAmount);
  const amount = calcCheckExpense({ calculatedAmount: base, storeName: deal.store?.name });
  if (amount <= 0) {
    return {
      transaction: null,
      created: false,
      skippedReason:
        Number(base) > 0 ? 'Qodir aka cheki xarajatga olinmaydi' : "Mijozga berilgan summa 0 — xarajat yozilmadi",
    };
  }

  const transaction = await createDdsInTx(tx, {
    dateTime: opts.dateTime || new Date(),
    type: TransactionType.EXPENSE,
    account: opts.account || AccountType.CASH,
    expenseType: ExpenseCategoryType.COGS,
    categoryName: CHECK_EXPENSE_CATEGORY,
    sourcePerson: opts.sourcePerson || deal.sellerName,
    amount,
    description: `Bitim #${deal.dealNumber}${deal.customerName ? ' — ' + deal.customerName : ''}: chek uchun mijozga to'lov`,
    createdById: opts.createdById || null,
    dealId,
    source: DdsSource.DEAL_CHECK,
  });
  return { transaction, created: true, skippedReason: null as string | null };
}

/**
 * Chek o'chirilganda unga bog'langan chek chiqimi ("Mijozga berilgan summa") va "Yaxlitlash farqi" qatori ham
 * o'chadi, kassa qoldig'i qaytadi (egasi, 12.12.2026: o'chirilgan #8550/#8602 chiqimi moliyada qolib ketgan edi).
 * Pul haqiqatan berilgan bo'lsa route bu funksiyani chaqirmaydi (`keepExpense`) — yozuvlar chekka bog'lanmagan bo'lib qoladi.
 */
export async function removeCheckExpensesInTx(tx: Tx, dealId: string, actor?: PeriodActor) {
  const rows = await tx.ddsTransaction.findMany({
    where: { dealId, source: { in: [DdsSource.DEAL_CHECK, DdsSource.DEAL_ROUNDING] } },
    select: { id: true, type: true, amount: true },
  });
  let net = 0;
  for (const r of rows) {
    await deleteDdsInTx(tx, r.id, actor);
    net += r.type === TransactionType.EXPENSE ? Number(r.amount) : -Number(r.amount);
  }
  return { count: rows.length, net: Math.round(net * 100) / 100 };
}

/**
 * Tasdiqlangan chekda "mijozga berilgan summa" o'zgarsa (egasi, 12.12.2026; #8617 holati): chek chiqimi qatori
 * o'zgarmaydi (o'sha kuni berilgan pul), farq "Yaxlitlash farqi" qatoriga qo'shiladi — jami chiqim yangi summaga mos keladi.
 * Chek chiqimi yozilmagan chekda (Qodir aka, chiqimsiz tasdiq) hech narsa qilinmaydi.
 */
export async function adjustCheckExpenseInTx(
  tx: Tx,
  dealId: string,
  delta: number,
  opts: { createdById?: string | null; sourcePerson?: string | null; actor?: PeriodActor; note?: string } = {}
) {
  const d = Math.round(Number(delta) * 100) / 100;
  if (!d) return null;
  const check = await tx.ddsTransaction.findFirst({ where: { dealId, source: DdsSource.DEAL_CHECK } });
  if (!check) return null;
  const old = await tx.ddsTransaction.findFirst({ where: { dealId, source: DdsSource.DEAL_ROUNDING } });
  const oldSigned = old ? (old.type === TransactionType.EXPENSE ? 1 : -1) * Number(old.amount) : 0;
  const next = Math.round((oldSigned + d) * 100) / 100;
  if (old) await deleteDdsInTx(tx, old.id, opts.actor);
  let row = null;
  if (next !== 0) {
    const deal = await tx.deal.findUnique({ where: { id: dealId }, select: { dealNumber: true } });
    row = await createDdsInTx(tx, {
      dateTime: check.dateTime,
      type: next > 0 ? TransactionType.EXPENSE : TransactionType.INCOME,
      account: check.account,
      expenseType: next > 0 ? ExpenseCategoryType.COGS : ExpenseCategoryType.INCOME_TRANSFER,
      categoryName: ROUNDING_CATEGORY,
      sourcePerson: opts.sourcePerson || null,
      amount: Math.abs(next),
      description: `Bitim #${deal?.dealNumber}: chek summasi tuzatildi${opts.note ? ' — ' + opts.note : ''}`.slice(0, 500),
      createdById: opts.createdById || null,
      dealId,
      source: DdsSource.DEAL_ROUNDING,
      actor: opts.actor,
    });
  }
  return { delta: d, rounding: next, transaction: row };
}

export interface PendingCheckExpenseItem {
  dealId: string;
  dealNumber: number;
  date: Date;
  customerName: string | null;
  storeName: string | null;
  /** DDS chiqimiga yoziladigan summa (Qodir aka / nol summali bitimlarda — bitimdagi "mijozga berilgan summa") */
  amount: number;
}

/** Har bir bitim o'zining qisqa tranzaksiyasida yoziladi (TX raqami advisory lock ostida beriladi) */
const CHECK_TX_OPTIONS = { maxWait: 15_000, timeout: 30_000 };

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/**
 * Chek xarajati hali DDS'ga yozilmagan TASDIQLANGAN bitimlar (bitim sanasi oralig'i bo'yicha).
 *   items        — yoziladiganlar (calcCheckExpense > 0)
 *   qodirSkipped — Qodir aka cheki: xarajatga olinmaydi
 *   zeroSkipped  — mijozga berilgan summa 0
 */
export async function listPendingCheckExpenses(range: { start?: Date; end?: Date } = {}) {
  const where: Prisma.DealWhereInput = {
    approvalStatus: 'APPROVED',
    ddsTransactions: { none: { source: DdsSource.DEAL_CHECK } },
  };
  if (range.start || range.end) {
    where.date = { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) };
  }
  const deals = await prisma.deal.findMany({
    where,
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    select: {
      id: true,
      dealNumber: true,
      date: true,
      customerName: true,
      calculatedAmount: true,
      store: { select: { name: true } },
    },
  });

  const items: PendingCheckExpenseItem[] = [];
  const qodirSkipped: PendingCheckExpenseItem[] = [];
  const zeroSkipped: PendingCheckExpenseItem[] = [];
  for (const d of deals) {
    const storeName = d.store?.name || null;
    const calculatedAmount = Number(d.calculatedAmount) || 0;
    const amount = calcCheckExpense({ calculatedAmount, storeName });
    const row: PendingCheckExpenseItem = {
      dealId: d.id,
      dealNumber: d.dealNumber,
      date: d.date,
      customerName: d.customerName,
      storeName,
      amount: amount > 0 ? amount : calculatedAmount,
    };
    if (amount > 0) items.push(row);
    else if (isQodirStore(storeName)) qodirSkipped.push(row);
    else zeroSkipped.push(row);
  }

  const sum = (rows: PendingCheckExpenseItem[]) => Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  return {
    items,
    qodirSkipped,
    zeroSkipped,
    count: items.length,
    total: sum(items),
    qodirCount: qodirSkipped.length,
    qodirTotal: sum(qodirSkipped),
    zeroCount: zeroSkipped.length,
  };
}

/**
 * Yozilmagan chek xarajatlarini DDS'ga ommaviy ko'chiradi. DDS yozuvi BITIM SANASI bilan yoziladi (bugungi sana emas).
 * Har bir bitim alohida tranzaksiyada; allaqachon yozilgani (yoki parallel so'rov yozib ulgurgani) — "skipped",
 * bitta bitimdagi xato butun to'plamni to'xtatmaydi (failed ro'yxatiga tushadi).
 */
export async function applyPendingCheckExpenses(
  range: { start?: Date; end?: Date } = {},
  opts: { account?: AccountType | string; createdById?: string | null } = {}
) {
  const pending = await listPendingCheckExpenses(range);
  let created = 0;
  let skipped = 0;
  let total = 0;
  const failed: { dealId: string; dealNumber: number; error: string }[] = [];

  for (const item of pending.items) {
    try {
      const result = await prisma.$transaction(
        (tx) =>
          createCheckExpenseInTx(tx, item.dealId, {
            account: opts.account,
            createdById: opts.createdById || null,
            dateTime: item.date,
          }),
        CHECK_TX_OPTIONS
      );
      if (result.created && result.transaction) {
        created += 1;
        total += Number(result.transaction.amount) || 0;
      } else {
        skipped += 1;
      }
    } catch (e: any) {
      // Noyoblik cheklovi (dealId + source): boshqa so'rov shu bitimni yozib ulgurgan — dublikat yo'q
      if (isUniqueViolation(e)) {
        skipped += 1;
        continue;
      }
      failed.push({
        dealId: item.dealId,
        dealNumber: item.dealNumber,
        error: e instanceof LedgerError ? e.message : "Kutilmagan xatolik — yozuv saqlanmadi",
      });
      if (!(e instanceof LedgerError)) console.error(`[chek→DDS] bitim #${item.dealNumber}:`, e);
    }
  }

  if (created > 0) {
    emitRealtime('dds:updated', { bulk: true });
    emitRealtime('deals:updated', { action: 'expense', bulk: true });
  }

  return { created, skipped, total: Math.round(total * 100) / 100, failed };
}

/**
 * ADMIN bitimni tasdiqlaydi: bitim hisob-kitobga qo'shiladi, Trust qarzi yoziladi,
 * chek summasi DDS chiqimi bo'ladi, bitim egasiga bildirishnoma ketadi.
 */
export async function approveDeal(
  dealId: string,
  admin: { id: string; fullName?: string },
  opts: { account?: AccountType | string; actualPaidAmount?: number | null } = {}
) {
  const result = await prisma.$transaction(async (tx) => {
    const deal = await tx.deal.findUnique({ where: { id: dealId } });
    if (!deal) throw new LedgerError('Bitim topilmadi', 404);
    if (deal.approvalStatus === 'APPROVED') throw new LedgerError('Bitim allaqachon tasdiqlangan', 409);

    // Faktik berilgan summa (egasi, 23.11.2026): berilmasa — avval kassir kiritgani, u ham bo'lmasa hisoblangan summa
    const hasActual = opts.actualPaidAmount !== undefined && opts.actualPaidAmount !== null;
    const now = new Date();
    const updated = await tx.deal.update({
      where: { id: dealId },
      data: {
        approvalStatus: 'APPROVED',
        approvedById: admin.id,
        approvedAt: now,
        rejectReason: null,
        ...(hasActual ? { actualPaidAmount: Number(opts.actualPaidAmount), actualPaidAt: now, actualPaidById: admin.id } : {}),
      },
    });
    const trustDebt = await syncTrustDebtForDeal(tx, dealId);
    const storeDebt = await syncStoreDebtForDeal(tx, dealId);
    // Chiqim CHEK SANASI bilan yoziladi (keyingi kuni tasdiqlansa ham) — checkExpenseDate
    const expenseDate = checkExpenseDate(deal.date, now);
    const check = await createCheckExpenseInTx(tx, dealId, {
      account: opts.account,
      createdById: admin.id,
      sourcePerson: admin.fullName,
      dateTime: expenseDate,
    });
    // Chek xarajati — hisoblangan summa; faktik farq alohida "Yaxlitlash farqi" qatori (jami chiqim = faktik berilgan summa)
    let rounding: { amount: number; type: 'EXPENSE' | 'INCOME' } | null = null;
    const actual = updated.actualPaidAmount === null ? null : Number(updated.actualPaidAmount);
    if (check.created && actual !== null) {
      const diff = Math.round((actual - Number(updated.calculatedAmount)) * 100) / 100;
      if (diff !== 0) {
        rounding = { amount: Math.abs(diff), type: diff > 0 ? 'EXPENSE' : 'INCOME' };
        await createDdsInTx(tx, {
          dateTime: expenseDate,
          type: rounding.type,
          account: check.transaction!.account,
          expenseType: diff > 0 ? ExpenseCategoryType.COGS : ExpenseCategoryType.INCOME_TRANSFER,
          categoryName: ROUNDING_CATEGORY,
          sourcePerson: admin.fullName || updated.sellerName,
          amount: rounding.amount,
          description: `Bitim #${updated.dealNumber}: faktik berilgan ${Math.round(actual)} − hisoblangan ${Math.round(Number(updated.calculatedAmount))}`,
          createdById: admin.id,
          dealId,
          source: DdsSource.DEAL_ROUNDING,
        });
      }
    }
    return { deal: updated, trustDebt, storeDebt, check, rounding };
  });

  emitRealtime('deals:updated', { id: dealId, approvalStatus: 'APPROVED' });
  if (result.check.created) emitRealtime('dds:updated', {});
  if (result.trustDebt > 0) emitRealtime('trust:updated', {});
  if (result.storeDebt > 0) emitRealtime('stores:updated', {});

  // Serverless muhitda javobdan keyin jarayon muzlashi mumkin — shuning uchun qisqa muddat kutamiz
  await settleWithin(notifyDealDecision({
    dealId,
    dealNumber: result.deal.dealNumber,
    decision: 'APPROVED',
    recipientUserId: result.deal.createdById,
    customerName: result.deal.customerName,
    amount: Number(result.deal.withdrawnLimit),
    decidedByName: admin.fullName,
  }));

  return result;
}

/** ADMIN bitimni rad etadi: hisob-kitobga kirmaydi, Trust qarzi yozilmaydi */
export async function rejectDeal(dealId: string, admin: { id: string; fullName?: string }, reason?: string) {
  const updated = await prisma.$transaction(async (tx) => {
    const deal = await tx.deal.findUnique({ where: { id: dealId } });
    if (!deal) throw new LedgerError('Bitim topilmadi', 404);
    if (deal.approvalStatus === 'APPROVED')
      throw new LedgerError("Tasdiqlangan bitimni rad etib bo'lmaydi — avval tegishli DDS yozuvini o'chiring", 409);
    const u = await tx.deal.update({
      where: { id: dealId },
      data: {
        approvalStatus: 'REJECTED',
        approvedById: admin.id,
        approvedAt: new Date(),
        rejectReason: (reason || '').trim() || null,
      },
    });
    await syncTrustDebtForDeal(tx, dealId);
    await syncStoreDebtForDeal(tx, dealId);
    return u;
  });

  emitRealtime('deals:updated', { id: dealId, approvalStatus: 'REJECTED' });

  // Serverless muhitda javobdan keyin jarayon muzlashi mumkin — shuning uchun qisqa muddat kutamiz
  await settleWithin(notifyDealDecision({
    dealId,
    dealNumber: updated.dealNumber,
    decision: 'REJECTED',
    reason: updated.rejectReason,
    recipientUserId: updated.createdById,
    customerName: updated.customerName,
    amount: Number(updated.withdrawnLimit),
    decidedByName: admin.fullName,
  }));

  return updated;
}

/** Trust hisob-kitobi: yig'ma (Jami qarz, Trust bergan pul, Qoldiq) + yozuvlar, sana oralig'i bilan */
export async function getTrustLedger(range: { start?: Date; end?: Date } = {}) {
  const where: Prisma.TrustLedgerEntryWhereInput = {};
  if (range.start || range.end) {
    where.dateTime = { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) };
  }
  const [entries, all] = await Promise.all([
    prisma.trustLedgerEntry.findMany({
      where,
      orderBy: { dateTime: 'desc' },
      include: {
        deal: {
          select: {
            id: true,
            dealNumber: true,
            customerName: true,
            withdrawnLimit: true,
            store: { select: { name: true } },
            provider: { select: { name: true } },
          },
        },
        ddsTransaction: { select: { id: true, txNumber: true, account: true, sourcePerson: true } },
      },
    }),
    prisma.trustLedgerEntry.findMany({ select: { type: true, amount: true } }),
  ]);
  return {
    period: summarizeTrustLedger(entries.map((e) => ({ type: e.type, amount: Number(e.amount) }))),
    overall: summarizeTrustLedger(all.map((e) => ({ type: e.type, amount: Number(e.amount) }))),
    entries,
  };
}

// ════════════════════════════════════════════════════════════════════
//  Do'konlar bilan hisob-kitob (do'kon daftari) — hisobotlar
// ════════════════════════════════════════════════════════════════════

type DateRange = { start?: Date; end?: Date };
const dateFilter = (range: DateRange) =>
  range.start || range.end
    ? { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) }
    : undefined;
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Bitta do'kon bo'yicha hisobot: davrdagi tasdiqlangan bitimlar, ularga bog'langan DDS chiqimlari,
 * do'kon daftari (davr + butun davr yig'masi) va yozuvlar. Do'kon topilmasa — null.
 *   payoutTotal  = Σ mijozga berilgan summa;  profit = Σ Deal.profit (saqlangan qiymat, qayta hisoblanmaydi);
 *   dealExpenses = shu bitimlarga bog'langan DDS chiqimlari, COGS'dan TASHQARI (chek to'lovi — do'kon qaytaradigan
 *                  moliyalashtirish, xarajat emas);  netProfit = profit − dealExpenses.
 */
export async function getStoreLedger(storeId: string, range: DateRange = {}) {
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { id: true, name: true, isActive: true } });
  if (!store) return null;

  const dealWhere: Prisma.DealWhereInput = { storeId, approvalStatus: 'APPROVED' };
  const df = dateFilter(range);
  if (df) dealWhere.date = df;

  const [deals, entries, overallRows] = await Promise.all([
    prisma.deal.findMany({
      where: dealWhere,
      orderBy: [{ date: 'desc' }, { dealNumber: 'desc' }],
      select: {
        id: true,
        dealNumber: true,
        date: true,
        customerName: true,
        withdrawnLimit: true,
        customerLimit: true,
        calculatedAmount: true,
        agentAmount: true,
        approvalStatus: true,
        profit: true,
        provider: { select: { name: true } },
        agency: { select: { name: true } },
      },
    }),
    prisma.storeLedgerEntry.findMany({
      where: { storeId, ...(df ? { dateTime: df } : {}) },
      orderBy: [{ dateTime: 'desc' }, { createdAt: 'desc' }],
      include: {
        deal: { select: { id: true, dealNumber: true, customerName: true } },
        ddsTransaction: { select: { id: true, txNumber: true, account: true, categoryName: true } },
      },
    }),
    prisma.storeLedgerEntry.groupBy({ by: ['type'], where: { storeId }, _sum: { amount: true } }),
  ]);

  const dealById = new Map(deals.map((d) => [d.id, d]));
  const expenses = deals.length
    ? await prisma.ddsTransaction.findMany({
        where: { type: TransactionType.EXPENSE, amount: { gt: 0 }, dealId: { in: deals.map((d) => d.id) } },
        orderBy: [{ dateTime: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          txNumber: true,
          dateTime: true,
          categoryName: true,
          expenseType: true,
          account: true,
          amount: true,
          dealId: true,
          source: true,
        },
      })
    : [];

  const checkByDeal = new Map<string, (typeof expenses)[number]>();
  let dealExpenses = 0;
  for (const e of expenses) {
    if (e.source === DdsSource.DEAL_CHECK && e.dealId) checkByDeal.set(e.dealId, e);
    if (e.expenseType !== ExpenseCategoryType.COGS) dealExpenses += Number(e.amount) || 0;
  }

  const sum = (pick: (d: (typeof deals)[number]) => unknown) => r2(deals.reduce((s, d) => s + (Number(pick(d)) || 0), 0));
  const profit = sum((d) => d.profit);
  dealExpenses = r2(dealExpenses);

  return {
    store,
    settlement: storeSettlementKind(store.name),
    // Qodir aka bilan hisob-kitob o'z sanasidan (01.11.2026) boshlanadi
    ledgerStart: isQodirStore(store.name) ? QODIR_LEDGER_START_YMD : STORE_LEDGER_START_YMD,
    summary: {
      dealsCount: deals.length,
      withdrawnTotal: sum((d) => d.withdrawnLimit),
      payoutTotal: sum((d) => d.calculatedAmount),
      profit,
      dealExpenses,
      netProfit: r2(profit - dealExpenses),
    },
    ledger: {
      period: summarizeLedger(entries.map((e) => ({ type: e.type, amount: Number(e.amount) }))),
      overall: summarizeLedger(overallRows.map((g) => ({ type: g.type, amount: Number(g._sum.amount) || 0 }))),
    },
    // debtParts — shu bitim bo'yicha do'kon qarzi tarkibi (Qodir aka: chek + agent ulushi + 6% foyda; boshqalar: faqat chek)
    deals: await (async () => {
      const rules = isQodirStore(store.name) ? await loadRulesForLedger(prisma) : [];
      return Promise.all(
        deals.map(async (d) => ({
          ...d,
          checkExpense: checkByDeal.get(d.id) || null,
          debtParts: await storeDebtPartsForDeal(prisma, { ...d, store: { name: store.name } }, rules),
        }))
      );
    })(),
    expenses: expenses.map((e) => ({ ...e, dealNumber: e.dealId ? dealById.get(e.dealId)?.dealNumber ?? null : null })),
    entries,
  };
}

/**
 * Barcha do'konlar bo'yicha yig'ma hisobot. Ro'yxatga davrda kamida bitta tasdiqlangan bitimi bor
 * YOKI butun davr qoldig'i nolga teng bo'lmagan do'konlar kiradi; bitimlar soni bo'yicha kamayish tartibida.
 * totals.storesOweUs / weOwe — joriy (butun davr) qoldiqlar: do'konlar bizga / biz Qodir akaga.
 */
export async function getStoresReport(range: DateRange = {}) {
  const df = dateFilter(range);
  const dealWhere: Prisma.DealWhereInput = { approvalStatus: 'APPROVED', ...(df ? { date: df } : {}) };

  const [stores, dealGroups, expenseRows, periodRows, overallRows] = await Promise.all([
    prisma.store.findMany({ select: { id: true, name: true, isActive: true } }),
    prisma.deal.groupBy({
      by: ['storeId'],
      where: dealWhere,
      _count: { _all: true },
      _sum: { withdrawnLimit: true, calculatedAmount: true, profit: true },
    }),
    prisma.ddsTransaction.findMany({
      where: {
        type: TransactionType.EXPENSE,
        amount: { gt: 0 },
        expenseType: { not: ExpenseCategoryType.COGS },
        deal: dealWhere,
      },
      select: { amount: true, deal: { select: { storeId: true } } },
    }),
    prisma.storeLedgerEntry.groupBy({
      by: ['storeId', 'type'],
      where: df ? { dateTime: df } : {},
      _sum: { amount: true },
    }),
    prisma.storeLedgerEntry.groupBy({ by: ['storeId', 'type'], _sum: { amount: true } }),
  ]);

  const dealsByStore = new Map(dealGroups.map((g) => [g.storeId, g]));
  const expenseByStore = new Map<string, number>();
  for (const e of expenseRows) {
    const sid = e.deal?.storeId;
    if (sid) expenseByStore.set(sid, (expenseByStore.get(sid) || 0) + (Number(e.amount) || 0));
  }
  const ledgerOf = (rows: typeof overallRows, storeId: string) =>
    summarizeLedger(rows.filter((r) => r.storeId === storeId).map((r) => ({ type: r.type, amount: Number(r._sum.amount) || 0 })));

  const rows = stores
    .map((s) => {
      const g = dealsByStore.get(s.id);
      const profit = r2(Number(g?._sum.profit) || 0);
      const dealExpenses = r2(expenseByStore.get(s.id) || 0);
      return {
        storeId: s.id,
        name: s.name,
        isActive: s.isActive,
        settlement: storeSettlementKind(s.name),
        dealsCount: g?._count._all || 0,
        withdrawnTotal: r2(Number(g?._sum.withdrawnLimit) || 0),
        payoutTotal: r2(Number(g?._sum.calculatedAmount) || 0),
        profit,
        dealExpenses,
        netProfit: r2(profit - dealExpenses),
        period: ledgerOf(periodRows, s.id),
        overall: ledgerOf(overallRows, s.id),
      };
    })
    .filter((r) => r.dealsCount > 0 || Math.abs(r.overall.balance) >= 0.01)
    .sort((a, b) => b.dealsCount - a.dealsCount || a.name.localeCompare(b.name));

  const total = (pick: (r: (typeof rows)[number]) => number) => r2(rows.reduce((s, r) => s + pick(r), 0));
  return {
    ledgerStart: STORE_LEDGER_START_YMD,
    totals: {
      dealsCount: rows.reduce((s, r) => s + r.dealsCount, 0),
      payoutTotal: total((r) => r.payoutTotal),
      profit: total((r) => r.profit),
      dealExpenses: total((r) => r.dealExpenses),
      netProfit: total((r) => r.netProfit),
      // Qarz va depozit bir-birini yopib yubormasin: alohida yig'iladi
      storesOweUs: total((r) => (r.settlement === 'STORE_OWES' ? r.overall.debtLeft : 0)),
      storeDeposits: total((r) => (r.settlement === 'STORE_OWES' ? r.overall.deposit : 0)),
      weOwe: 0,
    },
    stores: rows,
  };
}

/**
 * Chek bo'linganda (dealSplit) chek chiqimini ham bo'lish (egasi, 17.12.2026; #8616 → #8710: 4 870 450 chiqim
 * butunlay #8616 da qolgan, #8710 da chiqim yo'q edi). Asl chek chiqimidan `share` ulushi yangi chekka yangi DDS qatori
 * bo'lib o'tadi (o'sha sana, o'sha hisob); kassa qoldig'i o'zgarmaydi. Faktik berilgan summa ham shu ulushda bo'linadi.
 */
export async function splitCheckExpenseInTx(
  tx: Tx,
  sourceDealId: string,
  newDealId: string,
  share: number,
  opts: { createdById?: string | null } = {}
) {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const s = Math.min(1, Math.max(0, Number(share) || 0));
  const out: { movedExpense: number; txNumber: string | null } = { movedExpense: 0, txNumber: null };
  const [src, dst] = await Promise.all([
    tx.deal.findUnique({ where: { id: sourceDealId }, select: { actualPaidAmount: true } }),
    tx.deal.findUnique({ where: { id: newDealId }, select: { dealNumber: true, customerName: true, actualPaidAmount: true } }),
  ]);
  if (!src || !dst) return out;
  const paid = src.actualPaidAmount === null ? null : Number(src.actualPaidAmount);
  if (paid !== null && s > 0) {
    const moved = r2(paid * s);
    await tx.deal.update({ where: { id: sourceDealId }, data: { actualPaidAmount: r2(paid - moved) } });
    await tx.deal.update({ where: { id: newDealId }, data: { actualPaidAmount: moved } });
  }
  const check = await tx.ddsTransaction.findFirst({ where: { dealId: sourceDealId, source: DdsSource.DEAL_CHECK } });
  const already = await tx.ddsTransaction.findFirst({ where: { dealId: newDealId, source: DdsSource.DEAL_CHECK } });
  if (!check || already || s <= 0) return out;
  const moved = r2(Number(check.amount) * s);
  if (moved <= 0 || moved >= Number(check.amount)) return out;
  await tx.ddsTransaction.update({ where: { id: check.id }, data: { amount: r2(Number(check.amount) - moved) } });
  await applyBalance(tx, check.account, check.type === TransactionType.EXPENSE ? moved : -moved);
  const row = await createDdsInTx(tx, {
    dateTime: check.dateTime,
    type: check.type,
    account: check.account,
    expenseType: check.expenseType,
    categoryName: check.categoryName,
    sourcePerson: check.sourcePerson,
    amount: moved,
    description: `Bitim #${dst.dealNumber}${dst.customerName ? ' — ' + dst.customerName : ''}: chek uchun mijozga to'lov (${check.txNumber} dan bo'lindi)`,
    createdById: opts.createdById || check.createdById || null,
    dealId: newDealId,
    source: DdsSource.DEAL_CHECK,
    actor: { role: 'ADMIN', reason: "Chek bo'linishi" } as any,
  });
  out.movedExpense = moved;
  out.txNumber = row.txNumber;
  return out;
}
