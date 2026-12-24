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
import { REBUS_STORES, allocateOldestFirst, calcShareAmount, inPayPeriod, isQodirStore, isRbStoreName, monthRange, nextMonthKey, normalizePayPeriod, paymentBuckets, payPeriodRange, providerMonthRows, resolveShareScheme, settleAdvances, splitSubtypes, subtypeDealFilter, tashkentMonthKey } from './calculation.service';
import { loadShareSchemes } from './profitRules.service';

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
export const INCOME_LINK_START_YMD = '2026-11-01'; // TZ 13.12.2026: noyabr va dekabr cheklari ham kutilgan kirimga kiradi
export const linkStartDate = () => (process.env.VITEST ? undefined : new Date(`${INCOME_LINK_START_YMD}T00:00:00+05:00`));

/** Kontragentga tegishli do'kon/provayder nomlari (kichik harfda): o'z nomi + matchNames (vergul bilan) */
export function counterpartyNames(cp: { name: string; matchNames?: string | null }): string[] {
  const list = [cp.name, ...String(cp.matchNames || '').split(',')].map(norm).filter(Boolean);
  return [...new Set(list)];
}

/** "... RB" do'konlari nomlari (provayder to'lovida kichik tur sifatida tanlanadi): faollari + Rebus do'konlari (yashirilgani ham) */
export async function rbStoreNames(db: Db = prisma): Promise<string[]> {
  const stores = await db.store.findMany({ where: { isActive: true }, select: { name: true }, orderBy: { name: 'asc' } });
  return [...new Set([...stores.map((s) => s.name), ...REBUS_STORES].filter(isRbStoreName))].sort();
}

/**
 * Kichik turda tanlangan "... RB" do'konlari cheklari ham shu to'lov ro'yxatiga kiradi (egasi, 14.12.2026):
 * kontragentning mos nomlariga shu do'kon nomlari qo'shiladi (spravochnik o'zgarmaydi).
 */
export function withSubtypeStores<T extends { name: string; matchNames?: string | null }>(cp: T, subtype: string | null | undefined, rbStores: string[]): T {
  const rb = new Set(rbStores.map(norm));
  const extra = splitSubtypes(subtype).filter((s) => rb.has(norm(s)));
  return withExtraNames(cp, extra);
}

/** Kontragent mos nomlariga qo'shimcha nomlar (do'kon / boshqa kontragent) — shu to'lov ro'yxati uchun, spravochnik o'zgarmaydi */
export function withExtraNames<T extends { name: string; matchNames?: string | null }>(cp: T, names: string[]): T {
  const extra = names.map((s) => String(s || '').trim()).filter(Boolean);
  if (!extra.length) return cp;
  return { ...cp, matchNames: [cp.matchNames || '', ...extra].filter(Boolean).join(',') };
}

/**
 * Egasi 14.12.2026: provayder to'lovi bir nechta kontragent / kichik tur cheklarini yopadi.
 * Qo'shiladigan nomlar: kichik turdagi "... RB" do'konlari; kichik turdagi provayder-kontragent nomlari (masalan "Iman");
 * qo'shimcha tanlangan kontragentlar (nomi + mos nomlari). Asosiy kontragent (pulni yuborgan) o'zgarmaydi.
 */
export async function linkPoolFor<T extends { id: string; name: string; matchNames?: string | null }>(
  cp: T,
  input: { subtype?: string | null; extraCounterpartyIds?: string[] },
  db: Db = prisma
): Promise<{ cp: T; extraCounterparties: { id: string; name: string }[] }> {
  const parts = splitSubtypes(input.subtype);
  const rb = new Set((await rbStoreNames(db)).map(norm));
  const providers = await db.counterparty.findMany({ where: { group: 'PROVIDER' }, select: { id: true, name: true, matchNames: true } });
  const byName = new Map(providers.map((p) => [norm(p.name), p]));
  const ids = [...new Set((input.extraCounterpartyIds || []).filter((x) => x && x !== cp.id))];
  const extraCps = providers.filter((p) => ids.includes(p.id));
  if (extraCps.length !== ids.length) throw new LedgerError("Qo'shimcha kontragent topilmadi (faqat provayderlar tanlanadi)");
  const names: string[] = [];
  for (const p of parts) {
    if (rb.has(norm(p))) names.push(p);
    const c = byName.get(norm(p));
    if (c && c.id !== cp.id) names.push(...counterpartyNames(c));
  }
  for (const c of extraCps) names.push(...counterpartyNames(c));
  return { cp: withExtraNames(cp, names), extraCounterparties: extraCps.map((c) => ({ id: c.id, name: c.name })) };
}

