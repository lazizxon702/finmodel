/**
 * Kirim TZ (11.12.2026), 3–4-bosqich: kirimni CHEK / SOTUV / QARZ KARTOCHKASIga bog'lash va avtomatik amallar.
 *
 * Qoidalar (egasining TZ si bo'yicha; "hammasini qilib ber" — savolsiz TZ dagidek olindi):
 *   • Provayder qaytargan pul: kutilgan summa = chekning yechilgan limiti × provayder kartochkasidagi foiz (`Counterparty.returnPct`,
 *     0.87 = 87%); foiz kiritilmagan bo'lsa — chekdagi "mijozga berilgan summa" (do'konlar daftaridagi eski hisob).
 *   • Provayder cheklari: do'kon YOKI provayder nomi kontragent nomiga / `matchNames` ro'yxatiga teng bo'lgan TASDIQLANGAN cheklar.
 *   • Chekka tushgan pul = shu chekka bog'langan (storno qilinmagan) kirimlar yig'indisi. Do'konlar / Trust daftari o'zgarmagan.
 *   • Sotuv to'lovi: xaridor kartochkasi Sotuvlardagi xaridorga bog'langan bo'lsa — qarzi eng eski sotuvdan yopiladi (mavjud yadro);
 *     qarzdan ortig'i yoki sotuvsiz to'lov — AVANS (bog'lanmagan, moliyachi tasdig'i kutadi).
 *   • Qarz kartochkasi: THEY_OWE (bizga qarzdor) — to'lov qoldiqdan oshmaydi; WE_OWE (biz olgan qarz) va CAPITAL (investitsiya) kirimda ochiladi.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { LedgerError } from './ledgerError';

type Db = Prisma.TransactionClient | typeof prisma;
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const norm = (s: unknown) => String(s || '').trim().toLowerCase();

// ─────────────────────────── Sof qoidalar ───────────────────────────

/** Provayder to'lovi kutilgan summadan shuncha ulushdan ko'p farq qilsa — ogohlantirish (TZ 3-tekshiruv: 1%) */
export const RETURN_DIFF_TOLERANCE = 0.01;

/**
 * Cheklarga bog'lash shu sanadan boshlab urilgan cheklar uchun (kassa "yangi oydan" yuritiladi — CASH_START_YMD bilan bir xil;
 * noyabr cheklari alohida ko'chirish bosqichida). Avtotestda cheklanmaydi (testlar eski sanalar bilan yozadi).
 */
export const INCOME_LINK_START_YMD = '2026-12-01';
const linkStartDate = () => (process.env.VITEST ? undefined : new Date(`${INCOME_LINK_START_YMD}T00:00:00+05:00`));

/** Kontragentga tegishli do'kon/provayder nomlari (kichik harfda): o'z nomi + matchNames (vergul bilan) */
export function counterpartyNames(cp: { name: string; matchNames?: string | null }): string[] {
  const list = [cp.name, ...String(cp.matchNames || '').split(',')].map(norm).filter(Boolean);
  return [...new Set(list)];
}

/** Bitta chek uchun provayder qaytarishi kutilgan summa */
export function expectedReturn(deal: { withdrawnLimit: unknown; calculatedAmount: unknown }, returnPct?: number | null): number {
  const pct = Number(returnPct) || 0;
  if (pct > 0) return Math.round((Number(deal.withdrawnLimit) || 0) * pct);
  return r2(Number(deal.calculatedAmount) || 0);
}