/** Bitta chek uchun provayder qaytarishi kutilgan summa */
export function expectedReturn(deal: { withdrawnLimit: unknown; calculatedAmount: unknown }, returnPct?: number | null): number {
  const pct = Number(returnPct) || 0;
  if (pct > 0) return Math.round((Number(deal.withdrawnLimit) || 0) * pct);
  return r2(Number(deal.calculatedAmount) || 0);
}

/**
 * "Shu to'lov uchun qaytarish foizi" (egasi, 14.12.2026): 84 yoki 0.84 → 0.84. Bo'sh — null (spravochnik bo'yicha).
 * Noto'g'ri qiymat — xato matni.
 */
export function parseOverridePct(raw: unknown): number | null | { error: string } {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  let v = Number(String(raw).replace(',', '.').replace('%', '').trim());
  if (!Number.isFinite(v)) return { error: "Qaytarish foizi raqam bo'lishi kerak" };
  if (v > 1) v = v / 100;
  if (!(v > 0) || v > 1.5) return { error: "Qaytarish foizi 0 dan katta va 150% dan kichik bo'lishi kerak" };
  return Math.round(v * 10000) / 10000;
}

/** Chek qatoriga shu to'lov foizini qo'llaydi: kutilgan = yechilgan limit × foiz */
export function withOverridePct<T extends { withdrawnLimit: number; paid: number; expected: number; left: number }>(row: T, pct: number | null): T {
  if (pct === null) return row;
  const expected = Math.round(row.withdrawnLimit * pct);
  return { ...row, expected, left: r2(expected - row.paid) };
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

/**
 * Asos fayli (skrin) majburiymi: FAQAT bank kartasiga kirim (egasi, 12.12.2026 — naqd va hisob-raqamda kerak emas,
 * summaga qarab ham so'ralmaydi). Avval: naqd bo'lmagan har qanday kirim yoki 10 mln dan katta summa edi.
 */
export function proofRequired(account: string, _amountUzs?: number): boolean {
  return String(account).toUpperCase() === 'BANK_CARD';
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
  /** Chek ulushi sxemasi (PERCENT/MINUS/...) — ma'lumot uchun */
  scheme: string | null;
  /** Kutish muddati o'tganmi (chek sanasi + sxema kuni) */
  overdue: boolean;
  daysWaiting: number;
  /** Chek kimdan kutiladi (sxema kontragenti) — boshqa kontragent cheki belgilanishi uchun */
  payer: string | null;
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
  opts: { onlyUnpaid?: boolean; from?: Date; to?: Date; anyCounterparty?: boolean } = {},
  db: Db = prisma
): Promise<ProviderDealRow[]> {
  const names = counterpartyNames(cp);
  if (!names.length && !opts.anyCounterparty) return [];
  // TZ 13.12.2026: chekdagi "kim to'laydi" (sxema kontragenti) — asosiy; eski usul (do'kon/provayder nomi) ham qoladi
  const nameFilter = names.flatMap((n) => [
    { shareCounterparty: { equals: n, mode: 'insensitive' as const } },
    { store: { name: { equals: n, mode: 'insensitive' as const } } },
    { provider: { name: { equals: n, mode: 'insensitive' as const } } },
  ]);
  const dateWhere = opts.from || opts.to ? { date: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) } } : {};
  const dealSelect = {
    id: true, dealNumber: true, date: true, customerName: true, withdrawnLimit: true, calculatedAmount: true, saleId: true,
    shareAmount: true, shareScheme: true, shareCounterparty: true, sharePayDays: true,
    store: { select: { name: true } }, provider: { select: { name: true } },
  } as const;
  const byName = await db.deal.findMany({
    where: {
      approvalStatus: 'APPROVED',
      // "Boshqa kontragentlar cheklari ham" (egasi, 14.12.2026) — nom filtrisiz, hamma tasdiqlangan cheklar
      ...(opts.anyCounterparty ? {} : { OR: nameFilter }),
      ...(opts.from || opts.to ? { date: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) } } : {}),
    },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    select: dealSelect,
  });
  // Sxemasi hali yozilmagan (qayta hisob yetib bormagan) cheklar: kim to'lashi spravochnikdan shu yerda aniqlanadi (bazaga yozilmaydi)
  const lowerNames = new Set(names.map((n) => n.trim().toLowerCase()));
  const schemes = await loadShareSchemes(db);
  const virtual = new Map<string, { amount: number; scheme: string; payDays: number | null; counterparty: string | null }>();
  let extra: typeof byName = [];
  if (!opts.anyCounterparty && schemes.some((sc) => sc.counterparty && lowerNames.has(sc.counterparty.trim().toLowerCase()))) {
    const known = new Set(byName.map((d) => d.id));
    const cand = await db.deal.findMany({ where: { approvalStatus: 'APPROVED', shareScheme: null, ...dateWhere }, select: dealSelect });
    extra = cand.filter((d) => {
      if (known.has(d.id)) return false;
      const sc = resolveShareScheme(d.store?.name, d.provider?.name, schemes, d.date);
      if (!sc?.counterparty || !lowerNames.has(sc.counterparty.trim().toLowerCase())) return false;
      virtual.set(d.id, { amount: calcShareAmount(sc, Number(d.withdrawnLimit) || 0).amount, scheme: sc.kind, payDays: sc.payDays ?? null, counterparty: sc.counterparty || null });
      return true;
    });
  }
  for (const d of byName) {
    if (d.shareScheme || isQodirStore(d.store?.name)) continue;
    const sc = resolveShareScheme(d.store?.name, d.provider?.name, schemes, d.date);
    if (sc) virtual.set(d.id, { amount: calcShareAmount(sc, Number(d.withdrawnLimit) || 0).amount, scheme: sc.kind, payDays: sc.payDays ?? null, counterparty: sc.counterparty || null });
  }
  const deals = [...byName, ...extra].sort((a, b) => a.date.getTime() - b.date.getTime() || a.dealNumber - b.dealNumber);
  const paid = await paidByDeals(deals.map((d) => d.id), db);
  const pct = cp.returnPct === null || cp.returnPct === undefined ? null : Number(cp.returnPct);
  const rows = deals.map((d) => {
    // Kutilgan = chek ulushi D (sxema bo'yicha); D yozilmagan eski chek — kontragent foizi yoki mijozga berilgan summa
    const v = virtual.get(d.id);
    const expected = Number(d.shareAmount) > 0 ? r2(Number(d.shareAmount)) : v && !d.saleId ? r2(v.amount) : expectedReturn(d, pct);
    const payDays = d.sharePayDays ?? v?.payDays ?? null;
    const p = paid.get(d.id) || 0;
    const daysWaiting = Math.max(0, Math.floor((Date.now() - new Date(d.date).getTime()) / 86_400_000));
    return {
      dealId: d.id, dealNumber: d.dealNumber, date: d.date, storeName: d.store?.name || '', providerName: d.provider?.name || '',
      customerName: d.customerName, withdrawnLimit: Number(d.withdrawnLimit) || 0, expected, paid: p, left: r2(expected - p), sold: !!d.saleId,
      scheme: d.shareScheme || v?.scheme || null, daysWaiting, overdue: payDays !== null && daysWaiting > payDays && expected - p > 0.5,
      payer: d.shareCounterparty || v?.counterparty || null,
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
  /** Cheklarga bog'lanmay qolgan qism (kontragent avansi) */
  advance?: number;
  /** Shu to'lov foizi berilgan bo'lsa: bog'langan cheklarga yoziladigan ulush (D = limit × foiz) va kontragent */
  shareLock?: { pct: number; counterparty: string; deals: { dealId: string; amount: number }[] } | null;
  /** Umumiy summa: oldingi avans kirimlarining shu paytda yopilgan cheklarga bog'lanishi */
  advanceLinks?: { ddsTransactionId: string; dealId: string; amount: number; fromYm: string }[];
  /** Umumiy summa: to'lovdan keyin shu oyda qolgan qarz */
  debtLeft?: number;
  /** Umumiy summa: to'lov qaysi oy uchun ("2026-12") */
  month?: string;
}

/**
 * Provayder qaytargan pul / tovar o'rniga pul (TZ 13.12.2026 «Оформление прихода по чекам»):
 *   • tanlangan cheklarning ulush qoldig'i yopiladi; summa kam bo'lsa — eng eski chekdan (yoki qo'lda `dealAmounts`);
 *   • summa ko'p bo'lsa — ortig'i kontragent AVANSI (kirimning bog'lanmagan qismi; keyin "Avansni taqsimlash");
 *   • chek tanlanmasa — butun summa avans, izoh majburiy; moliyachi tasdig'iga tushadi.
 * Bloklar: chek allaqachon to'langan; chek xaridorga sotilgan; qo'lda summa chek qoldig'idan katta.
 */
export async function planDealLinks(
  db: Db,
  input: {
    typeCode: 'PROVIDER_RETURN' | 'CASH_FOR_GOODS';
    cp: { id: string; name: string; matchNames?: string | null; returnPct?: unknown };
    dealIds: string[];
    amount: number;
    confirmDiff?: boolean;
    /** Qo'lda taqsimot: dealId → summa */
    dealAmounts?: Record<string, number> | null;
    description?: string | null;
    /** Shu to'lov uchun qaytarish foizi (0.84) — spravochnik o'zgarmaydi, faqat shu to'lov yopgan cheklarga yoziladi */
    overridePct?: number | null;
    /** Boshqa kontragent cheklarini ham yopish mumkin (egasi, 14.12.2026) */
    otherDeals?: boolean;
  }
): Promise<LinkPlan> {
  const ids = [...new Set(input.dealIds.filter(Boolean))];
  const pct = input.overridePct ?? null;
  if (!ids.length) {
    if (String(input.description || '').trim().length < 3) {
      throw new LedgerError("Chek tanlanmagan — bu kontragent avansi bo'ladi: izohga sababini yozing", 400, 'ADVANCE_NOTE');
    }
    return { links: [], reviewReason: 'Kontragent avansi (chekka bog\'lanmagan)', advance: r2(input.amount), expected: 0, diff: r2(input.amount) };
  }
  if (input.typeCode === 'CASH_FOR_GOODS' && ids.length !== 1) throw new LedgerError("\"Tovar o'rniga pul\" faqat BITTA chekka bog'lanadi");
  const all = await providerDeals(input.cp, { from: linkStartDate(), anyCounterparty: !!input.otherDeals }, db);
  const byId = new Map(all.map((r) => [r.dealId, withOverridePct(r, pct)]));
  const chosen: ProviderDealRow[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (!row) {
      throw new LedgerError(
        input.otherDeals ? "Tanlangan chek topilmadi (tasdiqlanmagan yoki juda eski)" : `Tanlangan chek ${input.cp.name} cheklari orasida yo'q — "Boshqa kontragentlar cheklari"ni yoqing`
      );
    }
    if (row.left <= 0.5) throw new LedgerError(`#${row.dealNumber} cheki boshqa kirim bilan allaqachon to'langan`, 409, 'DEAL_PAID');
    if (row.sold) throw new LedgerError(`#${row.dealNumber} cheki xaridorga sotilgan — provayder to'lovi bilan yopilmaydi`, 409, 'DEAL_SOLD');
    chosen.push(row);
  }
  const expected = r2(chosen.reduce((s, r) => s + r.left, 0));
  let parts: { id: string; amount: number }[];
  let rest: number;
  const manual = input.dealAmounts && typeof input.dealAmounts === 'object' ? input.dealAmounts : null;
  if (manual && Object.keys(manual).length) {
    parts = [];
    for (const r of chosen) {
      const a = r2(Number(manual[r.dealId]) || 0);
      if (a < 0) throw new LedgerError('Summa manfiy bo\'lmaydi');
      if (a > r.left + 0.5) throw new LedgerError(`#${r.dealNumber}: qoldiq ${r.left.toLocaleString('ru-RU')} — undan ko'p yozib bo'lmaydi`, 409, 'OVER_LEFT');
      if (a > 0) parts.push({ id: r.dealId, amount: a });
    }
    const used = r2(parts.reduce((s, x) => s + x.amount, 0));
    if (used > input.amount + 0.5) throw new LedgerError(`Cheklarga taqsimlangan ${used.toLocaleString('ru-RU')} — kirim summasidan ko'p`);
    rest = r2(input.amount - used);
  } else {
    const r = allocateOldestFirst(input.amount, chosen.map((c) => ({ id: c.dealId, left: c.left, date: c.date })));
    parts = r.parts;
    rest = r.rest;
  }
  const diff = r2(input.amount - expected);
  const reasons: string[] = [];
  if (rest > 0.5) reasons.push(`Ortiqcha ${rest.toLocaleString('ru-RU')} — kontragent avansi`);
  if (diff < -0.5) reasons.push(`Kam keldi: ${(-diff).toLocaleString('ru-RU')} (qoldiq cheklarda kutilmoqda)`);
  return {
    links: parts.map((p) => ({ kind: 'DEAL' as const, dealId: p.id, amount: p.amount })),
    reviewReason: rest > 0.5 ? reasons.join('; ') : null,
    expected,
    diff,
    advance: rest > 0.5 ? rest : 0,
    shareLock: pct === null ? null : { pct, counterparty: input.cp.name, deals: chosen.map((c) => ({ dealId: c.dealId, amount: c.expected })) },
  };
}

/**
 * Kontragent avansi OY bo'yicha: provayder to'lovi kirimlarining cheklarga bog'lanmagan qismi (eng eskisi birinchi).
 * Bitta to'lov ikki qatorda chiqishi mumkin (bir qismi keyingi oyga o'tkazilgan bo'lsa). `ym` berilsa — faqat shu oy.
 */
export async function counterpartyAdvances(cpId: string, db: Db = prisma, ym?: string) {
  const txs = await db.ddsTransaction.findMany({
    where: { counterpartyId: cpId, type: 'INCOME', incomeType: { in: ['PROVIDER_RETURN', 'CASH_FOR_GOODS'] }, stornedAt: null, stornoOfId: null },
    orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }],
    select: {
      id: true, txNumber: true, dateTime: true, amount: true, payMonth: true, incomeSubtype: true, sourcePerson: true,
      links: { where: { kind: 'DEAL' }, select: { amount: true, fromYm: true } },
      carries: { select: { fromYm: true, toYm: true, amount: true } },
    },
  });
  const rows = txs.flatMap((t) =>
    [...paymentBuckets({
      ...t, amount: Number(t.amount),
      links: t.links.map((l) => ({ amount: Number(l.amount), fromYm: l.fromYm })),
      carries: t.carries.map((c) => ({ ...c, amount: Number(c.amount) })),
    })].map(([month, b]) => ({ id: t.id, txNumber: t.txNumber, dateTime: t.dateTime, amount: Number(t.amount), ym: month, free: b.free, parts: poolParts(t) }))
  ).filter((r) => r.free > 0.5 && (!ym || r.ym === ym));
  return { rows, total: r2(rows.reduce((s, r) => s + r.free, 0)) };
}

/** To'lov davri: oy, sanalar yoki "ALL". Berilmasa — to'lov sanasining oyi. Boshlanishidan oldingi va juda keyingi davr — xato */
export function payPeriodOf(raw: unknown, paidAt: Date): string {
  if (raw === undefined || raw === null || raw === '') return tashkentMonthKey(paidAt);
  const key = normalizePayPeriod(raw);
  if (!key) throw new LedgerError("Davr noto'g'ri: boshlanish va tugash sanasini tekshiring");
  if (key !== 'ALL' && !process.env.VITEST) {
    const { start, end } = payPeriodRange(key);
    if (start < linkStartDate()! || end > monthRange(nextMonthKey(tashkentMonthKey(new Date()))).end) {
      throw new LedgerError(`Davr ${INCOME_LINK_START_YMD.split('-').reverse().join('.')} dan keyingi oy oxirigacha tanlanadi`);
    }
  }
  return key;
}

/** To'lov yopadigan cheklar nomlari: kichik turlar + qo'shimcha kontragentlar ("Rebus + Iman" — sourcePerson) */
export const poolParts = (t: { incomeSubtype?: string | null; sourcePerson?: string | null }): string[] => [
  ...new Set([...splitSubtypes(t.incomeSubtype), ...String(t.sourcePerson || '').split(' + ').slice(1).map((x) => x.trim()).filter(Boolean)]),
];