/** Summani cheklarga qoldiq ("left") ulushiga mutanosib taqsimlaydi; yig'indi aynan `amount` (oxirgi qatorga qoldiq tiyin) */
export function allocateToDeals(amount: number, rows: { id: string; left: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  const total = rows.reduce((s, r) => s + Math.max(0, r.left), 0);
  let used = 0;
  rows.forEach((r, i) => {
    const share = i === rows.length - 1 ? r2(amount - used) : total > 0 ? r2((amount * Math.max(0, r.left)) / total) : r2(amount / rows.length);
    used = r2(used + share);
    out.set(r.id, share);
  });
  return out;
}

/** Farq ogohlantirishi kerakmi */
export function returnDiffTooBig(amount: number, expected: number): boolean {
  if (!(expected > 0)) return false;
  return Math.abs(amount - expected) > expected * RETURN_DIFF_TOLERANCE;
}

/** Asos fayli majburiymi (TZ 13-maydon): naqd bo'lmagan har qanday kirim yoki 10 mln va undan katta summa */
export function proofRequired(account: string, amountUzs: number): boolean {
  return String(account).toUpperCase() !== 'CASH' || amountUzs >= 10_000_000;
}

export const PROOF_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
export const PROOF_MAX_BYTES = 3 * 1024 * 1024;

/** Asos faylini tekshirib, bazaga yoziladigan ko'rinishga keltiradi (xato bo'lsa — matn) */
export function cleanProof(raw: unknown): { fileName: string; mimeType: string; data: Buffer } | { error: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const mimeType = norm(p.mimeType);
  const b64 = String(p.dataBase64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!b64) return null;
  if (!PROOF_MIME.includes(mimeType)) return { error: 'Asos fayli turi mos emas (rasm yoki PDF)' };
  const data = Buffer.from(b64, 'base64');
  if (!data.length) return { error: "Asos fayli bo'sh" };
  if (data.length > PROOF_MAX_BYTES) return { error: 'Asos fayli 3 MB dan katta' };
  return { fileName: String(p.fileName || 'asos').slice(0, 120), mimeType, data };
}

// ─────────────────────────── Provayder cheklari ───────────────────────────

export interface ProviderDealRow {
  dealId: string;
  dealNumber: number;
  date: Date;
  storeName: string;
  providerName: string;
  customerName: string | null;
  withdrawnLimit: number;
  expected: number;
  paid: number;
  left: number;
  sold: boolean;
}

/** Cheklarga tushgan pul: dealId → so'm (storno qilingan kirimlar hisobga olinmaydi) */
export async function paidByDeals(dealIds: string[], db: Db = prisma): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!dealIds.length) return out;
  const rows = await db.ddsLink.groupBy({
    by: ['dealId'],
    where: { kind: 'DEAL', dealId: { in: dealIds }, ddsTransaction: { stornedAt: null, stornoOfId: null } },
    _sum: { amount: true },
  });
  for (const r of rows) if (r.dealId) out.set(r.dealId, Number(r._sum.amount) || 0);
  return out;
}

/** Kontragent (provayder) cheklari: kutilgan, tushgan, qoldiq. `onlyUnpaid` — qoldig'i borlar. */
export async function providerDeals(
  cp: { name: string; matchNames?: string | null; returnPct?: unknown },
  opts: { onlyUnpaid?: boolean; from?: Date; to?: Date } = {},
  db: Db = prisma
): Promise<ProviderDealRow[]> {
  const names = counterpartyNames(cp);
  if (!names.length) return [];
  const nameFilter = names.flatMap((n) => [
    { store: { name: { equals: n, mode: 'insensitive' as const } } },
    { provider: { name: { equals: n, mode: 'insensitive' as const } } },
  ]);
  const deals = await db.deal.findMany({
    where: {
      approvalStatus: 'APPROVED',
      OR: nameFilter,
      ...(opts.from || opts.to ? { date: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) } } : {}),
    },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    select: {
      id: true, dealNumber: true, date: true, customerName: true, withdrawnLimit: true, calculatedAmount: true, saleId: true,
      store: { select: { name: true } }, provider: { select: { name: true } },
    },
  });
  const paid = await paidByDeals(deals.map((d) => d.id), db);
  const pct = cp.returnPct === null || cp.returnPct === undefined ? null : Number(cp.returnPct);
  const rows = deals.map((d) => {
    const expected = expectedReturn(d, pct);
    const p = paid.get(d.id) || 0;
    return {
      dealId: d.id, dealNumber: d.dealNumber, date: d.date, storeName: d.store?.name || '', providerName: d.provider?.name || '',
      customerName: d.customerName, withdrawnLimit: Number(d.withdrawnLimit) || 0, expected, paid: p, left: r2(expected - p), sold: !!d.saleId,
    };
  });
  return opts.onlyUnpaid ? rows.filter((r) => r.left > 0.5) : rows;
}