/**
 * Kontragent qarzi hisobi (jadval, forma va taqsimlash uchun BITTA joy): o'z cheklari + umumiy to'lovlari yopadigan cheklar +
 * `parts` (hozir tanlangan kichik turlar). Avanslar kichik turi bo'yicha cheklanadi. `keep(parts)` — shu kichik turlar cheklari.
 */
export async function providerDebt(cp: { id: string; name: string; matchNames?: string | null; returnPct?: unknown }, parts: string[] = [], db: Db = prisma) {
  const [lumps, providers, adv] = await Promise.all([
    db.ddsTransaction.findMany({ where: { counterpartyId: cp.id, lump: true, stornedAt: null, stornoOfId: null }, select: { incomeSubtype: true, sourcePerson: true }, distinct: ['incomeSubtype', 'sourcePerson'] }),
    db.counterparty.findMany({ where: { group: 'PROVIDER' }, select: { name: true } }),
    counterpartyAdvances(cp.id, db),
  ]);
  const names = [...new Set([...lumps.flatMap(poolParts), ...parts])];
  const pool = (await linkPoolFor(cp, { subtype: names.join(', ') }, db)).cp;
  const deals = (await providerDeals(pool, { from: linkStartDate() }, db)).filter((d) => !d.sold).map((d) => ({ ...d, id: d.dealId }));
  const keep = (p: string[]) => subtypeDealFilter(cp.name, p, providers.map((x) => x.name));
  return {
    deals,
    advances: adv.rows.map((r) => ({ ...r, covers: keep(r.parts) })),
    names: [cp.name, ...names.filter((n) => norm(n) !== norm(cp.name))],
    keep,
  };
}

/**
 * Umumiy summa bilan to'lov (egasi 23.12.2026; davr — TZ 24.12.2026): chek tanlanmaydi. Pul FAQAT tanlangan davr va kichik turlar
 * cheklarini eng eskisidan yopadi, ortgani shu davrning avansi. Boshqa davrga o'zi o'tmaydi (`carryAdvance`). Izoh va tasdiq shart emas.
 */
export async function planLumpPayment(
  db: Db,
  input: { cp: { id: string; name: string; matchNames?: string | null; returnPct?: unknown }; parts: string[]; amount: number; month: string }
): Promise<LinkPlan> {
  const debt = await providerDebt(input.cp, input.parts, db);
  const keep = debt.keep(input.parts);
  const target = debt.deals.filter((d) => inPayPeriod(d.date, input.month) && keep(d));
  const ids = new Set(target.map((d) => d.id));
  const settled = settleAdvances(debt.deals, debt.advances);
  const open = r2(target.reduce((s, d) => s + settled.left.get(d.id)!, 0));
  const r = allocateOldestFirst(input.amount, target.map((d) => ({ id: d.id, date: d.date, left: settled.left.get(d.id)! })));
  return {
    links: r.parts.map((l) => ({ kind: 'DEAL' as const, dealId: l.id, amount: l.amount })),
    // Oldingi bo'sh avanslar shu davr cheklariga endi yozib qo'yiladi (jadvalda allaqachon ayrilgan)
    advanceLinks: settled.links.filter((l) => ids.has(l.dealId)),
    reviewReason: null,
    expected: open,
    diff: r2(input.amount - open),
    advance: r2(r.rest + (settled.rest.get(input.month) || 0)),
    debtLeft: r2(Math.max(0, open - input.amount)),
    month: input.month,
  };
}