// ─────────────────────────── Kirimni bog'lash (tranzaksiya ichida) ───────────────────────────

export interface LinkPlan {
  /** Bog'lanadigan qatorlar */
  links: { kind: 'DEAL' | 'DEBT'; dealId?: string; debtCardId?: string; amount: number }[];
  /** Moliyachi tasdig'i kerak bo'lsa — sababi */
  reviewReason: string | null;
  /** Ma'lumot uchun: kutilgan summa va farq (provayder to'lovi) */
  expected?: number;
  diff?: number;
}

/**
 * Provayder qaytargan pul / tovar o'rniga pul: tanlangan cheklarni tekshiradi va taqsimot rejasini qaytaradi.
 * Bloklar (TZ 7, 8): chek to'liq to'langan; chek xaridorga sotilgan. Farq > 1% — `confirmDiff` bo'lmasa 409 AMOUNT_DIFF.
 */
export async function planDealLinks(
  db: Db,
  input: {
    typeCode: 'PROVIDER_RETURN' | 'CASH_FOR_GOODS';
    cp: { id: string; name: string; matchNames?: string | null; returnPct?: unknown };
    dealIds: string[];
    amount: number;
    confirmDiff: boolean;
  }
): Promise<LinkPlan> {
  const ids = [...new Set(input.dealIds.filter(Boolean))];
  const all = await providerDeals(input.cp, { from: linkStartDate() }, db);
  const unpaid = all.filter((r) => r.left > 0.5);
  if (!ids.length) {
    if (input.typeCode === 'CASH_FOR_GOODS') throw new LedgerError("\"Tovar o'rniga pul\" uchun bitta chek tanlanishi shart");
    // Provayderning to'lanmagan cheklari bor — bog'lash majburiy; yo'q bo'lsa (kartochka sozlanmagan) — moliyachi tasdig'iga
    if (unpaid.length) throw new LedgerError(`Qaysi cheklar uchun to'lov ekanini belgilang (${input.cp.name}: ${unpaid.length} ta to'lanmagan chek)`);
    return { links: [], reviewReason: "Chekka bog'lanmagan provayder to'lovi" };
  }
  if (input.typeCode === 'CASH_FOR_GOODS' && ids.length !== 1) throw new LedgerError("\"Tovar o'rniga pul\" faqat BITTA chekka bog'lanadi");
  const byId = new Map(all.map((r) => [r.dealId, r]));
  const chosen: ProviderDealRow[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (!row) throw new LedgerError(`Tanlangan chek ${input.cp.name} cheklari orasida yo'q`);
    if (row.left <= 0.5) throw new LedgerError(`#${row.dealNumber} cheki boshqa kirim bilan allaqachon to'langan`, 409, 'DEAL_PAID');
    if (row.sold) throw new LedgerError(`#${row.dealNumber} cheki xaridorga sotilgan — provayder to'lovi bilan yopilmaydi`, 409, 'DEAL_SOLD');
    chosen.push(row);
  }
  const expected = r2(chosen.reduce((s, r) => s + r.left, 0));
  const diff = r2(input.amount - expected);
  let reviewReason: string | null = null;
  if (returnDiffTooBig(input.amount, expected)) {
    if (!input.confirmDiff) {
      const e = new LedgerError(
        `Kutilgan summa ${expected.toLocaleString('ru-RU')}, kiritilgan ${input.amount.toLocaleString('ru-RU')} (farq ${diff.toLocaleString('ru-RU')}). Baribir saqlansinmi?`,
        409,
        'AMOUNT_DIFF'
      );
      (e as any).extra = { expected, diff };
      throw e;
    }
    reviewReason = `Kutilgan summadan farq: ${diff.toLocaleString('ru-RU')}`;
  }
  const alloc = allocateToDeals(input.amount, chosen.map((r) => ({ id: r.dealId, left: r.left })));
  return { links: chosen.map((r) => ({ kind: 'DEAL' as const, dealId: r.dealId, amount: alloc.get(r.dealId) || 0 })), reviewReason, expected, diff };
}