/** "Avansni taqsimlash": kontragent avansini tanlangan cheklarga (eng eskisi birinchi) bog'laydi — har oy avansi faqat o'z oyi cheklariga */
export async function allocateAdvanceInTx(
  tx: Prisma.TransactionClient,
  cp: { id: string; name: string; matchNames?: string | null; returnPct?: unknown },
  dealIds: string[]
) {
  const adv = await counterpartyAdvances(cp.id, tx);
  if (adv.total <= 0.5) throw new LedgerError(`${cp.name}: taqsimlanadigan avans yo'q`);
  const all = await providerDeals(cp, { onlyUnpaid: true, from: linkStartDate() }, tx);
  const chosen = all.filter((d) => dealIds.includes(d.dealId) && !d.sold);
  if (!chosen.length) throw new LedgerError("Qoldig'i bor chek tanlanmagan");
  const data = settleAdvances(chosen.map((d) => ({ id: d.dealId, left: d.left, date: d.date })), adv.rows).links.map((l) => ({ ...l, kind: 'DEAL' }));
  if (!data.length) throw new LedgerError("Tanlangan cheklar oyida avans yo'q — boshqa oy avansi avval \"Qoldiqni keyingi oyga o'tkazish\" bilan o'tkaziladi");
  await tx.ddsLink.createMany({ data });
  const allocated = r2(data.reduce((s, l) => s + l.amount, 0));
  return { links: data.length, allocated, left: r2(adv.total - allocated) };
}