/** "Bizga qarz qaytarildi": kartochka shu kontragentniki, ochiq, summa qoldiqdan oshmaydi */
export async function planDebtRepayment(db: Db, input: { cpId: string; debtCardId: string | null; amount: number }): Promise<LinkPlan> {
  if (!input.debtCardId) throw new LedgerError('Qaysi qarz qaytarilayotganini (qarz kartochkasini) tanlang');
  const card = await db.debtCard.findUnique({ where: { id: input.debtCardId } });
  if (!card || card.counterpartyId !== input.cpId || card.kind !== 'THEY_OWE') throw new LedgerError('Qarz kartochkasi shu kontragentniki emas');
  const left = r2(Number(card.amount) - Number(card.paid));
  if (card.closedAt || left <= 0) throw new LedgerError('Bu qarz allaqachon yopilgan', 409);
  if (input.amount > left + 0.5) {
    throw new LedgerError(`Qarz qoldig'i ${left.toLocaleString('ru-RU')} — undan ortiq o'tkazilmaydi (ortig'ini alohida avans qilib yozing)`);
  }
  return { links: [{ kind: 'DEBT', debtCardId: card.id, amount: input.amount }], reviewReason: null };
}

/**
 * Rejani bazaga yozadi: DdsLink qatorlari + qarz kartochkalaridagi o'zgarish.
 * LOAN → yangi WE_OWE kartochka; INVESTMENT → kontragentning ochiq CAPITAL kartochkasi (yo'q bo'lsa yangi).
 */
export async function applyLinksInTx(
  tx: Prisma.TransactionClient,
  dds: { id: string; amount: unknown; createdById?: string | null; description?: string | null },
  input: { typeCode: string; cpId: string | null; plan: LinkPlan | null; dueDate?: Date | null }
) {
  const amount = Number(dds.amount) || 0;
  const links = [...(input.plan?.links || [])];
  if (input.typeCode === 'LOAN' && input.cpId) {
    const card = await tx.debtCard.create({
      data: { counterpartyId: input.cpId, kind: 'WE_OWE', title: 'Biz olgan qarz', amount, dueDate: input.dueDate || null, note: dds.description || null, createdById: dds.createdById || null },
    });
    links.push({ kind: 'DEBT', debtCardId: card.id, amount });
  }
  if (input.typeCode === 'INVESTMENT' && input.cpId) {
    const open = await tx.debtCard.findFirst({ where: { counterpartyId: input.cpId, kind: 'CAPITAL', closedAt: null } });
    const card = open
      ? await tx.debtCard.update({ where: { id: open.id }, data: { amount: { increment: amount } } })
      : await tx.debtCard.create({ data: { counterpartyId: input.cpId, kind: 'CAPITAL', title: 'Kapitalga investitsiya', amount, createdById: dds.createdById || null } });
    links.push({ kind: 'DEBT', debtCardId: card.id, amount });
  }
  for (const l of links) {
    await tx.ddsLink.create({ data: { ddsTransactionId: dds.id, kind: l.kind, dealId: l.dealId || null, debtCardId: l.debtCardId || null, amount: l.amount } });
    if (l.kind === 'DEBT' && l.debtCardId && input.typeCode === 'DEBT_REPAYMENT') {
      const card = await tx.debtCard.update({ where: { id: l.debtCardId }, data: { paid: { increment: l.amount } } });
      if (Number(card.paid) >= Number(card.amount) - 0.5) await tx.debtCard.update({ where: { id: card.id }, data: { closedAt: new Date() } });
    }
  }
  return links.length;
}

/**
 * STORNO: kirimning qarz kartochkalariga ta'sirini orqaga qaytaradi (chek bog'lanishlari hisobdan o'zi chiqadi —
 * `paidByDeals` storno qilingan kirimni sanamaydi). Bog'lanish qatorlari tarix uchun qoladi.
 */
export async function revertLinksInTx(tx: Prisma.TransactionClient, dds: { id: string; incomeType: string | null }) {
  const links = await tx.ddsLink.findMany({ where: { ddsTransactionId: dds.id, kind: 'DEBT', debtCardId: { not: null } } });
  for (const l of links) {
    const amount = Number(l.amount) || 0;
    if (dds.incomeType === 'DEBT_REPAYMENT') {
      await tx.debtCard.update({ where: { id: l.debtCardId! }, data: { paid: { decrement: amount }, closedAt: null } });
    } else if (dds.incomeType === 'LOAN' || dds.incomeType === 'INVESTMENT') {
      const card = await tx.debtCard.update({ where: { id: l.debtCardId! }, data: { amount: { decrement: amount } } });
      if (Number(card.amount) <= 0.5) await tx.debtCard.update({ where: { id: card.id }, data: { closedAt: new Date(), note: 'Storno qilingan' } });
    }
  }
}

// ─────────────────────────── Qarz kartochkalari ───────────────────────────

export function serializeDebtCard(c: {
  id: string; counterpartyId: string; kind: string; title: string | null; amount: unknown; paid: unknown; dueDate: Date | null; note: string | null;
  closedAt: Date | null; createdAt: Date; counterparty?: { name: string } | null;
}) {
  const amount = Number(c.amount) || 0;
  const paid = Number(c.paid) || 0;
  return {
    id: c.id, counterpartyId: c.counterpartyId, counterpartyName: c.counterparty?.name || null, kind: c.kind, title: c.title, amount, paid,
    left: r2(amount - paid), dueDate: c.dueDate, note: c.note, closedAt: c.closedAt, createdAt: c.createdAt,
  };
}

export const DEBT_CARD_KINDS = ['THEY_OWE', 'WE_OWE', 'CAPITAL'];

/** Kontragent — Sotuvlar bo'limidagi xaridor: bog'langan (buyerId) yoki nomi bir xil; qarzi bilan */
export async function buyerOfCounterparty(cp: { name: string; buyerId?: string | null }, db: Db = prisma) {
  const buyer = cp.buyerId
    ? await db.buyer.findUnique({ where: { id: cp.buyerId }, select: { id: true, name: true } })
    : await db.buyer.findFirst({ where: { name: { equals: cp.name.trim(), mode: 'insensitive' } }, select: { id: true, name: true } });
  if (!buyer) return null;
  const agg = await db.sale.aggregate({ where: { buyerId: buyer.id, debtRemainder: { gt: 0 } }, _sum: { debtRemainder: true }, _count: { _all: true } });
  return { id: buyer.id, name: buyer.name, debt: Number(agg._sum.debtRemainder) || 0, salesCount: agg._count._all };
}

/** Kirim formasi uchun: shu kontragent + tur bo'yicha nimaga bog'lash mumkin */
export async function linkOptions(cp: { id: string; name: string; matchNames?: string | null; returnPct?: unknown; buyerId?: string | null }, typeCode: string) {
  const out: { deals: ProviderDealRow[]; debtCards: ReturnType<typeof serializeDebtCard>[]; buyer: Awaited<ReturnType<typeof buyerOfCounterparty>> } = { deals: [], debtCards: [], buyer: null };
  if (typeCode === 'PROVIDER_RETURN' || typeCode === 'CASH_FOR_GOODS') {
    out.deals = (await providerDeals(cp, { onlyUnpaid: true, from: linkStartDate() })).filter((d) => !d.sold);
  } else if (typeCode === 'DEBT_REPAYMENT') {
    const cards = await prisma.debtCard.findMany({ where: { counterpartyId: cp.id, kind: 'THEY_OWE', closedAt: null }, orderBy: { createdAt: 'asc' } });
    out.debtCards = cards.map((c) => serializeDebtCard(c));
  } else if (typeCode === 'SALE') {
    out.buyer = await buyerOfCounterparty(cp);
  }
  return out;
}