/**
 * "Bizga qarz qaytarildi": kartochka shu kontragentniki, ochiq, summa qoldiqdan oshmaydi.
 * Egasi (14.12.2026): kartochka tanlanmasa ham saqlanadi — bog'lanmaydi, moliyachi tasdig'iga tushadi.
 */
export async function planDebtRepayment(db: Db, input: { cpId: string; debtCardId: string | null; amount: number }): Promise<LinkPlan> {
  if (!input.debtCardId) return { links: [], reviewReason: 'Qarz kartochkasiz qaytarish — moliyachi tasdiqlaydi' };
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
  // Shu to'lov foizi: chekka ulush (D) va kontragent yoziladi — chek shu foiz bo'yicha yopiladi.
  // Foyda (Deal.profit) qayta hisoblanmaydi; spravochnik sxemasi o'zgarmaydi.
  if (input.plan?.shareLock) {
    const lock = input.plan.shareLock;
    for (const d of lock.deals) {
      await tx.deal.update({
        where: { id: d.dealId },
        data: { shareScheme: 'PERCENT', shareValue: lock.pct, shareAmount: d.amount, shareEstimated: false, shareCounterparty: lock.counterparty },
      });
    }
  }
  // Chek bog'lanishlari bitta so'rov bilan (umumiy summa yuzlab chekni yopishi mumkin — tranzaksiya vaqti tugamasin)
  const dealRows = [
    ...links.filter((l) => l.kind === 'DEAL').map((l) => ({ ddsTransactionId: dds.id, kind: 'DEAL' as const, dealId: l.dealId || null, amount: l.amount, fromYm: input.plan?.month || null })),
    ...(input.plan?.advanceLinks || []).map((l) => ({ ...l, kind: 'DEAL' as const })),
  ];
  if (dealRows.length) await tx.ddsLink.createMany({ data: dealRows });
  for (const l of links.filter((x) => x.kind !== 'DEAL')) {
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
export async function linkOptions(
  cp: { id: string; name: string; matchNames?: string | null; returnPct?: unknown; buyerId?: string | null },
  typeCode: string,
  opts: { otherDeals?: boolean; period?: string | null; parts?: string[] } = {}
) {
  const out: {
    deals: (ProviderDealRow & { foreign?: boolean })[];
    debtCards: ReturnType<typeof serializeDebtCard>[];
    buyer: Awaited<ReturnType<typeof buyerOfCounterparty>>;
    /** Provayder qaytargan pul: tanlangan davr qarzi (kichik tur bo'yicha) va boshqa davrlar qarzi (TZ 24.12.2026) */
    period: null | {
      key: string;
      debt: number;
      advance: number;
      subtypes: { name: string; count: number; debt: number }[];
      others: ReturnType<typeof providerMonthRows>['rows'];
    };
  } = { deals: [], debtCards: [], buyer: null, period: null };
  if (typeCode === 'PROVIDER_RETURN' || typeCode === 'CASH_FOR_GOODS') {
    let own: ProviderDealRow[];
    const inPeriod = (d: { date: Date }) => typeCode !== 'PROVIDER_RETURN' || !opts.period || inPayPeriod(d.date, opts.period);
    if (typeCode === 'PROVIDER_RETURN') {
      const parts = opts.parts || [];
      const debt = await providerDebt(cp, parts);
      const keep = debt.keep(parts);
      const key = opts.period || 'ALL';
      const now = providerMonthRows(debt.deals, debt.advances, { within: key, keep }).totals;
      const left = settleAdvances(debt.deals, debt.advances).left;
      const chosen = debt.deals.filter((d) => inPeriod(d) && keep(d));
      const by = new Map<string, { name: string; count: number; debt: number }>();
      // Tanlangan "... RB" do'koni cheki bo'lmasa ham 0 bilan ko'rinadi
      for (const p of parts.filter(isRbStoreName)) by.set(norm(p), { name: p, count: 0, debt: 0 });
      for (const d of chosen) {
        const name = d.storeName || d.providerName || cp.name;
        const g = by.get(norm(name)) || { name, count: 0, debt: 0 };
        by.set(norm(name), { ...g, count: g.count + 1, debt: r2(g.debt + left.get(d.id)!) });
      }
      out.period = {
        key, debt: now.debt, advance: now.advance,
        subtypes: [...by.values()].sort((a, b) => b.debt - a.debt),
        others: providerMonthRows(debt.deals, debt.advances, { outside: key, keep }).rows.filter((r) => r.debt > 0.5 || r.advance > 0.5),
      };
      own = chosen.filter((d) => d.left > 0.5);
    } else {
      own = (await providerDeals(cp, { from: linkStartDate() })).filter((d) => !d.sold && d.left > 0.5);
    }
    if (opts.otherDeals) {
      // O'z cheklari tepada, boshqa kontragentlarniki — pastda ("foreign" belgisi bilan)
      const ownIds = new Set(own.map((d) => d.dealId));
      const others = (await providerDeals(cp, { onlyUnpaid: true, from: linkStartDate(), anyCounterparty: true }))
        .filter((d) => !d.sold && inPeriod(d) && !ownIds.has(d.dealId))
        .map((d) => ({ ...d, foreign: true }));
      out.deals = [...own, ...others];
    } else {
      out.deals = own;
    }
    // Spravochnik bo'yicha boshqa kontragentdan kutilayotgan chek (masalan Novza RB → Iman) ham belgilanadi
    out.deals = out.deals.map((d) => (d.foreign || (d.payer && norm(d.payer) !== norm(cp.name)) ? { ...d, foreign: true } : d));
  } else if (typeCode === 'DEBT_REPAYMENT') {
    const cards = await prisma.debtCard.findMany({ where: { counterpartyId: cp.id, kind: 'THEY_OWE', closedAt: null }, orderBy: { createdAt: 'asc' } });
    out.debtCards = cards.map((c) => serializeDebtCard(c));
  } else if (typeCode === 'SALE') {
    out.buyer = await buyerOfCounterparty(cp);
  }
  return out;
}
