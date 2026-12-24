import { DealStatus, PaymentStatus } from '@prisma/client';

export interface DealCalculationInput {
  customerLimit: number;
  withdrawnLimit: number;
  calculatedAmount: number;
  storeName: string;
  providerName: string;
  isDaftarManual?: boolean;
  productName?: string;
  quantity?: number;
  imeiBarcode?: string;
  salePrice?: number;
  receivedFromBuyer?: number;
  status?: DealStatus;
  date?: Date | string | null;
  /** Agentlik nomi — "Registratura" bo'lsa agent ulushi hisoblanmaydi (kompaniyada qoladi) */
  agencyName?: string | null;
  /**
   * Pog'onali operator ulushi bor agentlik (Jahongir, 2026-12 dan) uchun foiz (0.5 / 0.7 / 1) — operatorning shu oydagi
   * tasdiqlangan yechilgan limitiga qarab chaqiruvchi beradi (team.service operatorSharePctForDeal). Berilmasa — eng past pog'ona.
   */
  operatorSharePct?: number;
  /**
   * TZ 13.12.2026: chekka bog'langan sxema (tahrirda eski sxema saqlanishi uchun). undefined — qoidalardan topiladi
   * (rules.schemes); null — sxemasiz ('limit − 0%').
   */
  lockedScheme?: LockedShareScheme | null;
  /** Moliyachi chekda o'zgartirgan agent foizi (ulush, 0.10) — A = L × shu */
  agentPctOverride?: number | null;
  /** Daftar sxemasi: shu chekka taqsimlangan daftar summasi */
  daftarShareAmount?: number | null;
}

export interface CommissionRuleItem {
  storeName?: string | null;
  providerName?: string | null;
  /** Faqat shu agentlik cheklariga (egasi, 26.11.2026). Bo'sh — hamma agentlik */
  agencyName?: string | null;
  /** Kompaniya ulushi (ulush: 0.22 = 22%) — diskontning shundan ortig'i agent foydasiga o'tadi */
  ratePercent: number;
  /** Bizning foydamiz (ulush). Bo'sh bo'lsa = ratePercent. Qodir aka: 0.22 dan 0.06 bizniki, 0.16 uniki */
  profitPercent?: number | null;
  /** Qoida amal qiladigan davr (shu lahzalar ham kiradi). Bo'sh — cheklanmagan */
  validFrom?: Date | string | null;
  validTo?: Date | string | null;
  priority: number;
}

// ════════════════════════════════════════════════════════════════════
//  YAGONA BIZNES QOIDALARI (sahifa va routelarda takrorlanmasin — shu yerdan import qiling)
// ════════════════════════════════════════════════════════════════════

/** Trust bizga qarzdor bo'ladigan ulush: yechilgan limitning 16% i */
export const TRUST_RATE = 0.16;

/** DDS'da Trust to'lovi yoziladigan kategoriya nomi */
export const TRUST_INCOME_CATEGORY = 'Trust 1 daromadi';

/** DDS'da chek (mijozga to'lov) xarajati yoziladigan kategoriya nomi */
export const CHECK_EXPENSE_CATEGORY = 'Mijozga berilgan summa (Tovar xaridi)';

/** DDS'da Qodir akaga to'lov (CHIQIM) yoziladigan kategoriya — uning daftaridagi qarzimizni kamaytiradi */
export const QODIR_PAYMENT_CATEGORY = "Qodir aka to'lovi";

/** DDS'da do'kondan kelgan pul (KIRIM) yoziladigan kategoriya — do'konning bizga qarzini kamaytiradi */
export const STORE_INCOME_CATEGORY = "Do'kondan tushum";

/**
 * Do'konlar bilan hisob-kitob daftari shu kundan (Asia/Tashkent) boshlanadi:
 * undan OLDINGI sanali bitimlarga qarz yozuvi yaratilmaydi. Egasi keyin o'zgartirishi mumkin — faqat shu yerda.
 */
export const STORE_LEDGER_START_YMD = '2026-11-10';

/** Nomni solishtirish uchun normallashtirish: kichik harf, ortiqcha bo'shliq va tirnoqlarsiz */
export function normalizeName(name?: string | null): string {
  return (name || '')
    .toLowerCase()
    .replace(/[«»"'`ʻʼ’‘]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CYR_TO_LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh',
  ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
};

/** Kirill harflarini lotinga o'giradi, lotin harflarini o'zgartirmaydi (kichik harfda) */
export function transliterate(input?: string | null): string {
  let out = '';
  for (const ch of String(input || '').toLowerCase()) out += CYR_TO_LAT[ch] ?? ch;
  return out;
}

/**
 * Odam ismini solishtirish kaliti: kirill = lotin ("Гулнур" = "Gulnur"), x = h ("Xosila" = "Hosila"),
 * tinish belgilarsiz, bo'shliqlar bitta. Operator (Agent yozuvi) ismlari BITTA agentlik ichida shu kalit bo'yicha
 * yagona bo'ladi; turli agentliklardagi bir xil ismlar — boshqa-boshqa odam (egasi qarori, 14.11.2026).
 */
export function personNameKey(name?: string | null): string {
  return transliterate(name)
    .replace(/x/g, 'h')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Spravochnikdagi dublikat yozuvlarning yagona (kanonik) nomlari.
 * Kalit — normallashtirilgan variant, qiymat — bazada saqlanadigan yagona nom.
 * Migratsiya skripti (scripts/merge-references.ts) va Sheets importi ham shu jadvaldan foydalanadi.
 */
export const STORE_ALIASES: Record<string, string> = {
  'qodir aka': 'Qodir aka',
  'qodir oka': 'Qodir aka',
  'кодир ака': 'Qodir aka',
  'кодир ока': 'Qodir aka',
  'қодир ака': 'Qodir aka',
  'қодир ока': 'Qodir aka',
  'green bazar': 'Green Bazar',
  'planet phone': 'Planet Phone',
  'variant shahlo': 'Variant Shahlo',
  'tursunqulova shahlo': 'Tursunqulova Shahlo',
  'tursunqulova shaxlo': 'Tursunqulova Shahlo',
  'tursunquruva shaxlo': 'Tursunqulova Shahlo',
  'tursunquruva shahlo': 'Tursunqulova Shahlo',
  greenbazar: 'Green Bazar',
  'trust': 'Trust',
  'маргилон медиа парк': 'Маргилон Медиа парк',
};

export const PROVIDER_ALIASES: Record<string, string> = {
  imanum: 'Imanum',
  imanium: 'Imanum',
  imaniom: 'Imanum',
  иманум: 'Imanum',
  иманиум: 'Imanum',
  'alif offline': 'Alif Offline',
  'alif online': 'Alif Online',
  'trust 1': 'Trust 1',
  trust1: 'Trust 1',
  'payletar offline': 'Paylater offline',
  'payletar online': 'Paylater online',
  'paylater offline': 'Paylater offline',
  'paylater online': 'Paylater online',
};

export const AGENCY_ALIASES: Record<string, string> = {
  асадбек: 'Asadbek',
  asadbek: 'Asadbek',
  назирбек: 'Nazirbek',
  nazirbek: 'Nazirbek',
  жахонгир: 'Jahongir',
  jahongir: 'Jahongir',
  jaxongir: 'Jahongir',
  анвар: 'Anvar',
  anvar: 'Anvar',
  фарида: 'Farida',
  farida: 'Farida',
  macmobi: 'MacMobi',
};

/** Lug'atdan xavfsiz qidirish ("constructor" kabi nomlar Object xossasiga tushib qolmasin) */
function lookupAlias(map: Record<string, string>, name?: string | null): string {
  const key = normalizeName(name);
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : (name || '').trim();
}

export function canonicalStoreName(name?: string | null): string {
  return lookupAlias(STORE_ALIASES, name);
}
export function canonicalProviderName(name?: string | null): string {
  return lookupAlias(PROVIDER_ALIASES, name);
}
export function canonicalAgencyName(name?: string | null): string {
  return lookupAlias(AGENCY_ALIASES, name);
}

/** "Trust" / "Trust 1" — faqat ANIQ nom bo'yicha (masalan "Trustbank" yoki "Entrust" Trust emas) */
const TRUST_NAMES = new Set(['trust', 'trust 1', 'trust1', 'траст', 'траст 1']);
export function isTrustName(name?: string | null): boolean {
  return TRUST_NAMES.has(normalizeName(name));
}
/** Bitim Trust orqali yechilganmi: do'kon YOKI provayder nomi aniq Trust / Trust 1 */
export function isTrustDeal(storeName?: string | null, providerName?: string | null): boolean {
  return isTrustName(storeName) || isTrustName(providerName);
}

/** "Qodir aka" do'koni (barcha yozilish variantlari: Qodir oka, Кодир ока ...) */
export function isQodirStore(storeName?: string | null): boolean {
  return canonicalStoreName(storeName) === 'Qodir aka';
}

/** Kategoriya "Trust 1 daromadi" mi (Trust bergan pul) */
export function isTrustIncomeCategory(categoryName?: string | null): boolean {
  const n = normalizeName(categoryName);
  return n === normalizeName(TRUST_INCOME_CATEGORY) || n === 'trust daromadi' || n === 'trust 1 daromad';
}

/** Kategoriya "Qodir aka to'lovi" mi (yozilish variantlari bilan) */
const QODIR_PAYMENT_NAMES = new Set([
  normalizeName(QODIR_PAYMENT_CATEGORY),
  'qodir aka tolov',
  'qodir akaga tolov',
  'qodir akaga tolovi',
  'qodir oka tolovi',
  'qodir oka tolov',
  // Jonli bazada shunday nom bilan kiritilgan (TX-1159): Qodir aka bergan pul — qarziga to'lov
  'qodir aka prixod',
  'qodir aka prihod',
  'qodir akadan prixod',
  'qodir oka prixod',
]);
export function isQodirPaymentCategory(categoryName?: string | null): boolean {
  return QODIR_PAYMENT_NAMES.has(normalizeName(categoryName));
}

/** Kategoriya "Do'kondan tushum" mi (yozilish variantlari bilan) */
const STORE_INCOME_NAMES = new Set([
  normalizeName(STORE_INCOME_CATEGORY),
  'dokondan tushumi',
  'dokon tushumi',
  'dokondan tushim',
  'dukondan tushum',
]);
export function isStoreIncomeCategory(categoryName?: string | null): boolean {
  return STORE_INCOME_NAMES.has(normalizeName(categoryName));
}

/**
 * Do'kon bilan hisob-kitob yo'nalishi:
 *   WE_OWE     — endi ishlatilmaydi (14.11.2026 gacha Qodir aka shunday edi; tur eski kod uchun qoldirilgan);
 *   TRUST      — Trust / Trust 1 do'koni: o'zining Trust daftari bor, do'kon daftariga yozilmaydi;
 *   STORE_OWES — qolgan barcha do'konlar: DO'KON bizdan qarzdor.
 */
export type StoreSettlement = 'WE_OWE' | 'STORE_OWES' | 'TRUST';
export function storeSettlementKind(storeName?: string | null): StoreSettlement {
  if (isTrustName(storeName)) return 'TRUST';
  // 14.11.2026 dan: Qodir aka ham BIZGA qarzdor (chek + agent ulushi + 6% foyda); 'WE_OWE' endi hech kimga berilmaydi
  return 'STORE_OWES';
}

/** Do'kon daftari boshlanadigan lahza: boshlanish kunining 00:00 i (Asia/Tashkent) */
export function storeLedgerStartDate(startYmd: string = STORE_LEDGER_START_YMD): Date {
  return new Date(`${startYmd}T00:00:00+05:00`);
}
/** Qodir aka bilan hisob-kitob boshlanadigan kun (boshqa do'konlardan alohida) */
export const QODIR_LEDGER_START_YMD = '2026-11-01';

/** Sana do'kon daftari boshlangan kunda yoki undan keyinmi */
export function isOnOrAfterStoreLedgerStart(
  date: Date | string | null | undefined,
  startYmd: string = STORE_LEDGER_START_YMD
): boolean {
  if (!date) return false;
  const d = new Date(date);
  return !isNaN(d.getTime()) && d.getTime() >= storeLedgerStartDate(startYmd).getTime();
}

/** Imanum provayderi (Imanium / Imaniom variantlari bilan) */
export function isImanumProvider(providerName?: string | null): boolean {
  return canonicalProviderName(providerName) === 'Imanum';
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Trust qarzi = yechilgan limit × 16%.  Misol: 10 000 000 → 1 600 000 */
/**
 * Trust bizga bitta chek uchun beradigan pul = TO'LIQ yechilgan limit (egasi, 16.11.2026: "16% — bizning foyda";
 * misol: limit 7 000 000 → Trust 7 000 000 beradi, sarf 5 880 000, foyda 1 120 000). Trust daftaridagi qarz shu summa.
 * calcTrustDebt (limit × 16%) esa Trust DAROMADI (Deal.trustDebtAmount, P&L) — nomi tarixiy.
 */
export function calcTrustReceivable(withdrawnLimit: number): number {
  const w = Number(withdrawnLimit) || 0;
  return w > 0 ? round2(w) : 0;
}

export function calcTrustDebt(withdrawnLimit: number): number {
  const w = Number(withdrawnLimit) || 0;
  return w > 0 ? round2(w * TRUST_RATE) : 0;
}

/**
 * Agent komissiyasi (foydasi) = Yechilgan limit × (Xarid diskonti − Kompaniya ulushi). Manfiy bo'lmaydi.
 * Misol: limit 10 000 000, diskont 30%, Imanum 25% → 500 000.
 */
export function calcAgentCommission(withdrawnLimit: number, purchaseDiscountPct: number, companyRate: number): number {
  const w = Number(withdrawnLimit) || 0;
  return Math.max(0, round2(w * ((Number(purchaseDiscountPct) || 0) - (Number(companyRate) || 0))));
}

/**
 * Kutilayotgan kompaniya foydasi = Yechilgan limit − Mijozga berilgan summa − Agent foydasi − hamkor ulushi.
 *   oddiy bitim:  limit × min(diskont, kompaniya ulushi)          (10 000 000, 30%, Imanum 25% → 2 500 000)
 *   Qodir aka:    22% dan 16% uniki, 6% bizniki                   (10 000 000 → 600 000)
 * Diskont kompaniya ulushidan kichik bo'lsa avval hamkor ulushi ayriladi; foyda manfiy bo'lmaydi.
 */
export function calcExpectedProfit(
  withdrawnLimit: number,
  purchaseDiscountPct: number,
  companyRate: number,
  profitRate: number
): number {
  const w = Number(withdrawnLimit) || 0;
  const disc = Number(purchaseDiscountPct) || 0;
  const rate = Number(companyRate) || 0;
  const partnerCut = Math.max(0, rate - (Number(profitRate) || 0));
  return Math.max(0, round2(w * (Math.min(disc, rate) - partnerCut)));
}

// ───────────────────────── Kompaniya ulushi qoidalari ─────────────────────────

/** Imanum: 03.11.2026 gacha (shu kun ham) 22%, 04.11.2026 dan 25% (Asia/Tashkent) — egasi qarori 14.11.2026 */
export const IMANUM_RATE_CHANGE_YMD = '2026-11-04';

/** 01.11–10.11.2026 hisobi egasining Google jadvaliga tenglashtirilgan davr oxiri va keyingi kun */
// Jadval: "Фин модел" → Сделки_и_Склад, 01.11–11.11.2026, 202 chek
const SHEET_PARITY_END_YMD = '2026-11-11';
const SHEET_PARITY_NEXT_YMD = '2026-11-12';

interface DefaultRule {
  kind: 'store' | 'provider';
  /** Normallashtirilgan nom bo'laklari; do'kon — aniq nom, provayder — nom ichida uchrasa */
  keys: string[];
  name: string;
  ratePercent: number;
  profitPercent?: number;
  validFromYmd?: string;
  validToYmd?: string;
}

/**
 * Standart qoidalar (egasi ro'yxati, 14.11.2026). Spravochnikda mos qoida bo'lmasa shular ishlaydi;
 * `scripts/seed-commission-rules.ts` shu ro'yxatni spravochnikka yozadi. Do'kon qoidasi provayder qoidasidan ustun.
 */
export const DEFAULT_COMMISSION_RULES: DefaultRule[] = [
  { kind: 'store', keys: ['qodir aka'], name: 'Qodir aka', ratePercent: 0.22, profitPercent: 0.06 },
  // Egasi (14.11 kech): 01–10.11 hisobi "Фин модел" jadvaliga tenglashtiriladi — o'sha davrda Green Bazar 35%, Variant 22%, Iman daftar 22%
  { kind: 'store', keys: ['green bazar'], name: 'Green Bazar', ratePercent: 0.35, validToYmd: SHEET_PARITY_END_YMD },
  { kind: 'store', keys: ['green bazar'], name: 'Green Bazar', ratePercent: 0.3, validFromYmd: SHEET_PARITY_NEXT_YMD },
  { kind: 'store', keys: ['tursunqulova shahlo'], name: 'Tursunqulova Shahlo', ratePercent: 0.22 },
  { kind: 'store', keys: ['trust', 'trust 1'], name: 'Trust', ratePercent: TRUST_RATE },
  { kind: 'provider', keys: ['6 oy'], name: '6 oylik Alif', ratePercent: 0.35 },
  { kind: 'provider', keys: ['alif online'], name: 'Alif Online', ratePercent: 0.27 },
  { kind: 'provider', keys: ['alif offline', 'alif of'], name: 'Alif Offline', ratePercent: 0.22 },
  { kind: 'provider', keys: ['alif nasiya'], name: 'Alif nasiya', ratePercent: 0.22 },
  { kind: 'provider', keys: ['imanum', 'imani', 'imanu'], name: 'Imanum', ratePercent: 0.22, validToYmd: '2026-11-03' },
  { kind: 'provider', keys: ['imanum', 'imani', 'imanu'], name: 'Imanum', ratePercent: 0.25, validFromYmd: IMANUM_RATE_CHANGE_YMD },
  { kind: 'provider', keys: ['variant offline', 'variyant offline'], name: 'Variant offline', ratePercent: 0.22 },
  { kind: 'provider', keys: ['vari'], name: 'Variant', ratePercent: 0.22, validToYmd: SHEET_PARITY_END_YMD },
  { kind: 'provider', keys: ['vari'], name: 'Variant', ratePercent: 0.27, validFromYmd: SHEET_PARITY_NEXT_YMD },
  { kind: 'provider', keys: ['iman daftar'], name: 'Iman daftar', ratePercent: 0.22, validToYmd: SHEET_PARITY_END_YMD },
  { kind: 'provider', keys: ['trust 1', 'trust'], name: 'Trust 1', ratePercent: TRUST_RATE },
  { kind: 'provider', keys: ['payme'], name: 'Payme', ratePercent: 0.2 },
  // Jadvalda Infin Bank 22% hisoblangan (#8094, #3730) — tenglashtirilgan davrda 22, keyin egasi ro'yxatidagi 15
  { kind: 'provider', keys: ['infin'], name: 'Infin Bank', ratePercent: 0.22, validToYmd: SHEET_PARITY_END_YMD },
  { kind: 'provider', keys: ['infin'], name: 'Infin Bank', ratePercent: 0.15, validFromYmd: SHEET_PARITY_NEXT_YMD },
  { kind: 'provider', keys: ['paylater offline'], name: 'Paylater offline', ratePercent: 0.22 },
  { kind: 'provider', keys: ['paylater online'], name: 'Paylater online', ratePercent: 0.27 },
  { kind: 'provider', keys: ['finsum', 'finsim'], name: 'Finsum Nasiya', ratePercent: 0.22 },
  // Birzum — 20% (egasi ro'yxati, 23.11.2026). Faqat shu kundan: eski Birzum cheklari qayta hisoblanmaydi
  { kind: 'provider', keys: ['birzum'], name: 'Birzum', ratePercent: 0.2, validFromYmd: '2026-11-23' },
];

// ───────────────────────── Chek ma'lumotlari tekshiruvi (egasi, 23.11.2026) ─────────────────────────

/**
 * O'zbekiston telefon raqami → "+998 90 123 45 67". Noto'g'ri bo'lsa null.
 * Qabul qilinadi: "+998901234567", "998 90 123-45-67", "90 123 45 67" (9 raqam).
 */
export function normalizeUzPhone(value: unknown): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  const local = digits.length === 12 && digits.startsWith('998') ? digits.slice(3) : digits.length === 9 ? digits : null;
  if (!local) return null;
  return `+998 ${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5, 7)} ${local.slice(7, 9)}`;
}

/** Shartnoma raqami: bo'shliqsiz, katta harf ("ab 12-34" → "AB12-34"); bo'sh bo'lsa null */
export function normalizeContractNumber(value: unknown): string | null {
  const s = String(value ?? '').replace(/\s+/g, '').toUpperCase();
  return s ? s : null;
}

/** Luhn nazorat yig'indisi (IMEI'ning 15-raqami) */
export function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** IMEI xatosi (o'zbekcha) yoki null: aniq 15 raqam va Luhn nazorat raqami to'g'ri */
export function imeiProblem(value: unknown): string | null {
  const s = String(value ?? '').trim();
  if (!s) return "IMEI kiritilmagan";
  if (!/^\d{15}$/.test(s)) return `IMEI "${s}" — aniq 15 ta raqam bo'lishi kerak`;
  if (!luhnValid(s)) return `IMEI ${s} — nazorat raqami xato (noto'g'ri terilgan bo'lishi mumkin)`;
  return null;
}

/** Chek ilovalari turlari: shartnoma surati, provayder ilovasidan skrin, tasdiq xati */
export const DEAL_ATTACHMENT_KINDS = ['CONTRACT', 'APP_SCREENSHOT', 'CONFIRMATION'] as const;
export type DealAttachmentKind = (typeof DEAL_ATTACHMENT_KINDS)[number];

/** "Kutilmoqda" / "Sotib olish kerak" holatida necha kundan keyin chek qizil bo'ladi va egasiga xabar ketadi */
export const STALE_DEAL_DAYS = 3;
const STALE_STATUSES = new Set<string>([DealStatus.PENDING, DealStatus.NEED_TO_BUY]);
/** Chek uzoq kutib qoldimi: holati PENDING/NEED_TO_BUY va sanasidan 3 kundan ko'p o'tgan */
export function isStaleDeal(status: string | null | undefined, date: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!status || !STALE_STATUSES.has(status) || !date) return false;
  const t = new Date(date).getTime();
  return Number.isFinite(t) && now.getTime() - t > STALE_DEAL_DAYS * 24 * 60 * 60 * 1000;
}

/** Faktik berilgan summa farqi DDS kategoriyasi va standart bardosh (AppSetting "payout_tolerance" bilan almashtiriladi) */
export const ROUNDING_CATEGORY = 'Yaxlitlash farqi';
export const DEFAULT_PAYOUT_TOLERANCE = 100_000;

// ───────────────────────── Diskont chegaralari (egasi, 23.11.2026) ─────────────────────────

/** Maksimal diskont — undan yuqorisi faqat admin, sabab bilan */
export const MAX_DISCOUNT_PCT = 0.45;
/** Green Bazar: agentga qat'iy limit × 5% — diskont = kompaniya ulushi + 5% bo'lishi shart */
export const GREEN_BAZAR_AGENT_PCT = 0.05;
/** Yaxlitlash uchun bardosh (0.05 foiz punkti) */
const DISCOUNT_EPS = 0.0005;

export interface DiscountLimits {
  /** Minimal diskont = kompaniya ulushi (spravochnikdan) */
  minPct: number;
  maxPct: number;
  /** Aniq diskont (faqat Green Bazar) */
  exactPct: number | null;
  /** Xato matnidagi nom (provayder yoki do'kon) */
  label: string;
  /** Spravochnikda ham, standart ro'yxatda ham qoida topilmadi */
  missing: boolean;
}

/** Chek uchun ruxsat etilgan diskont oralig'i. Foiz spravochnikdan (resolveCommission), qotirilmagan. */
export function discountLimitsFor(
  storeName: string | null | undefined,
  providerName: string | null | undefined,
  rules: CommissionRuleItem[] = [],
  dealDate?: Date | string | null,
  agencyName?: string | null
): DiscountLimits {
  const c = resolveCommission(storeName, providerName, rules, dealDate, agencyName);
  // Yandex Split: agent ulushi yo'q — minimal diskont cheklanmaydi (spravochnikda foiz bo'lsa — o'sha), maksimal 45% qoladi
  if (isNoAgentProvider(providerName)) {
    return { minPct: c.rate, maxPct: MAX_DISCOUNT_PCT, exactPct: null, label: String(providerName || ''), missing: false };
  }
  // Uzum Bank (egasi, 08.12.2026: "20% dan kam ham ursa bo'ladi"): minimal diskont cheklanmaydi, maksimal 45% qoladi.
  // Diskont kompaniya ulushidan kam bo'lsa agentga 0, kompaniyaga — diskontning o'zi (calculateDeal).
  if (c.source !== 'NONE' && appProviderOf(providerName) === 'Uzum Bank') {
    return { minPct: 0, maxPct: MAX_DISCOUNT_PCT, exactPct: null, label: 'Uzum Bank', missing: false };
  }
  const storeKey = normalizeName(canonicalStoreName(storeName));
  const isGreen = storeKey === 'green bazar';
  const storeLabelled = isGreen || isQodirStore(storeName) || isTrustName(storeName);
  const label = (storeLabelled ? canonicalStoreName(storeName) : canonicalProviderName(providerName)) || String(providerName || '');
  return {
    minPct: c.rate,
    maxPct: MAX_DISCOUNT_PCT,
    exactPct: isGreen && c.source !== 'NONE' ? round2((c.rate + GREEN_BAZAR_AGENT_PCT) * 10000) / 10000 : null,
    label,
    missing: c.source === 'NONE',
  };
}

const pctText = (v: number) => `${Math.round(v * 1000) / 10}`.replace(/\.0$/, '') + '%';

/**
 * Diskont qoidaga mos kelmasa — xato matni (o'zbekcha), mos kelsa null.
 * Misol: 0.26, "6 oylik Alif" (35%) → "Diskont 26% — 6 oylik Alif uchun minimal 35%. Agent bilan qayta kelishing."
 */
export function discountViolation(discountPct: number, limits: DiscountLimits): string | null {
  const d = Number(discountPct) || 0;
  if (limits.missing) {
    return `${limits.label || 'Bu provayder'} uchun foiz spravochnikda yo'q — administratorga ayting.`;
  }
  if (d > limits.maxPct + DISCOUNT_EPS) {
    return `Diskont ${pctText(d)} — maksimal ${pctText(limits.maxPct)}. Undan yuqorisi faqat admin ruxsati bilan.`;
  }
  if (limits.exactPct !== null) {
    if (Math.abs(d - limits.exactPct) > DISCOUNT_EPS) {
      return `Diskont ${pctText(d)} — ${limits.label} uchun diskont aniq ${pctText(limits.exactPct)} bo'lishi kerak (agentga 5%). Agent bilan qayta kelishing.`;
    }
    return null;
  }
  if (d < limits.minPct - DISCOUNT_EPS) {
    return `Diskont ${pctText(d)} — ${limits.label} uchun minimal ${pctText(limits.minPct)}. Agent bilan qayta kelishing.`;
  }
  return null;
}

export interface ResolvedCommission {
  /** Kompaniya ulushi (ulush) */
  rate: number;
  /** Bizning foydamiz (ulush) */
  profitRate: number;
  /** Qoida qayerdan olindi */
  source: 'RULE' | 'DEFAULT' | 'NONE';
  ruleName?: string;
}

/**
 * Qodir aka do'konida bizning foyda provayderga bog'liq (egasi, 16.11.2026; 01.11 dan hamma cheklarga):
 * Alif orqali (online/offline/nasiya) — 5%, qolganlari (Finsum va b.) — qoidadagi 6%. Ulush (22%) va agent foydasi o'zgarmaydi.
 */
export const QODIR_ALIF_PROFIT_RATE = 0.05;
function qodirProfitRate(storeKey: string, providerKey: string, providerRawKey: string, profitRate: number): number {
  if (storeKey !== 'qodir aka') return profitRate;
  return providerKey.includes('alif') || providerRawKey.includes('alif') ? QODIR_ALIF_PROFIT_RATE : profitRate;
}

const dayStart = (ymd: string) => new Date(`${ymd}T00:00:00+05:00`).getTime();
const dayEnd = (ymd: string) => new Date(`${ymd}T23:59:59.999+05:00`).getTime();
const toTime = (v: Date | string | null | undefined): number | null => {
  if (!v) return null;
  const t = new Date(v).getTime();
  return isNaN(t) ? null : t;
};

/**
 * Bitim uchun kompaniya ulushi va foyda foizini topadi.
 *   1) spravochnik qoidalari (faol, sanasi mos); 2) topilmasa — standart qoidalar; 3) bo'lmasa 0.
 * Tanlash tartibi: ustuvorlik (priority) → do'kon qoidasi provayder qoidasidan ustun → uzunroq (aniqroq) nom →
 * sanasi ko'rsatilgan qoida → kechroq boshlangan qoida.
 * Do'kon — kanonik nom ANIQ teng bo'lsa; provayder — kanonik nom ichida qoida nomi uchrasa.
 * Qoidada do'kon ham, provayder ham bo'lsa — IKKALASI mos kelishi shart.
 */
export function resolveCommission(
  storeName: string | null | undefined,
  providerName: string | null | undefined,
  rules: CommissionRuleItem[] = [],
  dealDate?: Date | string | null,
  agencyName?: string | null
): ResolvedCommission {
  const s = normalizeName(canonicalStoreName(storeName));
  const p = normalizeName(canonicalProviderName(providerName));
  const pRaw = normalizeName(providerName);
  const at = toTime(dealDate) ?? Date.now();

  interface Cand {
    rate: number;
    profitRate: number;
    priority: number;
    isStore: boolean;
    /** Agentlikka xos qoida (masalan Shaxzod) — umumiy provayder qoidasidan ustun */
    isAgency: boolean;
    len: number;
    from: number | null;
    dated: boolean;
    name?: string;
  }
  const better = (a: Cand, b: Cand) =>
    b.priority - a.priority ||
    Number(b.isStore) - Number(a.isStore) ||
    Number(b.isAgency) - Number(a.isAgency) ||
    b.len - a.len ||
    Number(b.dated) - Number(a.dated) ||
    (b.from ?? -Infinity) - (a.from ?? -Infinity);

  const fromRules: Cand[] = [];
  for (const r of rules) {
    const rs = normalizeName(canonicalStoreName(r.storeName));
    const rp = normalizeName(canonicalProviderName(r.providerName));
    if (!rs && !rp) continue;
    if (rs && rs !== s) continue;
    const ra = normalizeName(r.agencyName);
    if (ra && ra !== normalizeName(agencyName)) continue;
    if (rp && !(p.includes(rp) || pRaw.includes(rp))) continue;
    const from = toTime(r.validFrom);
    const to = toTime(r.validTo);
    if (from !== null && at < from) continue;
    if (to !== null && at > to) continue;
    const rate = Number(r.ratePercent) || 0;
    const profitRate = r.profitPercent === null || r.profitPercent === undefined ? rate : Number(r.profitPercent) || 0;
    fromRules.push({
      rate,
      profitRate,
      priority: Number(r.priority) || 0,
      isStore: !!rs,
      isAgency: !!ra,
      len: rs.length + rp.length,
      from,
      dated: from !== null || to !== null,
    });
  }
  if (fromRules.length) {
    const best = fromRules.sort(better)[0];
    return { rate: best.rate, profitRate: qodirProfitRate(s, p, pRaw, best.profitRate), source: 'RULE' };
  }

  const defaults: Cand[] = [];
  for (const d of DEFAULT_COMMISSION_RULES) {
    const key =
      d.kind === 'store'
        ? d.keys.find((k) => k === s)
        : // "trust" provayderi faqat aniq nom bo'yicha (Trustbank Trust emas)
          d.keys.find((k) => (k.startsWith('trust') ? p === k : p.includes(k) || pRaw.includes(k)));
    if (!key) continue;
    const from = d.validFromYmd ? dayStart(d.validFromYmd) : null;
    const to = d.validToYmd ? dayEnd(d.validToYmd) : null;
    if (from !== null && at < from) continue;
    if (to !== null && at > to) continue;
    defaults.push({
      rate: d.ratePercent,
      profitRate: d.profitPercent ?? d.ratePercent,
      priority: d.kind === 'store' ? 10 : 5,
      isStore: d.kind === 'store',
      isAgency: false,
      len: key.length,
      from,
      dated: from !== null || to !== null,
      name: d.name,
    });
  }
  if (defaults.length) {
    const best = defaults.sort(better)[0];
    return { rate: best.rate, profitRate: qodirProfitRate(s, p, pRaw, best.profitRate), source: 'DEFAULT', ruleName: best.name };
  }
  return { rate: 0, profitRate: 0, source: 'NONE' };
}

/**
 * Chek uchun mijozga berilgan summa — ADMIN tasdiqlaganda DDS CHIQIMI bo'ladigan summa.
 * Istisno: Qodir aka cheki xarajatga olinmaydi (0 qaytadi).
 */
export function calcCheckExpense(input: { calculatedAmount: number; storeName?: string | null }): number {
  if (isQodirStore(input.storeName)) return 0;
  const amt = Number(input.calculatedAmount) || 0;
  return amt > 0 ? round2(amt) : 0;
}

/**
 * Do'kon bilan hisob-kitob qarzi (bitta bitim) = "mijozga berilgan summa" (calculatedAmount), Qodir aka uchun ham.
 * 0 qaytadi: bitim tasdiqlanmagan, Trust do'koni (o'z daftari bor), bitim sanasi daftar boshlanishidan oldin, summa 0.
 * Yo'nalish (kim kimdan qarzdor) — storeSettlementKind.
 */
export function calcStoreDebt(input: StoreDebtInput): number {
  return calcStoreDebtParts(input).total;
}

export interface StoreDebtInput {
  calculatedAmount: number | string | { toString(): string };
  storeName?: string | null;
  approvalStatus?: string | null;
  date?: Date | string | null;
  /** Qodir aka uchun: agent foydasi va bizning 6% foydamiz ham uning qarziga qo'shiladi */
  agentAmount?: number | string | { toString(): string } | null;
  expectedProfit?: number | string | { toString(): string } | null;
  /** Sinov uchun: boshlanish kunini almashtirish (standart — STORE_LEDGER_START_YMD) */
  startYmd?: string;
}

/**
 * Do'kon qarzining tarkibi. Oddiy do'kon: faqat chek (mijozga berilgan summa).
 * Qodir aka (egasi qarori 14.11.2026): U bizga qarzdor — chek + agent ulushi + bizning 6% foyda, 3 alohida qism.
 *   Misol: limit 10 000 000, diskont 30% → 7 000 000 + 800 000 + 600 000 = 8 400 000.
 */
export function calcStoreDebtParts(input: StoreDebtInput): { check: number; agent: number; profit: number; total: number } {
  const zero = { check: 0, agent: 0, profit: 0, total: 0 };
  if (input.approvalStatus !== 'APPROVED') return zero;
  if (storeSettlementKind(input.storeName) === 'TRUST') return zero;
  const qodir = isQodirStore(input.storeName);
  // Qodir aka bilan hisob-kitob 01.11.2026 dan (egasi, 14.11.2026: "Qodir aka daftarini to'g'rila"); boshqa do'konlar — STORE_LEDGER_START_YMD
  const startYmd = input.startYmd ?? (qodir ? QODIR_LEDGER_START_YMD : STORE_LEDGER_START_YMD);
  if (!isOnOrAfterStoreLedgerStart(input.date, startYmd)) return zero;
  const check = Math.max(0, round2(Number(input.calculatedAmount) || 0));
  if (check <= 0) return zero;
  const agent = qodir ? Math.max(0, round2(Number(input.agentAmount) || 0)) : 0;
  const profit = qodir ? Math.max(0, round2(Number(input.expectedProfit) || 0)) : 0;
  return { check, agent, profit, total: round2(check + agent + profit) };
}

/** Bitim hisob-kitoblarga (foyda, DDS, qarzlar, dashboard) kiradimi — faqat ADMIN tasdiqlagani */
export function countsInTotals(approvalStatus?: string | null): boolean {
  return !approvalStatus || approvalStatus === 'APPROVED';
}

/** Kim kiritganiga qarab boshlang'ich tasdiqlash holati */
/**
 * Registratura (egasi, 16.11.2026): o'zi kelgan mijozlarga chek uradigan xodimlar jamoasi. Ularning cheklari shu nomli
 * agentlikka yoziladi; agent ulushi HECH KIMGA hisoblanmaydi — kompaniya foydasiga qo'shiladi.
 */
export const REGISTRATURA_AGENCY_NAME = 'Registratura';
export function isRegistraturaAgency(agencyName?: string | null): boolean {
  const n = normalizeName(agencyName);
  return n === 'registratura' || n === 'регистратура';
}

/**
 * Yandex Split (egasi, 23.11.2026): bu provayder orqali urilgan chekdan agentga foyda CHIQMAYDI — diskontning hammasi
 * kompaniya foydasi. Do'kon — faqat "Split RB" (juftlik), agentlik va operator — "Apple" (avtomatik qo'yiladi).
 */
export const YANDEX_STORE_NAME = 'Split RB';
export const YANDEX_AGENCY_NAME = 'Apple';
const NO_AGENT_PROVIDERS = new Set(['yandex split', 'yandex', 'yandeks split', 'яндекс сплит']);
export function isNoAgentProvider(providerName?: string | null): boolean {
  return NO_AGENT_PROVIDERS.has(normalizeName(providerName));
}

export function initialApprovalStatus(role?: string | null): 'PENDING_APPROVAL' | 'APPROVED' {
  // Egasi (20.11.2026): admin'dan boshqa KIM kiritsa ham chek admin tasdig'ini kutadi (tasdiqlangach chek xarajati DDS'ga o'zi yoziladi).
  // Rol berilmasa (ichki skriptlar) — avvalgidek darhol tasdiqlangan.
  return !role || role === 'ADMIN' ? 'APPROVED' : 'PENDING_APPROVAL';
}

/**
 * Chekni kim tasdiqlaydi (egasi, 07.12.2026: "kassir pul berayotganda o'zi tasdiqlaydi"):
 * ADMIN — tasdiq kutayotgan va rad etilgan chekni; KASSIR — FAQAT tasdiq kutayotganini
 * (admin rad etgan chekni kassir qaytadan tasdiqlay olmaydi). Rad etish — hamon faqat ADMIN.
 */
export function canApproveDeal(role?: string | null, approvalStatus?: string | null): boolean {
  if (approvalStatus === 'APPROVED') return false;
  if (role === 'ADMIN') return true;
  return role === 'CASHIER' && approvalStatus === 'PENDING_APPROVAL';
}

/** DDS yozuvi hisob qoldig'ini qanchaga o'zgartiradi: kirim → +, chiqim → − */
export function balanceDelta(type: 'INCOME' | 'EXPENSE' | string, amount: number): number {
  const a = Math.abs(Number(amount) || 0);
  return type === 'INCOME' ? a : -a;
}

export interface TrustLedgerLike {
  type: 'DEBT' | 'PAYMENT' | string;
  amount: number | string | { toString(): string };
}
/** Umumiy daftar yig'masi (Trust va do'kon daftarlari uchun): qarz, to'langan, qoldiq = qarz − to'langan */
export function summarizeLedger(entries: TrustLedgerLike[]) {
  let debt = 0;
  let paid = 0;
  for (const e of entries) {
    const a = Number(e.amount) || 0;
    if (e.type === 'DEBT') debt += a;
    else if (e.type === 'PAYMENT') paid += a;
  }
  const balance = round2(debt - paid);
  // Ortiqcha / oldindan berilgan pul — depozit: keyingi cheklar qarzi shundan avtomatik ayriladi
  return {
    debt: round2(debt),
    paid: round2(paid),
    balance,
    debtLeft: Math.max(0, balance),
    deposit: Math.max(0, round2(-balance)),
  };
}
/** Trust hisob-kitobi: Jami qarz, Trust bergan pul, Qoldiq */
export function summarizeTrustLedger(entries: TrustLedgerLike[]) {
  const s = summarizeLedger(entries);
  return { totalDebt: s.debt, totalPaid: s.paid, balance: s.balance };
}

export interface DealItemInput {
  productName?: string | null;
  color?: string | null;
  storageGb?: string | null;
  imei1?: string | null;
  imeiBarcode?: string | null;
  imei2?: string | null;
  quantity?: number | string | null;
  price?: number | string | null;
}
/**
 * Ko'p mahsulotli bitim: mahsulotlar ro'yxatini tozalaydi va Deal'ning eski yagona maydonlari
 * (productName, quantity, imeiBarcode ...) uchun yig'ma qiymatlarni qaytaradi — eski bitimlar buzilmaydi.
 */
function joinItemNames(names: string[]): string {
  const order: string[] = [];
  const count = new Map<string, number>();
  for (const n of names) {
    if (!count.has(n)) order.push(n);
    count.set(n, (count.get(n) || 0) + 1);
  }
  return order.map((n) => (count.get(n)! > 1 ? `${n} ×${count.get(n)}` : n)).join(' + ');
}

/** Bitta qatordagi "soni" shuncha qatorga bo'linadi (ortig'i — xato kiritish) */
export const MAX_ITEM_COPIES = 50;

export function normalizeDealItems(items: DealItemInput[] | null | undefined) {
  const clean = (items || [])
    .map((it, i) => ({
      position: i,
      productName: (it.productName || '').trim(),
      color: (it.color || '').trim() || null,
      storageGb: (it.storageGb || '').toString().trim() || null,
      imei1: (it.imei1 || it.imeiBarcode || '').toString().trim() || null,
      imei2: (it.imei2 || '').toString().trim() || null,
      quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
      price: Math.max(0, Number(it.price) || 0),
    }))
    .filter((it) => it.productName || it.imei1)
    // Bitta qator = bitta tovar (egasi, 19.12.2026): "Soni: 2" bo'lsa 2 ta alohida qator (narx — dona narxi, IMEI faqat birinchisida),
    // aks holda ikki tovar bitta qatorda qoladi — alohida IMEI yozilmaydi va alohida sotilmaydi
    .flatMap((it) =>
      Array.from({ length: Math.min(it.quantity, MAX_ITEM_COPIES) }, (_, k) =>
        k === 0 ? { ...it, quantity: 1 } : { ...it, quantity: 1, imei1: null, imei2: null }
      )
    )
    .map((it, i) => ({ ...it, position: i, productName: it.productName || 'Mahsulot' }));

  const first = clean[0];
  return {
    items: clean,
    quantity: clean.reduce((s, it) => s + it.quantity, 0) || 1,
    totalPrice: round2(clean.reduce((s, it) => s + it.price * it.quantity, 0)),
    // Bir xil tovar bir necha dona — "Redmi 13 ×2" (chek nomi qisqa qoladi)
    productName: clean.length ? joinItemNames(clean.map((it) => it.productName)) : null,
    imeiBarcode: first?.imei1 || null,
    imei2: first?.imei2 || null,
    color: first?.color || null,
    storageGb: first?.storageGb || null,
  };
}

/**
 * Chek tannarxini tovarlarga bo'ladi (egasi, 18.11.2026: bitta chekda 2 ta har xil tovar bo'lsa narxlar to'g'ri taqsimlansin).
 * Og'irlik = tovar narxi × soni (operator taxminiy kiritadi — yig'indi tannarxga teng bo'lishi shart emas, faqat NISBAT ishlatiladi).
 *   • hamma tovarda narx bor  → narx nisbatida;
 *   • hech birida narx yo'q   → soni nisbatida (teng), `estimated = true`;
 *   • ba'zisida bor           → narxsiz tovarga kiritilganlarning o'rtacha dona narxi beriladi, `estimated = true`.
 * Bo'laklar yig'indisi aniq `totalCost` ga teng (qoldiq tiyin oxirgi tovarga).
 */
export function splitItemCosts(
  items: { price?: number | string | null; quantity?: number | string | null }[],
  totalCost: number
): { shares: number[]; estimated: boolean } {
  const rows = (items || []).map((it) => ({ price: Math.max(0, Number(it.price) || 0), qty: Math.max(1, Math.floor(Number(it.quantity) || 1)) }));
  if (!rows.length) return { shares: [], estimated: false };
  const priced = rows.filter((r) => r.price > 0);
  let weights: number[];
  let estimated = false;
  if (priced.length === rows.length) {
    weights = rows.map((r) => r.price * r.qty);
  } else if (!priced.length) {
    weights = rows.map((r) => r.qty);
    estimated = rows.length > 1;
  } else {
    const avg = priced.reduce((s, r) => s + r.price * r.qty, 0) / priced.reduce((s, r) => s + r.qty, 0);
    weights = rows.map((r) => (r.price > 0 ? r.price : avg) * r.qty);
    estimated = true;
  }
  return { shares: allocateProportional(totalCost, weights), estimated };
}

const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
/** Sana + soat:daqiqa, Asia/Tashkent (UTC+5): "DD.MM.YYYY HH:mm" */
export function formatTashkentDateTime(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  const t = new Date(d.getTime() + TASHKENT_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(t.getUTCDate())}.${p(t.getUTCMonth() + 1)}.${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
}
/** Asia/Tashkent bo'yicha kun chegaralari (UTC Date sifatida) — sana oralig'i filtrlari uchun */
export function tashkentDayRange(fromYmd?: string | null, toYmd?: string | null) {
  const start = fromYmd ? new Date(`${fromYmd}T00:00:00+05:00`) : undefined;
  const end = toYmd ? new Date(`${toYmd}T23:59:59.999+05:00`) : undefined;
  return {
    start: start && !isNaN(start.getTime()) ? start : undefined,
    end: end && !isNaN(end.getTime()) ? end : undefined,
  };
}

// ─────────────────────────── Daftar "Ha" qoidasi ───────────────────────────

/** Daftar "Ha" bo'ladigan do'konlar (normallashtirilgan nom ichida uchrasa) — faqat Imanum provayderi bilan */
const DAFTAR_STORE_KEYS = ['denov', 'денов', 'jizzax', 'jizzah', 'жиззах', 'джизак'];
// 'iman daftar' — jonli bazadagi provayder nomi (#3728, Denov): egasi 15.11.2026 — do'koni Denov/Jizzax deb yozilgan chek Daftar hisoblanadi
const DAFTAR_PROVIDER_KEYS = ['imani', 'imanum', 'imanu', 'иманум', 'имани', 'iman daftar'];

/**
 * Egasi qarori (14.11.2026): Daftar "Ha" FAQAT provayder Imanum (Imanium) VA do'kon Denov yoki Jizzax bo'lganda.
 * Boshqa har qanday holatda Daftar "Ha" bo'lmaydi — qo'lda belgilash ham e'tiborga olinmaydi.
 */
export function isDaftarDeal(storeName?: string | null, providerName?: string | null): boolean {
  const s = normalizeName(canonicalStoreName(storeName));
  const p = normalizeName(canonicalProviderName(providerName));
  return DAFTAR_PROVIDER_KEYS.some((k) => p.includes(k)) && DAFTAR_STORE_KEYS.some((k) => s.includes(k));
}

/**
 * Daftar cheki bosqichlari (egasi tasdiqlagan, 15.11.2026):
 *   CHEQUE — chek urildi (kompaniya o'z pulidan sarfladi; ilovada pul tushganini tekshirish kerak)
 *   MONEY  — pul tushdi (ilovada tekshirildi; endi shu limitga qurilma olish kerak)
 *   DEVICE — qurilma olindi (omborda; narxi qo'lda kiritiladi)
 *   SOLD   — sotildi (foyda/zarar ma'lum)
 */
export type DaftarStage = 'CHEQUE' | 'MONEY' | 'DEVICE' | 'SOLD';

export function daftarStage(status?: string | null): DaftarStage {
  if (status === 'MONEY_RECEIVED') return 'MONEY';
  if (status === 'IN_WAREHOUSE' || status === 'IN_TRANSIT') return 'DEVICE';
  if (status === 'SOLD' || status === 'PARTIAL_AMOUNT') return 'SOLD';
  return 'CHEQUE';
}

export interface DaftarDealRow {
  status?: string | null;
  withdrawnLimit: number;
  calculatedAmount: number;
  agentAmount: number;
  /** Kompaniya sarflagani = mijozga berilgan + agent ulushi */
  totalPurchaseCost: number;
  /** Olingan qurilma narxi (qo'lda kiritiladi; kiritilmagan bo'lsa 0) */
  devicePurchaseAmount: number;
  salePrice: number;
  receivedFromBuyer: number;
  debtRemainder: number;
}

/** Bitta daftar chekida kompaniya sarflagan pul */
export function daftarSpent(d: Pick<DaftarDealRow, 'totalPurchaseCost' | 'calculatedAmount' | 'agentAmount'>): number {
  return Number(d.totalPurchaseCost) || (Number(d.calculatedAmount) || 0) + (Number(d.agentAmount) || 0);
}

/** Daftar chekining foyda/zarari: faqat sotilgach = sotilgan narx − kompaniya sarflagani; sotilmagan bo'lsa null */
export function daftarDealResult(d: DaftarDealRow): number | null {
  if (daftarStage(d.status) !== 'SOLD' || !(Number(d.salePrice) > 0)) return null;
  return round2(Number(d.salePrice) - daftarSpent(d));
}

/**
 * Daftar (Denov / Jizzax) yig'masi — qoidalar egasidan (15.11.2026), taxminsiz:
 *   • qurilma narxi va sotuv narxi QO'LDA kiritiladi;
 *   • foyda/zarar = sotilgan narx − kompaniya sarflagani (mijozga berilgan + agent ulushi), faqat sotilgach;
 *   • har bir chek bo'yicha alohida qurilma olinadi: qurilma olinmagan chekning limiti — "tovar olish kerak";
 *   • qoldiqlar: limit qoldig'i, ombordagi tovar, xaridorlar qarzi, pul qoldig'i (tushgan − sarflangan).
 */
export function summarizeDaftar(deals: DaftarDealRow[]) {
  const out = {
    dealsCount: deals.length,
    limitTotal: 0,
    /** Kompaniya sarflagani (hamma cheklar) */
    spentTotal: 0,
    stages: { CHEQUE: 0, MONEY: 0, DEVICE: 0, SOLD: 0 } as Record<DaftarStage, number>,
    /** Qurilma olingan cheklar (omborda + sotilgan): soni va kiritilgan qurilma narxlari yig'indisi */
    bought: { count: 0, amount: 0, missingPrice: 0 },
    /** Sotilgan: soni, sotuv narxi, xaridordan tushgan pul */
    sold: { count: 0, salePrice: 0, received: 0, missingPrice: 0 },
    /** Foyda/zarar — faqat sotilgan cheklar bo'yicha */
    profit: 0,
    /** Tovar olish kerak: qurilma hali olinmagan cheklar (pul tushishini kutayotgan + pul tushgan) */
    needToBuy: { count: 0, limit: 0, awaitingMoneyCount: 0, awaitingMoneyLimit: 0, readyCount: 0, readyLimit: 0 },
    balances: {
      /** Daftardagi limit qoldig'i — hali qurilma olinmagan limit */
      limitLeft: 0,
      /** Ombordagi tovar — olingan, sotilmagan qurilmalar narxi */
      inStock: 0,
      inStockCount: 0,
      /** Xaridorlar qarzi */
      buyerDebt: 0,
      /** Pul qoldig'i = xaridorlardan tushgan pul − kompaniya sarflagani */
      cash: 0,
    },
  };
  for (const d of deals) {
    const limit = Number(d.withdrawnLimit) || 0;
    const spent = daftarSpent(d);
    const device = Number(d.devicePurchaseAmount) || 0;
    const stage = daftarStage(d.status);
    out.limitTotal += limit;
    out.spentTotal += spent;
    out.stages[stage] += 1;
    if (stage === 'CHEQUE' || stage === 'MONEY') {
      out.needToBuy.count += 1;
      out.needToBuy.limit += limit;
      if (stage === 'CHEQUE') {
        out.needToBuy.awaitingMoneyCount += 1;
        out.needToBuy.awaitingMoneyLimit += limit;
      } else {
        out.needToBuy.readyCount += 1;
        out.needToBuy.readyLimit += limit;
      }
      out.balances.limitLeft += limit;
    } else {
      out.bought.count += 1;
      out.bought.amount += device;
      if (!device) out.bought.missingPrice += 1;
    }
    if (stage === 'DEVICE') {
      out.balances.inStock += device;
      out.balances.inStockCount += 1;
    }
    if (stage === 'SOLD') {
      const sale = Number(d.salePrice) || 0;
      out.sold.count += 1;
      out.sold.salePrice += sale;
      out.sold.received += Number(d.receivedFromBuyer) || 0;
      if (!sale) out.sold.missingPrice += 1;
      out.profit += daftarDealResult(d) ?? 0;
      out.balances.buyerDebt += Math.max(0, Number(d.debtRemainder) || 0);
    }
  }
  out.balances.cash = out.sold.received - out.spentTotal;
  return out;
}

// ─────────────────────────── Agent foydasi hisoblanmaydigan agentliklar ───────────────────────────

/**
 * Egasi qarori (14.11.2026): Anvar agentlar ro'yxatida ALOHIDA qator bo'lib turadi, lekin uning cheklaridan agent foydasi
 * HECH KIMGA hisoblanmaydi (agentga ham, kompaniyaga ham qo'shilmaydi). Bitimdagi saqlangan agentAmount / tannarx o'zgarmaydi —
 * qoida faqat HISOBOTLARDA qo'llanadi (Agentlar sahifasi, agent foydasi yig'malari).
 */
export const NO_AGENT_COMMISSION_AGENCIES = ['Anvar'];

export function isNoCommissionAgency(agencyName?: string | null): boolean {
  const key = personNameKey(agencyName);
  return !!key && NO_AGENT_COMMISSION_AGENCIES.some((n) => personNameKey(n) === key);
}

/** Hisobotga kiradigan agent foydasi: foydasi hisoblanmaydigan agentlik (Anvar) uchun 0 */
export function reportAgentAmount(agentAmount: unknown, agencyName?: string | null): number {
  return isNoCommissionAgency(agencyName) ? 0 : Number(agentAmount) || 0;
}

// ─────────────────────────── Operator ulushi (agent foydasidan) ───────────────────────────

export interface OperatorShareRule {
  /** Qoida qaysi agentlik (jamoa) uchun */
  agency: string;
  /** Oddiy foiz: har bir bitimning YECHILGAN LIMITIDAN operatorga */
  basePct: number;
  /** Operatorning shu OYdagi yechilgan limiti `monthlyLimitThreshold` dan oshgan qismiga foiz */
  bonusPct: number;
  /** Oylik chegara; 0 — bonus yo'q (har doim basePct) */
  monthlyLimitThreshold: number;
  /**
   * Pog'onali qoida (shu oydan boshlab eski basePct/bonusPct o'rniga): operatorning OYLIK yechilgan limiti qaysi pog'onaga
   * yetsa, oyning BUTUN limitiga o'sha foiz + har oyga fiksa. Fiksa ulush summasiga QO'SHILMAYDI (alohida ko'rsatiladi).
   */
  tiered?: { fromMonth: string; fixedMonthly: number; tiers: { above: number; pct: number }[] };
}

/**
 * Egasi qarori (14.11.2026, aniqlashtirilgan): Jahongir jamoasi (16.11 dan Asadbek, Nazirbek, Davlatbek ham — pastda). Operatorga har bir bitimning YECHILGAN LIMITIDAN 0.5%
 * (Muyassar 155 900 000 → 779 500; agent foydasidan EMAS);
 * operatorning bir oydagi yechilgan limiti 500 000 000 dan oshsa — oshgan qismiga 0.7%.
 * Bu summa agent foydasidan AYRILMAYDI, faqat hisobotda ko'rsatiladi.
 */
export const OPERATOR_SHARE_RULES: OperatorShareRule[] = [
  {
    agency: 'Jahongir',
    basePct: 0.5,
    bonusPct: 0.7,
    monthlyLimitThreshold: 500_000_000,
    // Egasi (09.12.2026): dekabrdan FAQAT Jahongir agentligi — har operatorga fiksa 3 000 000; oylik yechilgan limit
    // 500 mln gacha 0.5%, 500 mln dan oshsa 0.7%, 600 mln dan oshsa 1% (butun oylik limitdan)
    tiered: {
      fromMonth: '2026-12',
      fixedMonthly: 3_000_000,
      tiers: [
        { above: 0, pct: 0.5 },
        { above: 500_000_000, pct: 0.7 },
        { above: 600_000_000, pct: 1 },
      ],
    },
  },
  // Egasi (16.11.2026): Asadbek 1%, Nazirbek 1%, Davlatbek 0.7% — yechilgan limitdan, BONUSSIZ; agent foydasidan ayrilmaydi, faqat ko'rsatiladi
  { agency: 'Asadbek', basePct: 1, bonusPct: 1, monthlyLimitThreshold: 0 },
  { agency: 'Nazirbek', basePct: 1, bonusPct: 1, monthlyLimitThreshold: 0 },
  { agency: 'Davlatbek', basePct: 0.7, bonusPct: 0.7, monthlyLimitThreshold: 0 },
];

export function operatorShareRuleFor(agencyName?: string | null): OperatorShareRule | null {
  const key = personNameKey(agencyName);
  if (!key) return null;
  return OPERATOR_SHARE_RULES.find((r) => personNameKey(r.agency) === key) || null;
}

/** Pog'onali qoidada oylik limitga mos foiz (chegaradan OSHSA keyingi pog'ona; aynan chegarada — pastki) */
export function operatorTierPct(rule: OperatorShareRule, monthLimit: number): number {
  let pct = rule.basePct;
  for (const t of rule.tiered?.tiers || []) if (t.above === 0 || monthLimit > t.above) pct = t.pct;
  return pct;
}

/** Shu oy uchun pog'onali qoida amal qiladimi (YYYY-MM) */
export function isTieredMonth(rule: OperatorShareRule, month: string): boolean {
  return !!rule.tiered && month >= rule.tiered.fromMonth;
}

/** Toshkent vaqti bo'yicha oy kaliti (YYYY-MM) */
export function tashkentMonthKey(date: Date): string {
  return new Date(date.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 7);
}

/**
 * Tasdiqlashda chek chiqimi DDS'ga qaysi sana bilan yoziladi (egasi, 08.12.2026: "chek 07.12 da urilgan,
 * 08.12 da tasdiqlangan — moliyada 08.12 da turibdi" — CHEK SANASI bilan turishi kerak).
 * Chek shu oyniki bo'lsa — chek sanasi; o'tgan oy cheki keyingi oyda tasdiqlansa — tasdiqlangan kun
 * (tekshiruvdagi/yopilgan oyga yozuv tushmasin).
 */
export function checkExpenseDate(dealDate: Date, now: Date = new Date()): Date {
  return tashkentMonthKey(dealDate) === tashkentMonthKey(now) && dealDate.getTime() <= now.getTime() ? dealDate : now;
}

/**
 * BITTA operatorning bitimlari bo'yicha ulushni bitimma-bitim hisoblaydi (id -> so'm, yaxlitlanmagan).
 * Bitimlar sana bo'yicha tartiblanadi; har oy uchun limit alohida yig'iladi. Chegarani kesib o'tgan bitim
 * ikkiga bo'linadi (limitning chegaragacha qismi basePct, oshgan qismi bonusPct).
 * Oyning to'liq bitimlari berilishi shart (aks holda chegara noto'g'ri sanaladi).
 */
export function calcOperatorShares(
  deals: { id: string; date: Date; withdrawnLimit: number; agentAmount: number }[],
  rule: OperatorShareRule
): Map<string, number> {
  const out = new Map<string, number>();
  const cumByMonth = new Map<string, number>();
  const sorted = [...deals].sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
  // Pog'onali oylar: foiz oyning JAMI limitidan aniqlanadi va oyning har bitimiga bir xil qo'llanadi
  const monthTotal = new Map<string, number>();
  for (const d of sorted) {
    const month = tashkentMonthKey(d.date);
    monthTotal.set(month, (monthTotal.get(month) || 0) + Math.max(0, d.withdrawnLimit));
  }
  for (const d of sorted) {
    const month = tashkentMonthKey(d.date);
    if (isTieredMonth(rule, month)) {
      out.set(d.id, (Math.max(0, d.withdrawnLimit) * operatorTierPct(rule, monthTotal.get(month) || 0)) / 100);
      continue;
    }
    const before = cumByMonth.get(month) || 0;
    const limit = Math.max(0, d.withdrawnLimit);
    cumByMonth.set(month, before + limit);
    // Chegara 0 — bonus yo'q: butun limit basePct bilan
    const below = rule.monthlyLimitThreshold > 0 ? Math.max(0, Math.min(limit, rule.monthlyLimitThreshold - before)) : limit;
    out.set(d.id, (below * rule.basePct + (limit - below) * rule.bonusPct) / 100);
  }
  return out;
}

export class CalculationService {
  // Yuqoridagi yagona qoidalarning statik ko'rinishi (CalculationService.xxx deb chaqirish uchun)
  static readonly TRUST_RATE = TRUST_RATE;
  static isTrustName = isTrustName;
  static isTrustDeal = isTrustDeal;
  static isQodirStore = isQodirStore;
  static isImanumProvider = isImanumProvider;
  static calcTrustDebt = calcTrustDebt;
  static calcTrustReceivable = calcTrustReceivable;
  static calcAgentCommission = calcAgentCommission;
  static calcCheckExpense = calcCheckExpense;
  static countsInTotals = countsInTotals;
  static initialApprovalStatus = initialApprovalStatus;
  static isRegistraturaAgency = isRegistraturaAgency;
  static balanceDelta = balanceDelta;
  static summarizeTrustLedger = summarizeTrustLedger;
  static summarizeLedger = summarizeLedger;
  static calcStoreDebt = calcStoreDebt;
  static calcStoreDebtParts = calcStoreDebtParts;
  static resolveCommission = resolveCommission;
  static calcExpectedProfit = calcExpectedProfit;
  static storeSettlementKind = storeSettlementKind;
  static normalizeDealItems = normalizeDealItems;
  static isDaftarDeal = isDaftarDeal;

  /**
   * Determine whether the deal is a "Daftar" provider
   */
  static isDaftarProvider(providerName: string): boolean {
    const p = (providerName || '').trim().toLowerCase();
    return p.includes('imani') || p.includes('imanum') || p.includes('imanu');
  }

  /**
   * Match dynamic agent rate X based on store, provider, and deal date
   */
  static getAgentRate(
    storeName: string,
    providerName: string,
    rules: CommissionRuleItem[],
    dealDate?: Date | string | null
  ): number {
    // Nomi tarixiy: bu KOMPANIYA ulushi (agentga diskontning shundan ortig'i qoladi). Qoidalar — resolveCommission.
    return resolveCommission(storeName, providerName, rules, dealDate).rate;
  }

  /**
   * Check if actual physical device is sold
   */
  static isActualDeviceSale(storeName: string, providerName: string): boolean {
    const s = (storeName || '').trim().toLowerCase();
    const p = (providerName || '').trim().toLowerCase();

    const allowedProviders = ['imanium', 'imanu', 'imanum', 'imaniom', 'alif offline', 'alif online'];
    const allowedStores = [
      'gorkiy', 'samarqand', 'chilonzor', 'angren', 'margulon',
      'media park angren', 'media park chilonzor', 'media park margulon', 'novza',
      'margilon', "marg'ilon", 'маргилон'
    ];

    const matchProv = allowedProviders.some((prov) => p.includes(prov));
    const matchStore = allowedStores.some((store) => s.includes(store));

    return matchProv && matchStore;
  }

  /**
   * Complete calculation for a deal record
   */
  static calculateDeal(input: DealCalculationInput, rules: CommissionRuleItem[] = []) {
    const limit = Number(input.customerLimit) || 0;
    const withdrawn = Number(input.withdrawnLimit) || 0;
    const calculated = Number(input.calculatedAmount) || 0;
    const sName = input.storeName || '';
    const pName = input.providerName || '';

    // Daftar "Ha" faqat Imanum + Denov/Jizzax (egasi qarori, 14.11.2026); isDaftarManual endi e'tiborga olinmaydi
    const isDaftar = isDaftarDeal(sName, pName);
    const purchaseDiscountPct = withdrawn > 0 ? (withdrawn - calculated) / withdrawn : 0;
    const commission = resolveCommission(sName, pName, rules, input.date, input.agencyName);
    const ruleRate = commission.rate;
    // TZ 13.12.2026: sxema (bitimdagi surat yoki qoidalardan) va agentlikning kelishilgan agent foizi
    const ext = rules as ProfitRules;
    const schemesLoaded = Array.isArray(ext.schemes);
    const scheme: ResolvedShareScheme | null =
      input.lockedScheme !== undefined ? input.lockedScheme : schemesLoaded ? resolveShareScheme(sName, pName, ext.schemes, input.date) : null;
    const hasOverride = input.agentPctOverride !== null && input.agentPctOverride !== undefined && isFinite(Number(input.agentPctOverride));
    const agreedAgentPct = hasOverride
      ? Number(input.agentPctOverride)
      : resolveAgentRate(input.agencyName, sName, pName, ext.agentRates || [], input.date);

    // Agent foydasi = limit × (diskont − kompaniya ulushi); diskont ulushdan kichik bo'lsa 0 (manfiy bo'lmaydi)
    const agentShare = Math.max(0, withdrawn * (purchaseDiscountPct - ruleRate));
    // Registratura cheki: agent yo'q — uning ulushi kompaniyada qoladi (foydaga qo'shiladi)
    const noAgent = isRegistraturaAgency(input.agencyName) || isNoAgentProvider(pName);
    // Egasi (09.12.2026): Jahongir agentligida dekabrdan agentning o'z ulushi ALOHIDA hisoblanmaydi — "agent foydasi" =
    // operator ulushi (yechilgan limit × pog'ona foizi), diskontning qolgani kompaniya foydasiga
    const opRule = noAgent ? null : operatorShareRuleFor(input.agencyName);
    const tiered = !!opRule && !!input.date && isTieredMonth(opRule, tashkentMonthKey(new Date(input.date)));
    const agentAmount = noAgent
      ? 0
      : agreedAgentPct !== null
        ? round2(withdrawn * agreedAgentPct)
        : tiered
          ? round2((withdrawn * (input.operatorSharePct ?? operatorTierPct(opRule!, 0))) / 100)
          : agentShare;
    // Kutilayotgan foyda (holatga bog'liq emas): limit − mijozga berilgan − agent − hamkor ulushi
    const legacyExpected = round2(
      calcExpectedProfit(withdrawn, purchaseDiscountPct, ruleRate, commission.profitRate) + (agentShare - agentAmount)
    );
    const totalPurchaseCost = agentAmount + calculated;
    const agentPct = withdrawn > 0 ? agentAmount / withdrawn : 0;
    const remainingLimit = limit - withdrawn;
    const differenceAmount = withdrawn - calculated;

    const isActual = this.isActualDeviceSale(sName, pName);

    // Status logic: if not explicitly set, determine from isActual
    let status = input.status;
    if (!status) {
      status = isActual ? DealStatus.PENDING : DealStatus.NEED_TO_BUY;
    }

    // Extra balances
    const extraDaftar = isDaftar ? withdrawn : 0;
    const sLower = sName.toLowerCase();
    const isQodir = isQodirStore(sName);
    const qodirDebt = isQodir ? calculated : 0;
    const qodirBalance = isQodir ? withdrawn * 0.05 : 0;
    const greenBazarBalance = sLower.includes('green bazar') ? withdrawn * (1 - 0.30) : 0;
    // Trust faqat aniq nom bo'yicha aniqlanadi (Trust, Trust 1) — substring emas
    const isTrust = isTrustDeal(sName, pName);
    const trustBalance = isTrust ? withdrawn * (1 - 0.012) : 0;
    const totalExtraBalance = extraDaftar + qodirBalance + greenBazarBalance + trustBalance;

    // Sales and profit calculations
    const salePrice = Number(input.salePrice) || 0;
    const receivedFromBuyer = Number(input.receivedFromBuyer) || 0;

    // TZ 13.12.2026: chek ulushi D va kutilgan foyda = D − mijozga − agent. Qodir aka (hamkor, endi ishlanmaydi) — eski usulda.
    // Sxemalar yuklanmagan chaqiriqda (eski testlar) va Qodir akada — eski formula.
    const soldWithPrice = status === DealStatus.SOLD && salePrice > 0;
    const share = calcShareAmount(scheme, withdrawn, { soldPrice: soldWithPrice ? salePrice : 0, daftarAmount: input.daftarShareAmount });
    const useShare = (schemesLoaded || input.lockedScheme !== undefined) && !isQodir;
    const expectedProfit = useShare ? round2(share.amount - calculated - agentAmount) : legacyExpected;

    // Trust bizga yechilgan limitning 16% ini qarzdor bo'ladi (Trust daftari)
    const trustDebtAmount = isTrust ? calcTrustDebt(withdrawn) : 0;

    // FOYDA (egasi qarori 14.11.2026):
    //   • sotilgan tovar         — sotuv narxi − tannarx (mijozga berilgan + agent foydasi);
    //   • daftar "Ha" — qurilma SOTILGUNCHA 0; sotilgach foyda/zarar = sotuv narxi − kompaniya sarflagani (egasi, 15.11.2026);
    //   • qolgan hamma bitim     — kutilayotgan foyda avtomatik (limit × kompaniya ulushi; hamkor do'konlarda o'z foizi).
    const profitDeferred = !useShare && isDaftar && !(status === DealStatus.SOLD && salePrice > 0);
    let profit = profitDeferred ? 0 : expectedProfit;
    let marginPct = withdrawn > 0 ? profit / withdrawn : 0;
    let debtRemainder = 0;

    if (status === DealStatus.SOLD) {
      if (salePrice > 0) {
        profit = salePrice - totalPurchaseCost;
        marginPct = profit / salePrice;
      }
      debtRemainder = salePrice - receivedFromBuyer;
    }

    let paymentStatus: PaymentStatus = PaymentStatus.PARTIAL;
    if (salePrice > 0) {
      if (receivedFromBuyer >= salePrice) {
        paymentStatus = PaymentStatus.PAID;
      } else if (receivedFromBuyer === 0) {
        paymentStatus = PaymentStatus.DEBT;
      } else {
        paymentStatus = PaymentStatus.PARTIAL;
      }
    }

    return {
      isDaftar,
      purchaseDiscountPct,
      agentAmount,
      totalPurchaseCost,
      agentPct,
      remainingLimit,
      differenceAmount,
      isActualDeviceSale: isActual,
      status,
      extraDaftar,
      qodirDebt,
      qodirBalance,
      greenBazarBalance,
      trustBalance,
      trustDebtAmount,
      isTrust,
      totalExtraBalance,
      companyRate: ruleRate,
      profitRate: commission.profitRate,
      expectedProfit,
      profitDeferred,
      // TZ 13.12.2026 — chekka yoziladigan sxema surati
      // Sxema surati: sotilgan chekda ham ASL sxema saqlanadi (omborga qaytsa o'sha sxema bilan hisoblanadi); D esa — sotuv narxi
      shareScheme: useShare ? (scheme ? scheme.kind : share.kind) : null,
      shareValue: useShare ? (scheme ? scheme.value : 0) : null,
      shareAmount: useShare ? share.amount : 0,
      shareEstimated: useShare ? share.estimated : false,
      shareCounterparty: useShare ? scheme?.counterparty || null : null,
      sharePayDays: useShare ? scheme?.payDays ?? null : null,
      lockedScheme: scheme,
      profit,
      marginPct,
      debtRemainder,
      paymentStatus,
    };
  }
}

/**
 * Sotilmagan (omborda turgan) bitimning foydasi va marjasi — calculateDeal'ning o'zi bilan, sotuv maydonlarisiz.
 * Sotuv omborga qaytarilganda ishlatiladi: foyda 0 emas (hamkor bonusi 5% + Trust 16%), PUT /api/deals/:id bergan qiymat bilan bir xil.
 */
export function calcUnsoldDealProfit(
  input: Omit<DealCalculationInput, 'salePrice' | 'receivedFromBuyer' | 'status'>,
  rules: CommissionRuleItem[] = []
): { profit: number; marginPct: number; shareAmount: number; shareEstimated: boolean } {
  const r = CalculationService.calculateDeal(
    { ...input, salePrice: 0, receivedFromBuyer: 0, status: DealStatus.IN_WAREHOUSE },
    rules
  );
  return { profit: r.profit, marginPct: r.marginPct, shareAmount: r.shareAmount, shareEstimated: r.shareEstimated };
}

// ───────────────────────── Ko'p tovarli sotuv (Sale) ─────────────────────────

/**
 * Xaridorga qaytariladigan pulni hisoblar bo'yicha taqsimlaydi.
 *   • `payments` — sotuvning barcha to'lovlari (manfiylari — avvalgi qaytarishlar), ENG YANGISI BIRINCHI;
 *   • pul eng yangi (musbat) to'lov tushgan hisobdan boshlab olinadi;
 *   • har bir hisobdan ko'pi bilan shu hisobga sof tushgan summa (Σ to'lovlar) — sof tushum manfiy bo'lmaydi.
 * Qaytgan bo'laklar yig'indisi `total` dan kam bo'lsa — to'lovlar yetarli emas (chaqiruvchi xato beradi).
 */
export function allocateRefundByAccount<A extends string>(
  total: number,
  payments: { account: A; amount: number }[]
): { account: A; amount: number }[] {
  const net = new Map<A, number>();
  for (const p of payments) net.set(p.account, (net.get(p.account) || 0) + (Number(p.amount) || 0));
  const out: { account: A; amount: number }[] = [];
  const used = new Set<A>();
  let remaining = Math.max(0, Number(total) || 0);
  for (const p of payments) {
    if (remaining <= 0) break;
    if (!(Number(p.amount) > 0) || used.has(p.account)) continue;
    used.add(p.account);
    const take = Math.min(remaining, Math.max(0, net.get(p.account) || 0));
    if (take <= 0) continue;
    out.push({ account: p.account, amount: take });
    remaining -= take;
  }
  return out;
}

/** Sotuv tushumi (sotuv paytidagi to'lov) DDS kategoriyasi */
export const SALE_INCOME_CATEGORY = 'Sotuv tushumi (Tovar sotildi)';
/** Sotuv qarzining keyingi to'lovi DDS kategoriyasi */
export const SALE_DEBT_PAYMENT_CATEGORY = 'Qarzdorlik qaytarilishi (Kassa kirim)';
/** Qisman qaytarishda xaridorga qaytarilgan pul DDS kategoriyasi (COGS — OPEX'ga tushmaydi) */
export const SALE_REFUND_CATEGORY = 'Sotuv qaytarilishi (Xaridorga qaytarildi)';

/**
 * Umumiy summani og'irliklarga mutanosib taqsimlaydi.
 *   • har bir ulush butun so'mgacha yaxlitlanadi, qoldiq OXIRGI (og'irligi musbat) elementga tushadi — yig'indi doim aynan `total`;
 *   • og'irliklar yig'indisi 0 bo'lsa — teng taqsimlanadi;
 *   • manfiy / noto'g'ri og'irlik 0 deb olinadi; hech bir ulush manfiy bo'lmaydi.
 */
export function allocateProportional(total: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const t = Math.max(0, Number(total) || 0);
  let w = weights.map((x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0));
  let sum = w.reduce((s, x) => s + x, 0);
  if (sum <= 0) {
    w = w.map(() => 1);
    sum = n;
  }
  // Qoldiq og'irligi musbat bo'lgan oxirgi elementga tushadi (0 og'irlikli elementga tiyin yozilmaydi)
  let last = n - 1;
  while (last > 0 && w[last] <= 0) last--;
  const out: number[] = new Array(n).fill(0);
  let remaining = t;
  for (let i = 0; i < n; i++) {
    if (i === last) continue;
    const share = Math.min(remaining, Math.round((t * w[i]) / sum));
    out[i] = share;
    remaining -= share;
  }
  out[last] = remaining;
  return out;
}

/**
 * Summani "shiftlar"ga (caps) mutanosib taqsimlaydi, lekin hech bir ulush o'z shiftidan oshmaydi
 * (masalan olingan pulni tovarlarning narx ulushlariga: tovarga narxidan ko'p pul yozilmaydi).
 * total shiftlar yig'indisidan katta bo'lsa — ortig'i oxirgi elementda qoladi.
 */
export function allocateCapped(total: number, caps: number[]): number[] {
  const c = caps.map((x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0));
  const out = allocateProportional(total, c);
  let excess = 0;
  for (let i = 0; i < out.length; i++) {
    if (out[i] > c[i]) {
      excess += out[i] - c[i];
      out[i] = c[i];
    }
  }
  for (let i = 0; i < out.length && excess > 0; i++) {
    const room = c[i] - out[i];
    if (room <= 0) continue;
    const add = Math.min(room, excess);
    out[i] += add;
    excess -= add;
  }
  if (excess > 0 && out.length) out[out.length - 1] += excess;
  return out;
}

/** To'lov holati: qarz qolmagan → PAID; qisman to'langan → PARTIAL; hech narsa to'lanmagan → DEBT */
export function salePaymentStatus(price: number, received: number): 'PAID' | 'PARTIAL' | 'DEBT' {
  const debt = (Number(price) || 0) - (Number(received) || 0);
  if (debt <= 0) return 'PAID';
  return (Number(received) || 0) > 0 ? 'PARTIAL' : 'DEBT';
}

/** Sotuv foydasi va marjasi: foyda = narx − tannarx; marja = foyda / narx */
export function calcSaleProfit(price: number, cost: number): { profit: number; marginPct: number } {
  const p = Number(price) || 0;
  const profit = p - (Number(cost) || 0);
  return { profit, marginPct: p > 0 ? profit / p : 0 };
}

export interface SaleShareInput {
  totalPrice: number;
  receivedAmount: number;
  /** Har bir bitimning tannarxi (totalPurchaseCost) — narx shu bo'yicha taqsimlanadi */
  costs: number[];
  /** Hisoblar bo'yicha sof olingan pul (to'lovlar − qaytarilganlar) */
  byAccount: { CASH: number; BANK_CARD: number; SETTLEMENT_ACCOUNT: number };
}

export interface SaleDealShare {
  priceShare: number;
  receivedShare: number;
  debtRemainder: number;
  profit: number;
  marginPct: number;
  paymentStatus: 'PAID' | 'PARTIAL' | 'DEBT';
  paidCashUzs: number;
  paidBank: number;
  paidTransfer: number;
}

/**
 * Sotuvning umumiy narxi va olingan pulini bitimlarga taqsimlaydi:
 *   narx — tannarxga mutanosib; olingan pul — narx ulushiga mutanosib; har bir bitimda
 *   olingan pul hisoblar (naqd / karta / hisob raqam) bo'yicha sotuvdagi nisbatda bo'linadi.
 */
export function calcSaleShares(input: SaleShareInput): SaleDealShare[] {
  const prices = allocateProportional(input.totalPrice, input.costs);
  const received = allocateCapped(Math.min(input.receivedAmount, input.totalPrice), prices);
  const acc = [input.byAccount.CASH, input.byAccount.BANK_CARD, input.byAccount.SETTLEMENT_ACCOUNT].map((x) =>
    Math.max(0, Number(x) || 0)
  );
  // Hisoblar bo'yicha ma'lumot yo'q bo'lsa (bo'lmasligi kerak) — hammasi naqdga yoziladi
  const accWeights = acc.some((x) => x > 0) ? acc : [1, 0, 0];
  return prices.map((priceShare, i) => {
    const receivedShare = received[i];
    const [paidCashUzs, paidBank, paidTransfer] = allocateProportional(receivedShare, accWeights);
    return {
      priceShare,
      receivedShare,
      debtRemainder: priceShare - receivedShare,
      ...calcSaleProfit(priceShare, input.costs[i]),
      paymentStatus: salePaymentStatus(priceShare, receivedShare),
      paidCashUzs,
      paidBank,
      paidTransfer,
    };
  });
}

// ─────────────────────────── Davrlar (oy) qoidalari — 01.12.2026 ───────────────────────────
// TZ 1-bosqich, 2-bo'lim: OPEN — oddiy ish; REVIEW ("Tekshiruvda") — shu oyga faqat moliyachi (CFO) va
// admin SABAB bilan yozadi/tuzatadi; CLOSED — hech kim. Operatsiya sanasi kiritilgan oydan oldingi oyda
// bo'lsa yozuv "Kechikib kiritilgan" belgisini oladi.
export type PeriodStatusName = 'OPEN' | 'REVIEW' | 'CLOSED';
export const PERIOD_REVIEW_ROLES = ['ADMIN', 'CFO'];
export const PERIOD_REASON_MIN = 5;
const UZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

/** "2026-11" → "2026-yil noyabr" */
export function monthLabelUz(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${y}-yil ${UZ_MONTHS[(m || 1) - 1] || ym}`;
}

/** "2026-12" → "2026-11"; "2026-01" → "2025-12" */
export function prevMonthKey(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** "YYYY-MM" → shu oyning Toshkent bo'yicha boshlanishi va oxiri */
export function monthRangeOf(ym: string): { start: Date; end: Date } {
  const [y, m] = ym.split('-').map(Number);
  const start = new Date(`${ym}-01T00:00:00+05:00`);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { start, end: new Date(new Date(`${next}-01T00:00:00+05:00`).getTime() - 1) };
}

/** Bazada yozuvi yo'q oyning holati: joriy/kelgusi — ochiq, o'tgan oy — tekshiruvda, undan oldingilari — yopilgan */
export function defaultPeriodStatus(ym: string, currentYm: string): PeriodStatusName {
  if (ym >= currentYm) return 'OPEN';
  return ym === prevMonthKey(currentYm) ? 'REVIEW' : 'CLOSED';
}

/** Operatsiya sanasi kiritilgan vaqtdan OLDINGI oyga tegishlimi */
export function isLateEntry(businessDate: Date, enteredAt: Date = new Date()): boolean {
  return tashkentMonthKey(businessDate) < tashkentMonthKey(enteredAt);
}

/** Shu holatdagi oyga yozish mumkinmi. null — mumkin; aks holda sabab (kod, matn, HTTP holati). */
export function periodWriteProblem(
  status: PeriodStatusName,
  ym: string,
  role: string | null | undefined,
  reason: string | null | undefined
): { code: 'PERIOD_CLOSED' | 'PERIOD_ROLE' | 'PERIOD_REASON'; message: string; status: number } | null {
  if (status === 'OPEN') return null;
  const label = monthLabelUz(ym);
  if (status === 'CLOSED') {
    return {
      code: 'PERIOD_CLOSED',
      status: 403,
      message: `${label} yopilgan — o'zgartirib bo'lmaydi. Xatoni joriy oyda "Tuzatish" yozuvi bilan tuzating`,
    };
  }
  if (!role || !PERIOD_REVIEW_ROLES.includes(role)) {
    return {
      code: 'PERIOD_ROLE',
      status: 403,
      message: `${label} tekshiruvda — bu oyga faqat moliyachi yoki admin (sabab bilan) yozadi`,
    };
  }
  if (String(reason || '').trim().length < PERIOD_REASON_MIN) {
    return {
      code: 'PERIOD_REASON',
      status: 400,
      message: `${label} tekshiruvda — sababini yozing (kamida ${PERIOD_REASON_MIN} belgi)`,
    };
  }
  return null;
}

// ─────────────────────────── "Sozlamalar" ma'lumotnomasi (TZ 0-bo'lim) — 01.12.2026 ───────────────────────────
// Barcha raqamli qoidalar (vaqtlar, muddatlar, radius) shu yerda standart qiymat bilan turadi va
// bazadagi AppSetting ("rule.<nom>") orqali admin tomonidan o'zgartiriladi. Kodga boshqa joyda yozilmaydi.
export const WORK_RULE_DEFAULTS = {
  attOpenFrom: '08:00', // "Keldim" shu vaqtdan ishlaydi
  attOnTimeUntil: '10:00', // shu vaqtgacha (shu daqiqa ham) — O'z vaqtida (100%)
  attLate50Until: '10:15', // shu vaqtgacha (shu daqiqa ham) — Kech (50%); keyin — Kech (0%)
  attAbsentAfter: '12:00', // shu vaqtgacha belgi bo'lmasa — Kelmadi
  attLeaveFrom: '20:00', // bundan oldin "Ketdim" (tasdiqlangan arizasiz) — Erta ketdi (0%)
  attNotifyAt: '10:05', // (eski qat'iy rejim) operatsion menejerga belgi qo'ymaganlar ro'yxati
  // Erkin ish vaqti (egasi, 19.12.2026): xodim shu oraliqda istalgan vaqtda keladi/ketadi, faqat ishlagan soat sanaladi;
  // kunlik norma — oy oxirida jami ishlagan soat bilan solishtiriladi (bir kun kam, ertasi ko'p — tenglashadi)
  attWindowFrom: '09:00', // shu vaqtdan oldingi vaqt hisoblanmaydi
  attWindowTo: '21:00', // "Ketdim" bosilmasa kun shu vaqtda yopiladi
  attDailyHours: '7', // kunlik norma, soat
  officeIps: '', // ofis IP-manzillari, vergul bilan
  officeLat: '', // ofis koordinatalari (zaxira: geolokatsiya)
  officeLng: '',
  officeRadiusM: '100',
  selfieKeepDays: '60',
  taskAcceptHours: '2', // yangi vazifa shu soat ichida qabul qilinmasa — eslatma
  taskCheckHours: '24', // beruvchi shu soat ichida tekshirmasa — operatsion menejerga o'tadi
  taskRemindMinutes: '60', // muddatdan shuncha daqiqa oldin eslatma
  dealGoodsDays: '3', // chek bo'yicha tovar shuncha kunda kelmasa — avto-vazifa
  dealStageMinutes: '30', // chek tasdiq kutishda shuncha daqiqadan ortiq tursa — avto-vazifa
  partnerPayDays: '', // hamkor bilan kelishilgan to'lov muddati, kun (bo'sh — nazorat o'chiq): eng eski qarz shundan oshsa — avto-vazifa
} as const;
export type WorkRuleKey = keyof typeof WORK_RULE_DEFAULTS;
export type WorkRules = Record<WorkRuleKey, string>;
export const WORK_RULE_KEYS = Object.keys(WORK_RULE_DEFAULTS) as WorkRuleKey[];
const TIME_RULES: WorkRuleKey[] = ['attOpenFrom', 'attOnTimeUntil', 'attLate50Until', 'attAbsentAfter', 'attLeaveFrom', 'attNotifyAt', 'attWindowFrom', 'attWindowTo'];
const NUMBER_RULES: WorkRuleKey[] = ['attDailyHours', 'officeRadiusM', 'selfieKeepDays', 'taskAcceptHours', 'taskCheckHours', 'taskRemindMinutes', 'dealGoodsDays', 'dealStageMinutes'];

/** Sozlama qiymatini tekshiradi: to'g'ri bo'lsa tozalangan qiymat, aks holda xato matni */
export function cleanWorkRule(key: WorkRuleKey, raw: unknown): { value: string } | { error: string } {
  const v = String(raw ?? '').trim();
  // Ixtiyoriy son: bo'sh — o'chiq
  if (key === 'partnerPayDays') {
    if (!v) return { value: '' };
    const n = Number(v);
    return Number.isInteger(n) && n > 0 && n <= 365 ? { value: String(n) } : { error: "Kun soni 1 dan 365 gacha butun son bo'lishi kerak (yoki bo'sh)" };
  }
  if (TIME_RULES.includes(key)) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? { value: v } : { error: 'Vaqt SS:DD ko\'rinishida bo\'lishi kerak (masalan 10:15)' };
  }
  if (NUMBER_RULES.includes(key)) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 && n <= 100000 ? { value: String(n) } : { error: "Musbat son bo'lishi kerak" };
  }
  if (key === 'officeLat' || key === 'officeLng') {
    if (!v) return { value: '' };
    const n = Number(v.replace(',', '.'));
    const max = key === 'officeLat' ? 90 : 180;
    return Number.isFinite(n) && Math.abs(n) <= max ? { value: String(n) } : { error: "Koordinata noto'g'ri" };
  }
  // officeIps: vergul/bo'sh joy bilan ajratilgan IPv4/IPv6 manzillar
  const ips = v.split(/[\s,;]+/).filter(Boolean);
  const bad = ips.find((ip) => !/^[0-9a-fA-F:.]{3,45}$/.test(ip));
  return bad ? { error: `IP manzil noto'g'ri: ${bad}` } : { value: ips.join(', ') };
}

/** "10:15" → 615 (daqiqa) */
export function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Lahzaning Toshkentdagi kuni va daqiqasi: { ymd: "2026-12-01", minutes: 615, weekday: 1…7 (1 = dushanba) } */
export function tashkentClock(date: Date = new Date()): { ymd: string; minutes: number; weekday: number } {
  const t = new Date(date.getTime() + 5 * 3600 * 1000);
  const wd = t.getUTCDay();
  return { ymd: t.toISOString().slice(0, 10), minutes: t.getUTCHours() * 60 + t.getUTCMinutes(), weekday: wd === 0 ? 7 : wd };
}

// ─────────────────────────── Davomat qoidalari (TZ 4-bo'lim) ───────────────────────────
export type WorkDayStatus = 'ON_TIME' | 'LATE_50' | 'LATE_0' | 'EARLY_LEAVE' | 'EXCUSED' | 'UNEXCUSED' | 'DAY_OFF';

/** "Keldim" vaqti → holat va kunlik ulush: 10:00 gacha — 100%; 10:01–10:15 — 50%; keyin — 0% */
export function checkInStatus(minutes: number, rules: WorkRules): { status: WorkDayStatus; share: number } {
  if (minutes <= hmToMinutes(rules.attOnTimeUntil)) return { status: 'ON_TIME', share: 100 };
  if (minutes <= hmToMinutes(rules.attLate50Until)) return { status: 'LATE_50', share: 50 };
  return { status: 'LATE_0', share: 0 };
}

/** "Ketdim" belgilanganda: belgilangan vaqtdan oldin va tasdiqlangan ariza yo'q — "Erta ketdi" (0%) */
export function checkOutStatus(
  current: { status: string; share: number | null },
  minutes: number,
  hasApprovedLeave: boolean,
  rules: WorkRules
): { status: string; share: number | null } {
  if (minutes >= hmToMinutes(rules.attLeaveFrom) || hasApprovedLeave) return current;
  return { status: 'EARLY_LEAVE', share: 0 };
}

/** Kunlik ulush: holat bo'yicha (qo'lda tuzatishda ishlatiladi). null — kun hisobga olinmaydi */
export function shareOfStatus(status: string): number | null {
  if (status === 'ON_TIME') return 100;
  if (status === 'LATE_50') return 50;
  if (status === 'LATE_0' || status === 'EARLY_LEAVE' || status === 'UNEXCUSED') return 0;
  return null; // EXCUSED, DAY_OFF
}

/**
 * Belgisi yo'q kun holati (bazaga yozilmaydi, ko'rsatish uchun):
 *   DAY_OFF — xodimning dam olish kuni; ABSENT — "Kelmadi" (ops Ruxsatli/Sababsiz tanlaydi);
 *   PENDING — bugun, hali belgi vaqti o'tmagan; NONE — kelajak yoki ishga qabuldan oldingi kun.
 */
export function unmarkedDayState(
  ymd: string,
  weekday: number,
  emp: { weeklyDayOff: number | null; hireYmd: string | null },
  now: { ymd: string; minutes: number },
  rules: WorkRules
): 'DAY_OFF' | 'ABSENT' | 'PENDING' | 'NONE' {
  if (ymd > now.ymd || (emp.hireYmd && ymd < emp.hireYmd)) return 'NONE';
  if (emp.weeklyDayOff && emp.weeklyDayOff === weekday) return 'DAY_OFF';
  if (ymd === now.ymd && now.minutes < hmToMinutes(rules.attAbsentAfter)) return 'PENDING';
  return 'ABSENT';
}

// ─────────────── Shaxsiy ish vaqti (egasi, 14.12.2026: call-markaz operatorlari grafigi) ───────────────
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesToHm = (m: number) => {
  const v = Math.max(0, Math.min(23 * 60 + 59, Math.round(m)));
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
};

/** Xodimning ish vaqti maydoni: "9:00" → "09:00"; bo'sh → null; noto'g'ri → xato matni */
export function cleanWorkTime(raw: unknown): { value: string | null } | { error: string } {
  const v = String(raw ?? '').trim().replace('.', ':');
  if (!v) return { value: null };
  const m = v.match(/^(\d{1,2}):(\d{2})$/);
  const hm = m ? `${m[1].padStart(2, '0')}:${m[2]}` : v;
  return HM_RE.test(hm) ? { value: hm } : { error: "Ish vaqti SS:DD ko'rinishida bo'lishi kerak (masalan 13:00)" };
}

/** Boshlanish va tugash vaqti birga to'g'rimi (tugash boshlanishdan keyin) */
export function workHoursProblem(start: string | null, end: string | null): string | null {
  if (start && end && hmToMinutes(end) <= hmToMinutes(start)) return 'Ish tugash vaqti boshlanishdan keyin bo\'lishi kerak';
  return null;
}

/**
 * Xodimning shaxsiy davomat qoidalari. Ish boshlanishi yozilgan bo'lsa, umumiy oraliqlar shu vaqtga suriladi:
 *   "O'z vaqtida" = boshlanish; "Kech (50%)" oralig'i, "Kelmadi" muddati va "Keldim" ochilishi — umumiy qoidadagi
 *   farq bilan (standart: +15 daqiqa, +2 soat, −2 soat). Ish tugashi yozilgan bo'lsa — "Ketdim" shu vaqtdan.
 *   Bo'sh maydon — Sozlamalardagi umumiy vaqt.
 */
export function rulesForEmployee(rules: WorkRules, emp: { workStart?: string | null; workEnd?: string | null } | null | undefined): WorkRules {
  const start = emp?.workStart && HM_RE.test(emp.workStart) ? emp.workStart : null;
  const end = emp?.workEnd && HM_RE.test(emp.workEnd) ? emp.workEnd : null;
  if (!start && !end) return rules;
  const out: WorkRules = { ...rules };
  if (start) {
    const base = hmToMinutes(rules.attOnTimeUntil);
    const s = hmToMinutes(start);
    out.attOnTimeUntil = start;
    out.attLate50Until = minutesToHm(s + (hmToMinutes(rules.attLate50Until) - base));
    out.attAbsentAfter = minutesToHm(s + (hmToMinutes(rules.attAbsentAfter) - base));
    out.attOpenFrom = minutesToHm(s - (base - hmToMinutes(rules.attOpenFrom)));
    out.attNotifyAt = minutesToHm(s + (hmToMinutes(rules.attNotifyAt) - base));
  }
  if (end) out.attLeaveFrom = end;
  return out;
}

/** Ikki nuqta orasidagi masofa, metr (haversine) */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Belgi qayerdan qo'yilgani (egasi, 23.12.2026: "bundan buyog'iga geolokatsiya bilan"): FAQAT telefon joylashuvi —
 * ofis nuqtasidan `officeRadiusM` ichida bo'lsa "GEO", aks holda null. Ofis IP endi qabul qilinmaydi (`ip` faqat jurnal uchun).
 */
export function attendancePlace(_ip: string, geo: { lat: number; lng: number } | null, rules: WorkRules): 'IP' | 'GEO' | null {
  const dist = officeDistance(geo, rules);
  return dist !== null && dist <= Number(rules.officeRadiusM) ? 'GEO' : null;
}

/** Joylashuvdan ofis nuqtasigacha masofa (metr); ofis koordinatalari sozlanmagan yoki joylashuv yo'q bo'lsa — null */
export function officeDistance(geo: { lat: number; lng: number } | null, rules: WorkRules): number | null {
  const lat = Number(rules.officeLat);
  const lng = Number(rules.officeLng);
  if (!geo || !rules.officeLat || !rules.officeLng || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return distanceMeters(lat, lng, geo.lat, geo.lng);
}

// ─────────────────────────── Hamkor qarzi muddati va agentlarga to'lov (TZ 2.3, 3.6) ───────────────────────────
/**
 * Daftardagi (DEBT / PAYMENT) yozuvlar bo'yicha ENG ESKI TO'LANMAGAN qarz sanasi: to'lovlar eng eski qarzdan
 * boshlab yopiladi (FIFO). Qarz qolmagan bo'lsa — null.
 */
export function oldestUnpaidDebtDate(entries: { type: string; amount: number; dateTime: Date }[]): Date | null {
  let paid = 0;
  for (const e of entries) if (e.type === 'PAYMENT') paid += Number(e.amount) || 0;
  const debts = entries.filter((e) => e.type === 'DEBT').sort((a, b) => a.dateTime.getTime() - b.dateTime.getTime());
  for (const d of debts) {
    const a = Number(d.amount) || 0;
    if (paid >= a - 0.005) paid -= a;
    else return d.dateTime;
  }
  return null;
}

/** Agentlarga to'lov DDS chiqimi shu kategoriya bilan yoziladi — yopish xulosasidagi "agentlarga qarz" shundan ayriladi */
export const AGENT_PAYOUT_CATEGORY = "Agentlarga to'lov";
export function isAgentPayoutCategory(categoryName: string | null | undefined): boolean {
  return /agent|агент/i.test(String(categoryName || ''));
}

/**
 * Kassa yangi oydan (egasi, 01.12.2026: "pul harakati yangi oydan, eski oy bilan aralashmasin").
 * Hisob qoldig'i = shu sanadagi boshlang'ich qoldiq (admin kiritadi, standart 0) + shu sanadan keyingi DDS yozuvlari.
 * Undan oldingi yozuvlar o'chirilmaydi — faqat o'z oyida ko'rinadi, joriy kassaga qo'shilmaydi.
 */
export const CASH_START_YMD = '2026-12-01';
export const cashOpeningKey = (account: string) => `cash_opening.${account}`;
/** Boshlang'ich qoldiq qiymati: 0 yoki undan katta son */
export function cleanCashOpening(raw: unknown): { value: number } | { error: string } {
  const n = Number(String(raw ?? '').replace(/\s/g, '').replace(',', '.') || 0);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000_000_000) return { error: "Boshlang'ich qoldiq 0 yoki undan katta son bo'lishi kerak" };
  return { value: Math.round(n * 100) / 100 };
}

/**
 * Ilovalar (egasi, 01.12.2026): Payme, Uzum, Uzum Bank, Birzum, Hamroh, Open orqali urilgan chekda TOVAR YO'Q — mahsulot
 * kiritilmaydi; yechilgan limit "Ilovalar qarzdorligi" hisobotida har bir ilova bo'yicha ALOHIDA yig'iladi
 * (ilovalar summasi bir-biriga qo'shilmaydi). Nom faqat aniq mos kelsa (masalan "Uzum Market" — ilova emas).
 */
export const APP_PROVIDERS = ['Payme', 'Uzum', 'Uzum Bank', 'Birzum', 'Hamroh', 'Open'] as const;
const APP_PROVIDER_ALIASES: Record<string, string> = {
  payme: 'Payme', 'пейми': 'Payme', 'payme nasiya': 'Payme',
  uzum: 'Uzum', 'узум': 'Uzum', 'uzum nasiya': 'Uzum',
  // Uzum Bank — ALOHIDA ilova (egasi, 01.12.2026: "Uzum bankni ham"); Uzum bilan summasi qo'shilmaydi
  'uzum bank': 'Uzum Bank', uzumbank: 'Uzum Bank', 'узум банк': 'Uzum Bank',
  birzum: 'Birzum', 'бирзум': 'Birzum',
  hamroh: 'Hamroh', 'хамрох': 'Hamroh', 'ҳамроҳ': 'Hamroh', xamrox: 'Hamroh', hamrox: 'Hamroh',
  open: 'Open', 'опен': 'Open',
};
/** Provayder ilovami — kanonik ilova nomi yoki null */
export function appProviderOf(providerName?: string | null): string | null {
  return APP_PROVIDER_ALIASES[normalizeName(providerName)] || null;
}
export function isAppProvider(providerName?: string | null): boolean {
  return appProviderOf(providerName) !== null;
}
/** Tovarsiz ilova cheki: provayder ilova VA chekda mahsulot yozilmagan (eski, tovarli ilova cheklari bunga kirmaydi) */
export function isNoGoodsAppDeal(providerName?: string | null, productName?: string | null): boolean {
  return isAppProvider(providerName) && !String(productName ?? '').trim();
}

export interface AppDebtRow { providerName?: string | null; withdrawnLimit: number | string | null }
/** Ilovalar bo'yicha yechilgan limit — har bir ilova ALOHIDA (5 ta ilova doim chiqadi, cheki bo'lmasa 0) */
export function summarizeAppDebts(rows: AppDebtRow[]): { app: string; count: number; withdrawnLimit: number }[] {
  const map = new Map<string, { app: string; count: number; withdrawnLimit: number }>();
  for (const a of APP_PROVIDERS) map.set(a, { app: a, count: 0, withdrawnLimit: 0 });
  for (const r of rows) {
    const app = appProviderOf(r.providerName);
    if (!app) continue;
    const g = map.get(app)!;
    g.count++;
    g.withdrawnLimit = Math.round((g.withdrawnLimit + (Number(r.withdrawnLimit) || 0)) * 100) / 100;
  }
  return [...map.values()];
}

/**
 * Ilova qarzi (egasi, 01.12.2026: "qarzni kamaytirishni ham qo'sh"): ilova bergan pul DDS'ga "Ilovadan tushum"
 * kategoriyasi bilan KIRIM bo'lib yoziladi (manba = ilova nomi) va shu ilova qarzidan ayriladi.
 * Qarz qoldig'i APP_DEBT_START_YMD dan beri hisoblanadi (yangi oydan — eski oy cheklari aralashmaydi).
 */
export const APP_PAYMENT_CATEGORY = 'Ilovadan tushum';
export const APP_DEBT_START_YMD = '2026-12-01';
export function appDebtBalance(limits: number[], payments: number[]): { debtTotal: number; paidTotal: number; debtLeft: number } {
  const sum = (a: number[]) => Math.round(a.reduce((s, v) => s + (Number(v) || 0), 0) * 100) / 100;
  const debtTotal = sum(limits);
  const paidTotal = sum(payments);
  return { debtTotal, paidTotal, debtLeft: Math.round((debtTotal - paidTotal) * 100) / 100 };
}

// ─────────────────────────── Kirim TZ (11.12.2026), 1-bosqich: kirim turlari va tekshiruvlar ───────────────────────────

export type CounterpartyGroup = 'BUYER' | 'PROVIDER' | 'DAFTAR' | 'LENDER' | 'DEBTOR' | 'OTHER';
export const COUNTERPARTY_GROUPS: CounterpartyGroup[] = ['BUYER', 'PROVIDER', 'DAFTAR', 'LENDER', 'DEBTOR', 'OTHER'];

export interface IncomeTypeDef {
  code: string;
  label: string;
  /** Bo'sh bo'lmasa — kichik tur majburiy */
  subtypes: string[];
  /** Qaysi guruh kontragentlari mos (bo'sh massiv — kontragent kerak emas) */
  groups: CounterpartyGroup[];
  /** P&L daromadiga kiradimi (TZ: faqat 1–4; "Boshqa" — moliyachi qarori, hozircha yo'q) */
  pnl: boolean;
  /** Izoh majburiy */
  needsComment?: boolean;
}

/** TZ "Типы прихода": 9 ta tur. "Tushum" / "noma'lum" degan tur YO'Q. */
export const INCOME_TYPES: IncomeTypeDef[] = [
  { code: 'SALE', label: "Sotilgan tovar to'lovi", subtypes: ['Telefonlar', 'Maishiy texnika', "Do'kon (chakana)"], groups: ['BUYER'], pnl: true },
  { code: 'PROVIDER_RETURN', label: 'Provayder qaytargan pul (%)', subtypes: ['Rebus', 'Uzum', 'Iman', 'Trust', 'Qodir aka', 'Green Bazar', 'Boshqa provayder'], groups: ['PROVIDER'], pnl: true },
  { code: 'CASH_FOR_GOODS', label: "Tovar o'rniga pul", subtypes: [], groups: ['PROVIDER'], pnl: true },
  { code: 'DAFTAR', label: 'Daftar', subtypes: ['Denov', 'Jizzax'], groups: ['DAFTAR'], pnl: true },
  { code: 'DEBT_REPAYMENT', label: 'Bizga qarz qaytarildi', subtypes: ["O'tgan oy tovar qarzi", 'Biz bergan qarz', 'Xodim avansi'], groups: ['DEBTOR', 'BUYER'], pnl: false },
  { code: 'LOAN', label: 'Biz olgan qarz', subtypes: [], groups: ['LENDER'], pnl: false },
  { code: 'INVESTMENT', label: 'Kapitalga investitsiya', subtypes: [], groups: ['LENDER'], pnl: false },
  { code: 'TRANSFER', label: "Ichki o'tkazma", subtypes: [], groups: [], pnl: false },
  { code: 'OTHER', label: 'Boshqa kirim', subtypes: ["Ortiqcha to'lov qaytdi", 'Bonus', 'Boshqa'], groups: COUNTERPARTY_GROUPS, pnl: false, needsComment: true },
];

export function incomeTypeOf(code: unknown): IncomeTypeDef | null {
  const c = String(code || '').trim().toUpperCase();
  return INCOME_TYPES.find((t) => t.code === c) || null;
}

export const DDS_CURRENCIES = ['UZS', 'USD'];
/** ESKIRGAN (12.12.2026): asos fayli endi faqat bank kartasiga kirimda so'raladi — incomeLink.proofRequired; bu qiymat ishlatilmaydi */
export const INCOME_PROOF_FROM = 10_000_000;

/** So'mdagi summa: UZS — o'zi; USD — summa × kurs (tiyinsiz yaxlitlanadi) */
export function incomeAmountUzs(currency: string, amountCurrency: number, rate?: number | null): number {
  if (String(currency).toUpperCase() !== 'USD') return round2(amountCurrency);
  return Math.round(amountCurrency * (Number(rate) || 0));
}

/**
 * Kirimni saqlashdan oldingi BLOK tekshiruvlar (TZ "Проверки": 1, 4, 5). Xato matni yoki null.
 * Bog'lash (sotuv/chek/qarz) — keyingi bosqich.
 */
export function incomeProblem(input: {
  incomeType?: string | null;
  incomeSubtype?: string | null;
  counterpartyGroup?: string | null;
  hasCounterparty: boolean;
  currency?: string | null;
  rate?: number | null;
  description?: string | null;
  /** Ro'yxatga qo'shimcha ruxsat etilgan kichik turlar (provayder to'lovida "... RB" do'konlari) */
  extraSubtypes?: string[];
}): string | null {
  const def = incomeTypeOf(input.incomeType);
  if (!def) return "Kirim turi tanlanmagan (\"Tushum\" yoki \"noma'lum\" deb saqlanmaydi)";
  if (def.subtypes.length) {
    // Egasi 14.12.2026: kichik tur bir nechta bo'lishi mumkin ("Rebus, Novza RB")
    const parts = splitSubtypes(input.incomeSubtype);
    const allowed = [...def.subtypes, ...(def.code === 'PROVIDER_RETURN' ? input.extraSubtypes || [] : [])];
    if (!parts.length || parts.some((p) => !allowed.includes(p))) return `"${def.label}" uchun kichik tur tanlanishi shart`;
    if (parts.includes('Rebus') && parts.some((p) => isRbStoreName(p) && !REBUS_STORES.includes(p))) {
      return `${parts.filter((p) => isRbStoreName(p) && !REBUS_STORES.includes(p)).join(', ')} — Rebus emas: alohida kirim qilib yozing`;
    }
  }
  if (def.groups.length) {
    if (!input.hasCounterparty) return 'Kontragent spravochnikdan tanlanishi shart (matn bilan yozilmaydi)';
    const g = String(input.counterpartyGroup || '') as CounterpartyGroup;
    if (!def.groups.includes(g)) {
      // TZ 5-tekshiruv: xaridor puli "qarz/investitsiya" bo'lib yozilmasin (va aksincha)
      return `Kontragent "${def.label}" turiga mos emas (guruh: ${COUNTERPARTY_GROUP_LABELS[g] || g})`;
    }
  }
  const currency = String(input.currency || 'UZS').toUpperCase();
  if (!DDS_CURRENCIES.includes(currency)) return "Valyuta noto'g'ri (UZS yoki USD)";
  if (currency === 'USD' && !(Number(input.rate) > 0)) return 'Dollardagi kirim kurssiz saqlanmaydi — kursni kiriting';
  if (def.needsComment && !(input.description || '').trim()) return `"${def.label}" uchun izoh majburiy`;
  return null;
}

export const COUNTERPARTY_GROUP_LABELS: Record<string, string> = {
  BUYER: 'Xaridor', PROVIDER: 'Provayder', DAFTAR: 'Daftar', LENDER: 'Qarz beruvchi / investor', DEBTOR: 'Bizga qarzdor', OTHER: 'Boshqa',
};

/** Kirim turi bo'yicha DDS kategoriyasi (eski daftar bog'lanishlari ishlashi uchun: Trust → Trust daftari, do'kon → do'kon daftari) */
export function incomeCategoryFor(def: IncomeTypeDef, subtype: string | null | undefined, hasStore: boolean): string {
  const parts = splitSubtypes(subtype);
  if (def.code === 'PROVIDER_RETURN') {
    if (parts.length === 1 && parts[0] === 'Trust') return TRUST_INCOME_CATEGORY;
    if (hasStore) return STORE_INCOME_CATEGORY;
  }
  // Bir nechta kichik tur tanlansa — kategoriya birinchisi bo'yicha (kategoriyalar ko'payib ketmasin)
  return parts.length ? `${def.label}: ${parts[0]}` : def.label;
}

/** "Rebus, Novza RB" → ['Rebus', 'Novza RB'] (bo'sh va takrorlar olib tashlanadi) */
export function splitSubtypes(s: string | null | undefined): string[] {
  return [...new Set(String(s || '').split(',').map((x) => x.trim()).filter(Boolean))];
}

/** "... RB" do'koni (Alif RB, Novza RB, Split RB ...) — provayder to'lovida kichik tur sifatida tanlanadi */
export function isRbStoreName(name: string | null | undefined): boolean {
  return /\bRB$/i.test(String(name || '').trim());
}

/**
 * Egasi 24.12.2026: Rebus to'laydigan do'konlar — kirim formasida "Rebus" tanlansa faqat shular chiqadi (yashirilgan yoki hali
 * ochilmagan do'kon ham). Payme RB Rebus EMAS — alohida Payme.
 */
export const REBUS_STORES = ['Iman', 'Novza RB', 'Alif RB', 'Split RB', 'Variant RB', 'Paylater RB'];

/** TZ "Справочники": boshlang'ich kontragentlar (jadval bo'sh bo'lsa bir marta yoziladi) */
export const COUNTERPARTY_SEED: { name: string; group: CounterpartyGroup }[] = [
  ...['Umirzoq', 'Izzat', 'Omon', 'Saloxiddin', 'Kochadan', 'Media park', "Do'kon (chakana)"].map((name) => ({ name, group: 'BUYER' as const })),
  ...['Rebus', 'Iman', 'Trust', 'Qodir aka', 'Green Bazar', 'Planet Phone', 'Uzum'].map((name) => ({ name, group: 'PROVIDER' as const })),
  ...['Daftar Denov', 'Daftar Jizzax'].map((name) => ({ name, group: 'DAFTAR' as const })),
  ...['Xasan', 'Anvar'].map((name) => ({ name, group: 'LENDER' as const })),
  ...['Jahongir', 'Xodimlar (avans)'].map((name) => ({ name, group: 'DEBTOR' as const })),
];

// ── Kunlik kassa yopish ──
// Kassir har kuni kechqurun har hisobdagi HAQIQIY qoldiqni kiritadi; tizim qoldig'i (shu Toshkent kuni oxiriga) bilan
// farq 0 bo'lsa kun yopiladi, aks holda yopilmaydi. Yopilgan kunga faqat ADMIN/CFO yozadi.

export const CASH_CLOSE_ACCOUNTS = ['CASH', 'BANK_CARD', 'SETTLEMENT_ACCOUNT'] as const;
export type CashCloseAccount = (typeof CASH_CLOSE_ACCOUNTS)[number];
export type CashCloseAmounts = Record<CashCloseAccount, number>;
/** Farq shu qiymatdan KICHIK bo'lsa (1 so'mdan kam) — mos deb olinadi (tiyin yaxlitlash) */
export const CASH_CLOSE_TOLERANCE = 1;
/** Yopilgan kunga yozish/o'chirish/storno qila oladigan rollar */
export const CASH_CLOSE_OVERRIDE_ROLES = ['ADMIN', 'CFO'];
export const canWriteClosedDay = (role: string | null | undefined) => CASH_CLOSE_OVERRIDE_ROLES.includes(String(role || ''));

const cashCloseRound = (n: number) => Math.round(n * 100) / 100;

/** Haqiqiy qoldiqlar: uchala hisob ham majburiy, har biri 0 yoki undan katta son */
export function cleanCashCloseFacts(raw: unknown): { facts: CashCloseAmounts } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Haqiqiy qoldiqlar kiritilmagan' };
  const src = raw as Record<string, unknown>;
  const facts = {} as CashCloseAmounts;
  for (const a of CASH_CLOSE_ACCOUNTS) {
    const v = src[a];
    if (v === undefined || v === null || v === '') return { error: `Haqiqiy qoldiq kiritilmagan: ${a}` };
    const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000_000_000) return { error: `Haqiqiy qoldiq 0 yoki undan katta son bo'lishi kerak: ${a}` };
    facts[a] = cashCloseRound(n);
  }
  return { facts };
}

/** Farq = haqiqiy − tizim (musbat — kassada ortiqcha, manfiy — kamomad) */
export function cashCloseDiff(system: Record<string, number>, facts: Record<string, number>): CashCloseAmounts {
  const diff = {} as CashCloseAmounts;
  for (const a of CASH_CLOSE_ACCOUNTS) diff[a] = cashCloseRound((Number(facts[a]) || 0) - (Number(system[a]) || 0));
  return diff;
}

/** Hamma hisobda farq 0 mi (1 so'mdan kam farq hisobga olinmaydi) */
export function cashCloseMatches(diff: Record<string, number>): boolean {
  return CASH_CLOSE_ACCOUNTS.every((a) => Math.abs(Number(diff[a]) || 0) < CASH_CLOSE_TOLERANCE);
}

/** "YYYY-MM-DD" haqiqiy kalendar kunimi */
export function isCashCloseYmd(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Kunni yopib bo'lmaslik sababi (yo'q bo'lsa null): noto'g'ri sana, kelajak kun, allaqachon yopilgan */
export function cashCloseProblem(ymd: unknown, todayYmd: string, alreadyClosed: boolean): { message: string; status: number; code: string } | null {
  if (!isCashCloseYmd(ymd)) return { message: "Sana noto'g'ri — YYYY-MM-DD ko'rinishida bo'lishi kerak", status: 400, code: 'DAY_INVALID' };
  if (ymd > todayYmd) return { message: "Kelajakdagi kunni yopib bo'lmaydi", status: 400, code: 'DAY_FUTURE' };
  if (alreadyClosed) return { message: 'Bu kun allaqachon yopilgan', status: 409, code: 'DAY_ALREADY_CLOSED' };
  return null;
}

// ════════════════════════════════════════════════════════════════════
//  TZ «прибыль по чекам, ожидаемые приходы и расходы» (13.12.2026)
//  Chek ulushi D — provayder sxemasi bo'yicha bizga qaytadigan summa; foyda = D − mijozga (K) − agent (A).
// ════════════════════════════════════════════════════════════════════

export type ShareSchemeKind = 'PERCENT' | 'MINUS' | 'GOODS' | 'DAFTAR';
export const SHARE_SCHEME_KINDS: ShareSchemeKind[] = ['PERCENT', 'MINUS', 'GOODS', 'DAFTAR'];

export interface ShareSchemeItem {
  storeName?: string | null;
  providerName?: string | null;
  kind: ShareSchemeKind | string;
  /** PERCENT: 0.87 = 87%; MINUS: 0.015 = 1,5% komissiya; GOODS/DAFTAR: e'tiborga olinmaydi */
  value: number;
  /** Kim to'laydi (kontragent nomi): Rebus, Iman, Trust ... GOODS — xaridor (bo'sh) */
  counterparty?: string | null;
  /** Kutish muddati (kun) — chek sanasi + shu kun: muddati o'tgan ulush */
  payDays?: number | null;
  validFrom?: Date | string | null;
  validTo?: Date | string | null;
  isActive?: boolean;
}

export interface AgentRateItem {
  agencyName: string;
  providerName?: string | null;
  storeName?: string | null;
  /** Agent foizi (ulush): 0.10 = 10% */
  pct: number;
  validFrom?: Date | string | null;
  validTo?: Date | string | null;
}

/** Komissiya qoidalari + chek sxemalari + agent foizlari (bitta yuklovchi beradi — hamma joyda bir xil hisob uchun) */
export type ProfitRules = CommissionRuleItem[] & { schemes?: ShareSchemeItem[]; agentRates?: AgentRateItem[] };

export interface ResolvedShareScheme {
  kind: ShareSchemeKind;
  value: number;
  counterparty: string | null;
  payDays: number | null;
}

/** Chekka bog'langan (surat) sxema — chek tahririda qoida o'zgargan bo'lsa ham eski sxema saqlanadi */
export type LockedShareScheme = ResolvedShareScheme;

const schemeKey = (v?: string | null) => normalizeName(v || '');

/**
 * Chek sanasida amal qilayotgan sxema. Mos kelishi: do'kon ko'rsatilgan bo'lsa — ANIQ teng, provayder — ANIQ teng
 * (kanonik nomlar). Ustuvorlik: do'kon+provayder → faqat provayder → faqat do'kon; teng bo'lsa kechroq boshlangan.
 */
export function resolveShareScheme(
  storeName: string | null | undefined,
  providerName: string | null | undefined,
  schemes: ShareSchemeItem[] = [],
  dealDate?: Date | string | null
): ResolvedShareScheme | null {
  const s = schemeKey(canonicalStoreName(storeName));
  const p = schemeKey(canonicalProviderName(providerName));
  const pRaw = schemeKey(providerName);
  const sRaw = schemeKey(storeName);
  const at = toTime(dealDate) ?? Date.now();
  let best: { score: number; from: number; item: ShareSchemeItem } | null = null;
  for (const it of schemes) {
    if (it.isActive === false) continue;
    if (!SHARE_SCHEME_KINDS.includes(it.kind as ShareSchemeKind)) continue;
    const rs = schemeKey(canonicalStoreName(it.storeName));
    const rp = schemeKey(canonicalProviderName(it.providerName));
    if (!rs && !rp) continue;
    if (rs && rs !== s && rs !== sRaw) continue;
    if (rp && rp !== p && rp !== pRaw) continue;
    const from = toTime(it.validFrom) ?? -Infinity;
    const until = toTime(it.validTo);
    if (from > at || (until !== null && at > until)) continue;
    const score = rs && rp ? 3 : rp ? 2 : 1;
    if (!best || score > best.score || (score === best.score && from > best.from)) best = { score, from, item: it };
  }
  if (!best) return null;
  return {
    kind: best.item.kind as ShareSchemeKind,
    value: Number(best.item.value) || 0,
    counterparty: best.item.counterparty || null,
    payDays: best.item.payDays ?? null,
  };
}

/**
 * Chek ulushi D. Sotilgan (narxi bor) chek — har doim sotuv narxi (xaridor to'laydi); qolganlari sxema bo'yicha:
 *   PERCENT → L × value;  MINUS → L × (1 − value);  GOODS (sotilmagan) → baho = L;  DAFTAR → taqsimlangan summa yoki baho = L.
 * Sxema yo'q — "limit − 0%" (D = L, baho emas).
 */
export function calcShareAmount(
  scheme: Pick<ResolvedShareScheme, 'kind' | 'value'> | null,
  withdrawn: number,
  opts: { soldPrice?: number | null; daftarAmount?: number | null } = {}
): { amount: number; estimated: boolean; kind: ShareSchemeKind } {
  const L = Number(withdrawn) || 0;
  const sold = Number(opts.soldPrice) || 0;
  if (sold > 0) return { amount: round2(sold), estimated: false, kind: 'GOODS' };
  if (!scheme) return { amount: round2(L), estimated: false, kind: 'MINUS' };
  const v = Number(scheme.value) || 0;
  switch (scheme.kind) {
    case 'PERCENT':
      return { amount: round2(L * v), estimated: false, kind: 'PERCENT' };
    case 'MINUS':
      return { amount: round2(L * (1 - v)), estimated: false, kind: 'MINUS' };
    case 'DAFTAR': {
      const d = opts.daftarAmount === null || opts.daftarAmount === undefined ? null : Number(opts.daftarAmount);
      return d === null || !isFinite(d) ? { amount: round2(L), estimated: true, kind: 'DAFTAR' } : { amount: round2(d), estimated: false, kind: 'DAFTAR' };
    }
    case 'GOODS':
    default:
      return { amount: round2(L), estimated: true, kind: 'GOODS' };
  }
}

/** Agentlikning kelishilgan agent foizi (provayder/do'kon bo'yicha; eng aniq va eng keyingi). Topilmasa — null */
export function resolveAgentRate(
  agencyName: string | null | undefined,
  storeName: string | null | undefined,
  providerName: string | null | undefined,
  rates: AgentRateItem[] = [],
  dealDate?: Date | string | null
): number | null {
  const a = schemeKey(canonicalAgencyName(agencyName));
  if (!a) return null;
  const s = schemeKey(canonicalStoreName(storeName));
  const p = schemeKey(canonicalProviderName(providerName));
  const pRaw = schemeKey(providerName);
  const at = toTime(dealDate) ?? Date.now();
  let best: { score: number; from: number; pct: number } | null = null;
  for (const r of rates) {
    if (schemeKey(canonicalAgencyName(r.agencyName)) !== a) continue;
    const rs = schemeKey(canonicalStoreName(r.storeName));
    const rp = schemeKey(canonicalProviderName(r.providerName));
    if (rs && rs !== s) continue;
    if (rp && rp !== p && rp !== pRaw) continue;
    const from = toTime(r.validFrom) ?? -Infinity;
    const to = toTime(r.validTo);
    if (from > at || (to !== null && at > to)) continue;
    const score = (rs ? 1 : 0) + (rp ? 2 : 0);
    if (!best || score > best.score || (score === best.score && from > best.from)) best = { score, from, pct: Number(r.pct) || 0 };
  }
  return best ? best.pct : null;
}

/** Pul holati: ulushni kutyapmiz → qisman → ulush keldi, agentga to'lanmagan → yopildi */
export type DealMoneyStatus = 'WAIT' | 'PARTIAL' | 'RECEIVED' | 'CLOSED';

/**
 * Chekning uchta foydasi va pul holati (TZ 2–3-bo'lim).
 *   kutilgan = D − K − A;  yalpi = kelgan ulush − K (ulush kelgach);  sof = kelgan ulush − K − agentga to'langan (yopilganda).
 * Yopilgan: ulush to'liq kelgan va agent ulushi to'liq to'langan — yoki moliyachi "farq bilan yopgan".
 */
export function dealMoneyView(input: {
  shareAmount: number;
  calculatedAmount: number;
  agentAmount: number;
  received: number;
  agentPaid: number;
  closedManually?: boolean;
}) {
  const D = Number(input.shareAmount) || 0;
  const K = Number(input.calculatedAmount) || 0;
  const A = Number(input.agentAmount) || 0;
  const received = round2(Number(input.received) || 0);
  const agentPaid = round2(Number(input.agentPaid) || 0);
  const shareLeft = round2(Math.max(0, D - received));
  const agentLeft = round2(Math.max(0, A - agentPaid));
  const expectedProfit = round2(D - K - A);
  const shareFull = D > 0 ? received >= D - 0.5 : received > 0;
  const agentFull = agentPaid >= A - 0.5;
  let status: DealMoneyStatus = received <= 0 ? 'WAIT' : shareFull ? 'RECEIVED' : 'PARTIAL';
  if ((shareFull && agentFull) || input.closedManually) status = 'CLOSED';
  const grossProfit = received > 0 ? round2(received - K) : null;
  const netProfit = status === 'CLOSED' ? round2(received - K - agentPaid) : null;
  return { shareAmount: round2(D), received, shareLeft, agentPaid, agentLeft, expectedProfit, grossProfit, netProfit, status, difference: round2(received - D) };
}

/** Marja (TZ): xarid = mijozga + agent; marja = (sotuv narxi − xarid) / sotuv narxi. Sotilmagan — baho (L) bilan */
export function dealMargin(input: { calculatedAmount: number; agentAmount: number; salePrice?: number | null; withdrawn: number }) {
  const buyout = round2((Number(input.calculatedAmount) || 0) + (Number(input.agentAmount) || 0));
  const sold = Number(input.salePrice) || 0;
  const price = sold > 0 ? round2(sold) : round2(Number(input.withdrawn) || 0);
  const sum = round2(price - buyout);
  const pct = price > 0 ? Math.round((sum / price) * 10000) / 100 : 0;
  return { buyout, price, estimated: !(sold > 0), sum, pct, level: pct < 0 ? 'RED' : pct < 5 ? 'YELLOW' : 'OK' };
}

/** Daftar summasini cheklarga yechilgan limitga mutanosib taqsimlaydi (oxirgisi yaxlitlash qoldig'ini oladi) */
export function allocateDaftarAmount(total: number, deals: { id: string; withdrawn: number }[]): { id: string; amount: number }[] {
  const sumL = deals.reduce((s, d) => s + (Number(d.withdrawn) || 0), 0);
  if (!(sumL > 0)) return deals.map((d) => ({ id: d.id, amount: 0 }));
  let left = round2(total);
  return deals.map((d, i) => {
    const a = i === deals.length - 1 ? left : round2((total * (Number(d.withdrawn) || 0)) / sumL);
    left = round2(left - a);
    return { id: d.id, amount: a };
  });
}

/** Ulush/agent to'lovini cheklarga taqsimlash: eng eski chek birinchi, har chekka ko'pi bilan qoldig'i. Ortgani — `rest` */
export function allocateOldestFirst(total: number, items: { id: string; left: number; date: Date | string }[]) {
  const sorted = [...items].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  let rest = round2(total);
  const out: { id: string; amount: number }[] = [];
  for (const it of sorted) {
    if (rest <= 0) break;
    const a = round2(Math.min(rest, Math.max(0, it.left)));
    if (a > 0) out.push({ id: it.id, amount: a });
    rest = round2(rest - a);
  }
  return { parts: out, rest };
}

/**
 * Umumiy summa bilan to'laydigan kontragentlar (egasi, 23.12.2026: "Uzum va Rebus kirimini cheklar bo'yicha qilmaslik kerak —
 * ma'lum summa kirim bo'ladi va qarzidan ayriladi, yoki ular oldindan to'laydi"). Formada shu usul ularda sukut bo'yicha.
 */
export const LUMP_PAYERS = ['rebus', 'uzum', 'uzum bank'];
export const isLumpPayer = (name: string | null | undefined): boolean => LUMP_PAYERS.includes(String(name || '').trim().toLowerCase());

// ─────────────── Provayder qarzi oyma-oy (TZ 24.12.2026) ───────────────

/** "2026-12" → oy chegaralari (Toshkent) */
export function monthRange(ym: string): { start: Date; end: Date } {
  const [y, m] = ym.split('-').map(Number);
  const next = nextMonthKey(ym);
  return { start: new Date(`${y}-${String(m).padStart(2, '0')}-01T00:00:00+05:00`), end: new Date(new Date(`${next}-01T00:00:00+05:00`).getTime() - 1) };
}
export function nextMonthKey(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
export const isMonthKey = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/**
 * To'lov davri (TZ 24.12.2026, 6-bo'lim): "2026-12" (oy) | "2026-12-01..2026-12-15" (sanalar) | "ALL" (barcha davrlar).
 * To'liq oy oralig'i oy kalitiga aylanadi. Noto'g'ri qiymat — null.
 */
export function normalizePayPeriod(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (s === 'ALL' || isMonthKey(s)) return s;
  const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(s);
  if (!m || m[1] > m[2]) return null;
  const real = (x: string) => !isNaN(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x;
  if (!real(m[1]) || !real(m[2])) return null;
  const ym = m[1].slice(0, 7);
  return m[1].endsWith('-01') && m[2] === tashkentYmd(monthRange(ym).end) ? ym : s;
}
/** Davr chegaralari (Toshkent); "ALL" — cheksiz */
export function payPeriodRange(key: string): { start: Date; end: Date } {
  if (key === 'ALL') return { start: new Date(0), end: new Date('2100-01-01T00:00:00+05:00') };
  if (!key.includes('..')) return monthRange(key);
  const [a, b] = key.split('..');
  return { start: new Date(`${a}T00:00:00+05:00`), end: new Date(`${b}T23:59:59.999+05:00`) };
}
export const inPayPeriod = (date: Date | string, key: string): boolean => {
  const { start, end } = payPeriodRange(key);
  const t = new Date(date).getTime();
  return t >= +start && t <= +end;
};

type SubtypeDeal = { storeName?: string | null; providerName?: string | null; payer?: string | null };
/**
 * To'lovda tanlangan kichik turlar (podvid) bo'yicha cheklar: "... RB" do'koni faqat o'zi tanlansa, boshqa chek — do'koni,
 * provayderi yoki to'lovchisi tanlansa kiradi. Kontragentning o'zi ("Rebus") boshqa nomlar bilan birga tanlansa — faqat o'sha nomlar;
 * yolg'iz o'zi tanlansa yoki taniqli nom bo'lmasa — hammasi.
 */
export function subtypeDealFilter(cpName: string, parts: string[], providerNames: string[]): (d: SubtypeDeal) => boolean {
  const key = (x: unknown) => String(x || '').trim().toLowerCase();
  const providers = new Set(providerNames.map(key));
  const known = new Set(parts.filter((p) => isRbStoreName(p) || providers.has(key(p))).map(key));
  known.delete(key(cpName));
  if (!known.size) return () => true;
  return (d) => (isRbStoreName(d.storeName) ? known.has(key(d.storeName)) : [d.storeName, d.providerName, d.payer].some((x) => known.has(key(x))));
}

/**
 * Bo'sh avanslar qaysi cheklarni yopadi: har avans faqat o'z davri (va `covers` — o'z kichik turlari) cheklarini, eng eskisidan.
 * Tor davr birinchi (oy → sanalar → barcha davrlar). `left` — chekda qolgan qarz, `rest` — davr bo'yicha ishlatilmagan avans.
 */
export function settleAdvances<D extends { id: string; date: Date | string; left: number } & SubtypeDeal>(
  deals: D[],
  advances: { id: string; ym: string; free: number; covers?: (d: SubtypeDeal) => boolean }[]
) {
  const left = new Map(deals.map((d) => [d.id, round2(Math.max(0, d.left))]));
  const rest = new Map<string, number>();
  const links: { ddsTransactionId: string; dealId: string; amount: number; fromYm: string }[] = [];
  const width = (k: string) => +payPeriodRange(k).end - +payPeriodRange(k).start;
  const rank = (k: string) => (isMonthKey(k) ? 0 : width(k));
  for (const a of [...advances].sort((x, y) => rank(x.ym) - rank(y.ym))) {
    const pool = deals.filter((d) => left.get(d.id)! > 0 && inPayPeriod(d.date, a.ym) && (!a.covers || a.covers(d)));
    const r = allocateOldestFirst(round2(Math.max(0, a.free)), pool.map((d) => ({ id: d.id, date: d.date, left: left.get(d.id)! })));
    for (const x of r.parts) {
      links.push({ ddsTransactionId: a.id, dealId: x.id, amount: x.amount, fromYm: a.ym });
      left.set(x.id, round2(left.get(x.id)! - x.amount));
    }
    if (r.rest > 0) rest.set(a.ym, round2((rest.get(a.ym) || 0) + r.rest));
  }
  return { left, rest, links };
}

/**
 * To'lov puli oylar bo'yicha: pul o'z oyiga (payMonth, bo'sh — to'lov sanasi oyi) tushadi; boshqa oyga faqat qo'lda
 * o'tkazma (carries) bilan ko'chadi; bog'lanish pulni `fromYm` oyidan (bo'sh — o'z oyidan) ishlatadi.
 */
export function paymentBuckets(t: {
  payMonth?: string | null;
  dateTime: Date | string;
  amount: number;
  links: { amount: number; fromYm?: string | null }[];
  carries: { fromYm: string; toYm: string; amount: number }[];
}): Map<string, { amount: number; free: number }> {
  const home = t.payMonth || tashkentMonthKey(new Date(t.dateTime));
  const out = new Map<string, { amount: number; free: number }>();
  const add = (ym: string, amount: number, free: number) => {
    const b = out.get(ym) || { amount: 0, free: 0 };
    out.set(ym, { amount: round2(b.amount + amount), free: round2(b.free + free) });
  };
  add(home, t.amount, t.amount);
  for (const c of t.carries) {
    add(c.fromYm, -c.amount, -c.amount);
    add(c.toYm, c.amount, c.amount);
  }
  for (const l of t.links) add(l.fromYm || home, 0, -l.amount);
  return out;
}

/** Bitta oy: to'lovlar (berilgan tartibda) shu oy cheklarini eng eskisidan yopadi. `pool` — to'lov yopa oladigan cheklar */
export function distributeMonth(
  payments: { id: string; amount: number; pool: Set<string> }[],
  deals: { id: string; left: number; date: Date | string }[]
) {
  const left = new Map(deals.map((d) => [d.id, d.left]));
  const links: { ddsTransactionId: string; dealId: string; amount: number }[] = [];
  let rest = 0;
  for (const p of payments) {
    const r = allocateOldestFirst(p.amount, deals.filter((d) => p.pool.has(d.id)).map((d) => ({ ...d, left: left.get(d.id)! })));
    for (const x of r.parts) {
      links.push({ ddsTransactionId: p.id, dealId: x.id, amount: x.amount });
      left.set(x.id, round2(left.get(x.id)! - x.amount));
    }
    rest = round2(rest + r.rest);
  }
  return { links, rest };
}

/**
 * Oylar jadvali: berishi kerak / to'langan / avans / qarz. Bo'sh avans faqat o'z davri qarzidan ayriladi (keyingi oyga
 * O'TMAYDI), shuning uchun har qatorda: berishi kerak − to'langan = qarz. Oydan boshqa davr avansi — alohida qator.
 * `within` — faqat shu davr, `outside` — shu davrdan tashqari, `keep` — faqat shu cheklar (avans hamma chek bo'yicha hisoblanadi).
 */
export function providerMonthRows<D extends { date: Date | string; expected: number; left: number } & SubtypeDeal>(
  deals: D[],
  advances: { ym: string; free: number; covers?: (d: SubtypeDeal) => boolean }[],
  opts: { within?: string | null; outside?: string | null; keep?: (d: D) => boolean } = {}
) {
  const list = deals.map((d, i) => ({ ...d, id: String(i) }));
  const s = settleAdvances(list, advances.map((a) => ({ ...a, id: '' })));
  const inside = (k: string, period: string) => +payPeriodRange(k).start >= +payPeriodRange(period).start && +payPeriodRange(k).end <= +payPeriodRange(period).end;
  const map = new Map<string, { count: number; expected: number; debt: number; free: number }>();
  const at = (ym: string) => {
    if (!map.has(ym)) map.set(ym, { count: 0, expected: 0, debt: 0, free: 0 });
    return map.get(ym)!;
  };
  for (const d of list) {
    if (opts.within && !inPayPeriod(d.date, opts.within)) continue;
    if (opts.outside && inPayPeriod(d.date, opts.outside)) continue;
    if (opts.keep && !opts.keep(d)) continue;
    const r = at(tashkentMonthKey(new Date(d.date)));
    r.count++;
    r.expected += d.expected;
    r.debt += s.left.get(d.id)!;
  }
  for (const [k, free] of s.rest) {
    if (opts.within && !inside(k, opts.within)) continue;
    if (opts.outside && inside(k, opts.outside)) continue;
    at(k).free += free;
  }
  const rows = [...map.entries()]
    .sort(([a], [b]) => Number(!isMonthKey(a)) - Number(!isMonthKey(b)) || (a < b ? -1 : 1))
    .map(([ym, r]) => ({ ym, count: r.count, expected: round2(r.expected), paid: round2(r.expected - r.debt), advance: round2(r.free), debt: round2(r.debt) }));
  const sum = (k: 'count' | 'expected' | 'paid' | 'advance' | 'debt') => round2(rows.reduce((a, r) => a + r[k], 0));
  return { rows, totals: { count: sum('count'), expected: sum('expected'), paid: sum('paid'), advance: sum('advance'), debt: sum('debt') } };
}

/**
 * Kontragent foizi sana oralig'ida ("16.12 dan Rebus — 85%"): shu kontragentning har foizli sxemasidan (PERCENT/MINUS)
 * shu davr uchun nusxa yasaladi va ro'yxat BOSHIGA qo'yiladi — resolveShareScheme teng holatda birinchisini oladi.
 */
export function withCounterpartyRates(
  schemes: ShareSchemeItem[],
  rates: { counterparty: string; pct: number; validFrom?: Date | string | null; validTo?: Date | string | null }[]
): ShareSchemeItem[] {
  if (!rates.length) return schemes;
  const start = (v?: Date | string | null) => toTime(v) ?? -Infinity;
  const derived: ShareSchemeItem[] = [];
  for (const r of [...rates].sort((a, b) => (start(a.validFrom) === start(b.validFrom) ? 0 : start(b.validFrom) > start(a.validFrom) ? 1 : -1))) {
    for (const s of schemes) {
      if (s.kind !== 'PERCENT' && s.kind !== 'MINUS') continue;
      if (schemeKey(s.counterparty) !== schemeKey(r.counterparty)) continue;
      const until = [toTime(s.validTo), toTime(r.validTo)].filter((x): x is number => x !== null);
      derived.push({
        ...s,
        kind: 'PERCENT',
        value: r.pct,
        validFrom: start(s.validFrom) > start(r.validFrom) ? s.validFrom : r.validFrom ?? null,
        validTo: until.length ? new Date(Math.min(...until)) : null,
      });
    }
  }
  return [...derived, ...schemes];
}

/** O'xshash ismlar (TZ 13.12.2026: "Umirzoq", "umirzoq", "Umarzoq" — xaridor takrorlanmasin): kalit teng, biri ikkinchisini o'z ichiga oladi yoki 2 harfdan kam farq */
export function similarNames<T extends { name: string }>(name: string, list: T[]): T[] {
  const k = personNameKey(name).replace(/[^a-z0-9]/g, '');
  if (!k) return [];
  const lev = (a: string, b: string) => {
    const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = dp[j];
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return dp[b.length];
  };
  return list.filter((it) => {
    const o = personNameKey(it.name).replace(/[^a-z0-9]/g, '');
    if (!o) return false;
    if (o === k) return true;
    if (Math.min(o.length, k.length) >= 4 && (o.includes(k) || k.includes(o))) return true;
    return Math.min(o.length, k.length) >= 4 && lev(o, k) <= (Math.max(o.length, k.length) >= 7 ? 2 : 1);
  });
}

// ─────────────────────────── TZ Meta Ads (15.12.2026): reklama → lid → chek, agentlar bo'yicha ───────────────────────────
/** Lid holatlari (TZ jadvali). DEAL_CREATED, SUCCESS, PROVIDER_REFUSED — chek bo'yicha avtomatik */
export const AD_LEAD_STATUSES = ['NEW', 'NO_ANSWER', 'QUALIFIED', 'CLIENT_REFUSED', 'PROVIDER_REFUSED', 'DUPLICATE', 'DEAL_CREATED', 'SUCCESS'] as const;
export type AdLeadStatus = (typeof AD_LEAD_STATUSES)[number];
/** Agent qo'lda qo'yadigan holatlar */
export const AD_LEAD_MANUAL_STATUSES: AdLeadStatus[] = ['NEW', 'NO_ANSWER', 'QUALIFIED', 'CLIENT_REFUSED', 'DUPLICATE'];
/** Sabab majburiy holatlar */
export const AD_LEAD_REASON_STATUSES: AdLeadStatus[] = ['CLIENT_REFUSED', 'PROVIDER_REFUSED'];
export const AD_CLIENT_SOURCES = ['META', 'OWN', 'REFERRAL', 'OTHER'] as const;
export const META_SPLIT_MODES = ['NONE', 'LEADS', 'EQUAL', 'MANUAL'] as const;

export const META_DEFAULTS = {
  agencyName: 'Jahongir',
  linkWindowDays: 30,
  duplicateDays: 30,
  cplThresholdUzs: 0,
  graphVersion: 'v21.0',
};

/** Lid telefoni: "998XXXXXXXXX" (TZ). Noto'g'ri bo'lsa null */
export function normalizeLeadPhone(value: unknown): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('998')) return digits;
  if (digits.length === 9) return `998${digits}`;
  if (digits.length === 10 && digits.startsWith('8')) return `998${digits.slice(1)}`;
  return null;
}

/** Lahzaning Toshkentdagi kuni "YYYY-MM-DD" */
export function tashkentYmd(date: Date | string): string {
  return tashkentClock(new Date(date)).ymd;
}

/** "YYYY-MM-DD" ga n kun qo'shadi */
export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Reklama nomidan agentni topish (TZ: ad → adset → kampaniya nomi; "JAH_Iroda_iPhone17_1412").
 * Nom so'zlarga bo'linadi (_ - . bo'shliq), har so'z personNameKey bilan agent ismining birinchi so'ziga yoki to'liq ismiga solishtiriladi.
 * synonyms: { "Ирода": "Iroda" } — qo'shimcha (kalit va qiymat personNameKey bilan solishtiriladi).
 * Bir nomda ikki xil agent topilsa — bu nom bo'yicha aniqlanmaydi (keyingi nomga o'tiladi).
 */
export function matchAgentByName(
  names: (string | null | undefined)[],
  agents: { id: string; name: string; priority?: number }[],
  synonyms: Record<string, string> = {}
): string | null {
  // Bir agentlikda bir odam ikki yozuv bo'lishi mumkin ("Gulnur" va "Гулнур") — ustunligi (priority) katta yozuv tanlanadi;
  // teng bo'lsa — aniqlanmaydi
  const keyToAgent = new Map<string, string>();
  const keyPrio = new Map<string, number>();
  const ambiguous = new Set<string>();
  const prioOf = new Map(agents.map((a) => [a.id, a.priority ?? 0]));
  const put = (k: string, id: string) => {
    if (!k) return;
    const pr = prioOf.get(id) ?? 0;
    if (!keyToAgent.has(k)) {
      keyToAgent.set(k, id);
      keyPrio.set(k, pr);
    } else if (keyToAgent.get(k) !== id) {
      const cur = keyPrio.get(k) ?? 0;
      if (pr > cur) {
        keyToAgent.set(k, id);
        keyPrio.set(k, pr);
        ambiguous.delete(k);
      } else if (pr === cur) ambiguous.add(k);
    }
  };
  for (const a of agents) {
    const full = personNameKey(a.name);
    put(full.replace(/\s/g, ''), a.id);
    put(full.split(' ')[0] || '', a.id);
  }
  for (const [alias, target] of Object.entries(synonyms)) {
    const tk = personNameKey(target).replace(/\s/g, '');
    const id = keyToAgent.get(tk) || keyToAgent.get(personNameKey(target).split(' ')[0] || '');
    if (id) put(personNameKey(alias).replace(/\s/g, ''), id);
  }
  for (const n of names) {
    if (!n) continue;
    const tokens = String(n).split(/[_\-.\s|/,]+/).map((t) => personNameKey(t).replace(/\s/g, '')).filter(Boolean);
    const found = new Set<string>();
    for (const t of tokens) if (keyToAgent.has(t) && !ambiguous.has(t)) found.add(keyToAgent.get(t)!);
    if (found.size === 1) return [...found][0];
  }
  return null;
}

/**
 * Umumiy reklama xarajatini agentlarga bo'lish (TZ): LEADS — shu kungi lidlar soniga mutanosib (lid bo'lmasa — teng),
 * EQUAL — teng, MANUAL — foizlar (yig'indisi 100 ga normallashtiriladi). Oxirgi agent yaxlitlash qoldig'ini oladi —
 * jami har doim xarajatga teng (hech narsa yo'qolmaydi, ikki marta sanalmaydi).
 */
export function splitSpend(
  amount: number,
  mode: string,
  agentIds: string[],
  opts: { leads?: Record<string, number>; shares?: Record<string, number> } = {}
): { agentId: string; amount: number }[] {
  const ids = [...new Set(agentIds.filter(Boolean))];
  if (!ids.length) return [];
  let weights = ids.map(() => 1);
  if (mode === 'LEADS') {
    const w = ids.map((id) => Math.max(0, Number(opts.leads?.[id]) || 0));
    if (w.some((x) => x > 0)) weights = w;
  } else if (mode === 'MANUAL') {
    const w = ids.map((id) => Math.max(0, Number(opts.shares?.[id]) || 0));
    if (w.some((x) => x > 0)) weights = w;
  }
  const sum = weights.reduce((s, x) => s + x, 0);
  let left = round2(amount);
  const out: { agentId: string; amount: number }[] = [];
  ids.forEach((id, i) => {
    const a = i === ids.length - 1 ? left : round2((amount * weights[i]) / sum);
    left = round2(left - a);
    out.push({ agentId: id, amount: a });
  });
  return out;
}

/** Meta insights "actions" ichidan lidlar soni: lead → leadgen_grouped → onsite lead → xabar boshlangan suhbatlar */
export function metaLeadCount(actions: { action_type?: string; value?: string | number }[] | null | undefined): number {
  if (!Array.isArray(actions)) return 0;
  const get = (t: string) => {
    const a = actions.find((x) => x.action_type === t);
    return a ? Math.round(Number(a.value) || 0) : null;
  };
  for (const t of ['lead', 'leadgen_grouped', 'onsite_conversion.lead_grouped', 'onsite_conversion.messaging_conversation_started_7d']) {
    const v = get(t);
    if (v != null) return v;
  }
  return 0;
}

/**
 * Chek uchun lid tanlash (TZ): telefon mos (chekning 1/2-telefoni = lid telefoni), chek sanasi lid kunidan oldin emas va
 * `windowDays` kundan keyin emas; bir nechta mos lid bo'lsa — chekdan oldingi ENG OXIRGI lid.
 */
export function pickLeadForDeal(
  leads: { id: string; phone: string | null; leadAt: Date | string }[],
  deal: { phones: (string | null | undefined)[]; date: Date | string },
  windowDays: number = META_DEFAULTS.linkWindowDays
): string | null {
  const phones = new Set(deal.phones.map((p) => normalizeLeadPhone(p)).filter(Boolean) as string[]);
  if (!phones.size) return null;
  const dealYmd = tashkentYmd(deal.date);
  let best: { id: string; at: number } | null = null;
  for (const l of leads) {
    if (!l.phone || !phones.has(l.phone)) continue;
    const leadYmd = tashkentYmd(l.leadAt);
    if (dealYmd < leadYmd || dealYmd > addDaysYmd(leadYmd, windowDays)) continue;
    const at = new Date(l.leadAt).getTime();
    if (!best || at > best.at) best = { id: l.id, at };
  }
  return best ? best.id : null;
}

/**
 * "Muvaffaqiyatli mijoz" (TZ voronka 7-qadam): tasdiqlangan chek va tovar sotilgan / pul tushgan (SOLD, MONEY_RECEIVED);
 * Rebus / Iman cheklari — tasdiqlangan bo'lsa yetarli.
 */
export function isAdSuccessDeal(d: { approvalStatus?: string | null; status?: string | null; providerName?: string | null; storeName?: string | null }): boolean {
  if (d.approvalStatus !== 'APPROVED') return false;
  if (d.status === 'SOLD' || d.status === 'MONEY_RECEIVED') return true;
  const names = `${d.providerName || ''} ${d.storeName || ''}`.toLowerCase();
  return /rebus|iman/.test(names);
}

/** Chek bo'yicha lidning avtomatik holati (chek yo'q — null: qo'lda qo'yilgan holat qoladi) */
export function autoLeadStatus(deal: { approvalStatus?: string | null; status?: string | null; providerName?: string | null; storeName?: string | null } | null): AdLeadStatus | null {
  if (!deal) return null;
  if (deal.approvalStatus === 'REJECTED') return 'PROVIDER_REFUSED';
  if (isAdSuccessDeal(deal)) return 'SUCCESS';
  return 'DEAL_CREATED';
}

/** Lid holatini qo'lda o'zgartirish qoidasi: xato matni yoki null */
export function adLeadStatusProblem(next: string, reason: string | null | undefined, hasDeal: boolean): string | null {
  if (!(AD_LEAD_STATUSES as readonly string[]).includes(next)) return "Noma'lum holat";
  if (hasDeal) return "Lid chekka bog'langan — holati chek bo'yicha avtomatik o'zgaradi";
  if (!AD_LEAD_MANUAL_STATUSES.includes(next as AdLeadStatus) && next !== 'PROVIDER_REFUSED') return 'Bu holat avtomatik qo\'yiladi';
  if (AD_LEAD_REASON_STATUSES.includes(next as AdLeadStatus) && String(reason || '').trim().length < 3) return 'Rad etish sababi majburiy';
  return null;
}

export interface AdFunnelCounts {
  spend: number; // so'mda (Р)
  impressions: number;
  reach: number;
  clicks: number;
  /** Meta o'zi sanagan lid/yozishmalar (Direct: boshlangan suhbatlar) — CRM lididan alohida */
  metaLeads?: number;
  leads: number;
  qualified: number;
  applications: number;
  approved: number;
  success: number;
  profitReceived: number;
  withdrawn: number; // muvaffaqiyatli cheklar yechilgan limiti
  profit: number; // П — muvaffaqiyatli cheklar foydasi (agent ulushi ayrilgan)
  agentShare: number;
  /** Operator cheklari (lidga bog'lanmagan ham): davrdagi rad etilmagan cheklar, muvaffaqiyatlilari va ularning yechilgan limiti.
   *  Mijoz manbai OWN/REFERRAL/OTHER deb belgilangan cheklar kirmaydi. */
  opOrders?: number;
  opSuccess?: number;
  opSuccessSum?: number;
}

/** TZ "Формулы": nolga bo'linish → null (ekranda "—") */
export function adMetrics(c: AdFunnelCounts) {
  const div = (a: number, b: number) => (b > 0 ? round2(a / b) : null);
  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 10000) / 100 : null);
  const R = round2(c.spend);
  const P = round2(c.profit);
  return {
    ctr: pct(c.clicks, c.impressions),
    cpc: div(R, c.clicks),
    cpm: c.impressions > 0 ? round2((R / c.impressions) * 1000) : null,
    cpl: div(R, c.leads),
    costPerMetaLead: div(R, c.metaLeads || 0),
    opConv: pct(c.opOrders || 0, c.metaLeads || 0),
    costPerOpOrder: div(R, c.opOrders || 0),
    costPerOpSuccess: div(R, c.opSuccess || 0),
    costPerApplication: div(R, c.applications),
    costPerApproved: div(R, c.approved),
    cac: div(R, c.success),
    convClickLead: pct(c.leads, c.clicks),
    convLeadApplication: pct(c.applications, c.leads),
    approvalRate: pct(c.approved, c.applications),
    convLeadClient: pct(c.success, c.leads),
    avgLimit: div(c.withdrawn, c.success),
    profitAfterAds: round2(P - R),
    romi: R > 0 ? Math.round(((P - R) / R) * 10000) / 100 : null,
    profitPerSum: div(P, R),
    maxCac: div(P, c.success),
  };
}

/** Bo'sh voronka hisoblagichi */
export function emptyAdCounts(): AdFunnelCounts {
  return { spend: 0, impressions: 0, reach: 0, clicks: 0, metaLeads: 0, leads: 0, qualified: 0, applications: 0, approved: 0, success: 0, profitReceived: 0, withdrawn: 0, profit: 0, agentShare: 0, opOrders: 0, opSuccess: 0, opSuccessSum: 0 };
}

/** Kunlik qiymatlar ketma-ketligida oxirgi `days` kun hammasi `threshold` dan yuqorimi (CPL ogohlantirishi) */
export function lastDaysAbove(values: (number | null)[], threshold: number, days: number): boolean {
  if (!(threshold > 0) || values.length < days) return false;
  return values.slice(-days).every((v) => v != null && v > threshold);
}

// ─────────────── DDS: tahrirlash va qo'shimcha mezonlar (egasi, 15.12.2026) ───────────────

export const DDS_CRITERION_KINDS = ['TEXT', 'NUMBER', 'SELECT', 'DATE'] as const;
export const DDS_CRITERION_APPLIES = ['INCOME', 'EXPENSE', 'BOTH'] as const;

export interface DdsCriterionDef {
  id: string;
  name: string;
  kind: string;
  options: string[];
  appliesTo: string;
  required: boolean;
  isActive: boolean;
}
export interface DdsExtraValue {
  id: string;
  name: string;
  value: string;
}

/** Spravochnik yozuvi (yangi/tahrir): nom, tur, variantlar */
export function cleanDdsCriterion(input: Record<string, unknown>):
  | { value: { name: string; kind: string; options: string[]; appliesTo: string; required: boolean } }
  | { error: string } {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60) return { error: "Mezon nomi 2–60 belgi bo'lishi kerak" };
  const kind = String(input.kind ?? 'TEXT').toUpperCase();
  if (!(DDS_CRITERION_KINDS as readonly string[]).includes(kind)) return { error: "Mezon turi noto'g'ri" };
  const appliesTo = String(input.appliesTo ?? 'BOTH').toUpperCase();
  if (!(DDS_CRITERION_APPLIES as readonly string[]).includes(appliesTo)) return { error: "Qayerda ishlatilishi noto'g'ri (kirim / chiqim / ikkalasi)" };
  const rawOpts = Array.isArray(input.options) ? input.options : String(input.options ?? '').split(/[,\n]/);
  const options = Array.from(new Set(rawOpts.map((o) => String(o).trim()).filter(Boolean))).slice(0, 50);
  if (kind === 'SELECT' && options.length < 2) return { error: "Tanlov turidagi mezonda kamida 2 ta variant bo'lishi kerak" };
  return { value: { name, kind, options: kind === 'SELECT' ? options : [], appliesTo, required: input.required === true } };
}

/** Bu mezon shu operatsiya turida (kirim/chiqim) ko'rinadimi */
export function criterionApplies(c: { appliesTo: string; isActive: boolean }, type: string): boolean {
  return c.isActive && (c.appliesTo === 'BOTH' || c.appliesTo === String(type).toUpperCase());
}

/**
 * Formadan kelgan qo'shimcha mezon qiymatlari → saqlanadigan ro'yxat [{id, name, value}].
 * input: { [criterionId]: qiymat }. Majburiy mezon bo'sh bo'lsa — xato. Nofaol/boshqa turdagi mezon qiymati tashlanadi.
 */
export function cleanDdsExtras(
  criteria: DdsCriterionDef[],
  input: unknown,
  type: string
): { value: DdsExtraValue[] } | { error: string } {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const out: DdsExtraValue[] = [];
  for (const c of criteria) {
    if (!criterionApplies(c, type)) continue;
    const v = raw[c.id] === undefined || raw[c.id] === null ? '' : String(raw[c.id]).trim();
    if (!v) {
      if (c.required) return { error: `"${c.name}" mezoni to'ldirilishi shart` };
      continue;
    }
    if (v.length > 300) return { error: `"${c.name}" qiymati juda uzun` };
    if (c.kind === 'NUMBER') {
      const n = Number(v.replace(/\s/g, '').replace(',', '.'));
      if (!Number.isFinite(n)) return { error: `"${c.name}" — son kiriting` };
      out.push({ id: c.id, name: c.name, value: String(n) });
    } else if (c.kind === 'SELECT') {
      if (!c.options.includes(v)) return { error: `"${c.name}" — ro'yxatdagi variantlardan birini tanlang` };
      out.push({ id: c.id, name: c.name, value: v });
    } else if (c.kind === 'DATE') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: `"${c.name}" — sana noto'g'ri` };
      out.push({ id: c.id, name: c.name, value: v });
    } else {
      out.push({ id: c.id, name: c.name, value: v });
    }
  }
  return { value: out };
}

/**
 * DDS yozuvini tahrirlash doirasi (egasi, 15.12.2026):
 *  FULL — qo'lda kiritilgan, hech narsaga bog'lanmagan yozuv: sana, hisob, summa, kategoriya, kim, izoh, mezonlar;
 *  CHECK — chek chiqimi / yaxlitlash farqi: hisob, sana, izoh, mezonlar (summa chekdan keladi);
 *  NOTE — boshqa bog'langan yozuv (sotuv, Trust/do'kon to'lovi, cheklarga bog'langan kirim): faqat izoh va mezonlar;
 *  BLOCKED — ichki o'tkazma, storno qilingan yoki storno yozuvi.
 */
export type DdsEditScope = 'FULL' | 'CHECK' | 'LEDGER' | 'NOTE' | 'BLOCKED';
export function ddsEditScope(row: {
  source: string;
  transferPairId?: string | null;
  stornoOfId?: string | null;
  stornedAt?: Date | string | null;
  linkCount?: number;
  hasLedgerEntry?: boolean;
  /** Faqat do'kon / Trust daftaridagi to'lov (summa ham birga o'zgaradi) */
  hasDaftarEntry?: boolean;
  hasSalePayment?: boolean;
  dealId?: string | null;
}): { scope: DdsEditScope; reason?: string } {
  if (row.transferPairId) return { scope: 'BLOCKED', reason: "Ichki o'tkazma tahrirlanmaydi — o'chirib, qayta kiriting" };
  if (row.stornoOfId) return { scope: 'BLOCKED', reason: 'Storno yozuvi tahrirlanmaydi' };
  if (row.stornedAt) return { scope: 'BLOCKED', reason: 'Storno qilingan yozuv tahrirlanmaydi' };
  // Egasi 15.12: chek yozuvida ham hamma maydon o'zgaradi (summa chekdagidan farq qilishi mumkin — admin javobgar)
  if (row.source === 'DEAL_CHECK' || row.source === 'DEAL_ROUNDING') return { scope: 'CHECK' };
  const daftar = !!row.hasDaftarEntry;
  const ledger = !!row.hasLedgerEntry || daftar || !!row.hasSalePayment;
  if (!row.dealId && !(row.linkCount || 0) && !ledger) return { scope: 'FULL' };
  // Faqat do'kon/Trust daftari to'lovi — summa ham o'zgaradi, daftar yozuvi birga yangilanadi
  if (daftar && !row.hasSalePayment && !row.dealId && !(row.linkCount || 0)) return { scope: 'LEDGER' };
  // Cheklar/qarz kartochkasi/sotuvga taqsimlangan — summadan boshqa hamma narsa
  return { scope: 'NOTE' };
}

/** Qaysi maydonlar shu doirada o'zgartirilishi mumkin */
export function ddsEditableFields(scope: DdsEditScope): string[] {
  const all = ['dateTime', 'account', 'amount', 'categoryName', 'expenseType', 'sourcePerson', 'description', 'extra'];
  if (scope === 'FULL' || scope === 'CHECK' || scope === 'LEDGER') return all;
  if (scope === 'NOTE') return all.filter((f) => f !== 'amount');
  return [];
}


// ─────────────── Erkin ish vaqti: soat hisobi (egasi, 19.12.2026) ───────────────

/** Ish oynasi (daqiqa) va kunlik norma (daqiqa) */
export function attendanceWindow(rules: WorkRules): { from: number; to: number; normMinutes: number } {
  const from = hmToMinutes(rules.attWindowFrom || '09:00');
  const to = hmToMinutes(rules.attWindowTo || '21:00');
  const hours = Number(rules.attDailyHours);
  return { from, to: Math.max(to, from), normMinutes: Math.round((Number.isFinite(hours) && hours > 0 ? hours : 7) * 60) };
}

/**
 * Kunda ishlangan daqiqalar: [keldi, ketdi] oraliq ish oynasi bilan kesiladi.
 * "Ketdim" bosilmagan bo'lsa: kun tugagan bo'lsa — oyna oxirigacha, bugun bo'lsa — hozirgacha.
 */
export function workedMinutes(
  inMin: number | null,
  outMin: number | null,
  rules: WorkRules,
  opts: { isToday: boolean; nowMinutes: number }
): number {
  if (inMin === null) return 0;
  const w = attendanceWindow(rules);
  const start = Math.max(inMin, w.from);
  const rawEnd = outMin !== null ? outMin : opts.isToday ? opts.nowMinutes : w.to;
  const end = Math.min(rawEnd, w.to);
  return Math.max(0, end - start);
}

/**
 * Kun normaga kiradimi: dam olish, ruxsatli kun, ishga qabuldan oldingi/kelajak kun — yo'q;
 * bugun — faqat ish oynasi tugagach (aks holda kun o'rtasida "kam ishladi" chiqib qoladi).
 */
export function dayCountsForNorm(status: string, ymd: string, now: { ymd: string; minutes: number }, rules: WorkRules): boolean {
  if (['DAY_OFF', 'EXCUSED', 'NONE', 'PENDING'].includes(status)) return false;
  if (ymd > now.ymd) return false;
  if (ymd === now.ymd && now.minutes < attendanceWindow(rules).to) return false;
  return true;
}

/** Oylik balans: ishlagan − norma (daqiqa), foiz = ishlagan / norma (100 dan oshmaydi; norma 0 bo'lsa null) */
export function attendanceBalance(workedMin: number, normMin: number): { balanceMinutes: number; percent: number | null } {
  return { balanceMinutes: workedMin - normMin, percent: normMin > 0 ? Math.min(100, Math.round((workedMin / normMin) * 100)) : null };
}

/** Daqiqani "7:30" ko'rinishida (manfiy — "−1:15") */
export function formatHours(minutes: number): string {
  const sign = minutes < 0 ? '−' : '';
  const m = Math.abs(Math.round(minutes));
  return `${sign}${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

// ─────────────── Fiksa va davomat jarimalari (egasi, 16.12.2026; 15.12.2026 dan amalda) ───────────────
// Operator fiksa 3 000 000, registrator 6 000 000 (xodim kartochkasidagi "oklad" — Employee.baseSalary).
// Kunlik fiksa = oylik fiksa ÷ oyning ish kunlari (oy kunlari − haftalik dam olish kunlari).
//   • Kelmadi ("Keldim" yo'q, ruxsatsiz)            → kunlik fiksaning 100%
//   • 15 daqiqadan ortiq kechikdi (ruxsatsiz)          → kunlik fiksaning 25%
//   • Erta ketdi (ruxsatsiz)                           → yetishmagan vaqt ulushi (yetishmagan daqiqa ÷ ish kuni daqiqasi)
//   • Kasal / ruxsat (admin tasdiqlagan ariza), dam olish kuni, admin tuzatib "o'z vaqtida" qilgan kun → 0
// Bir kunlik jarima kunlik fiksadan oshmaydi.
export const FIX_RULES_START_YMD = '2026-12-15';
// Registratorlar 16.12 gacha xodim kartochkasiz edi (belgi qo'ya olmagan) — ularga jarima 17.12 dan (egasi, 16.12.2026)
export const FIX_RULES_START_YMD_REGISTRATOR = '2026-12-17';
// Fiksa 01.12 dan hisoblanadi (egasi, 16.12.2026): qoida kiritilgan kungacha ishga olingan xodimlarda kartochka sanasi
// e'tiborga olinmaydi (kartochkalar keyin yaratilgan); keyin ishga kirganlar — ishga kirgan kundan
export const FIX_ACCRUAL_LEGACY_HIRE_YMD = '2026-12-16';
export const FIX_LATE_PENALTY_PCT = 25;
export const FIX_DEFAULTS = { OPERATOR: 3_000_000, REGISTRATOR: 6_000_000 } as const;

export type FixDayKind = 'OFF' | 'BEFORE' | 'FUTURE' | 'PENDING' | 'EXCUSED' | 'OK' | 'LATE' | 'EARLY' | 'LATE_EARLY' | 'ABSENT' | 'NO_CHECKOUT';

/** Oyning ish kunlari: oy kunlari − haftalik dam olish kuni tushgan kunlar (dam olish kuni yo'q — hamma kunlar) */
export function workingDaysInMonth(ym: string, weeklyDayOff: number | null | undefined): number {
  const [y, m] = ym.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (!weeklyDayOff) return days;
  let n = 0;
  for (let d = 1; d <= days; d++) {
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if ((wd === 0 ? 7 : wd) !== weeklyDayOff) n++;
  }
  return n;
}

/** Kunlik fiksa (so'm, butun) */
export function dailyFixAmount(monthlyFix: number, ym: string, weeklyDayOff: number | null | undefined): number {
  const wd = workingDaysInMonth(ym, weeklyDayOff);
  return wd > 0 && monthlyFix > 0 ? Math.round(monthlyFix / wd) : 0;
}

export interface FixDayInput {
  ymd: string;
  weekday: number; // 1…7
  weeklyDayOff: number | null;
  hireYmd: string | null;
  now: { ymd: string; minutes: number };
  rules: WorkRules; // xodimning shaxsiy qoidalari (rulesForEmployee)
  day: { status: string; checkInMin: number | null; checkOutMin: number | null; corrected: boolean } | null;
  leaves: string[]; // shu kunning TASDIQLANGAN arizalari turlari: PERMIT | SICK | LATE | EARLY_LEAVE
  dailyFix: number;
  startYmd?: string;
}

export interface FixDayResult {
  kind: FixDayKind;
  penalty: number; // so'm
  lateMinutes: number;
  missingMinutes: number;
  note: string | null;
  /** Erkin ish vaqti (21.12.2026): kunda ishlangan daqiqa va norma bilan farq (normaga kirmaydigan kun — 0/0) */
  workedMinutes?: number;
  normMinutes?: number;
}

/**
 * Bitta kun jarimasi — ERKIN ISH VAQTI (egasi, 21.12.2026: "Erkin ish vaqti" — kech qolish/erta ketish jarimasi yo'q).
 * Kun: ishlangan daqiqa (09:00–21:00 oynasida) va norma (7 soat). Jarima kunma-kun emas, OY bo'yicha:
 * summarizeFix — (norma − ishlangan) yetishmagan soat × kunlik fiksa ÷ kunlik norma. Bir kun kam, ertasi ko'p — tenglashadi.
 * Kelmagan kun: 0 soat (norma to'liq yetishmaydi = kunlik fiksa). Kasal/ruxsat, dam olish — normaga kirmaydi.
 */
export function fixDayPenalty(x: FixDayInput): FixDayResult {
  const none = (kind: FixDayKind, note: string | null = null): FixDayResult => ({ kind, penalty: 0, lateMinutes: 0, missingMinutes: 0, note, workedMinutes: 0, normMinutes: 0 });
  const start = x.startYmd || FIX_RULES_START_YMD;
  if (x.ymd < start || (x.hireYmd && x.ymd < x.hireYmd)) return none('BEFORE');
  if (x.ymd > x.now.ymd) return none('FUTURE');
  const st = x.day?.status || null;
  if (st === 'DAY_OFF' || (!x.day && x.weeklyDayOff && x.weeklyDayOff === x.weekday)) return none('OFF');
  if (st === 'EXCUSED' || x.leaves.includes('PERMIT') || x.leaves.includes('SICK')) return none('EXCUSED', x.leaves.includes('SICK') ? 'Kasal (ariza)' : 'Ruxsat (ariza)');
  const w = attendanceWindow(x.rules);
  const isToday = x.ymd === x.now.ymd;
  const dayOver = !isToday || x.now.minutes >= w.to;
  // Kelmadi
  if (!x.day || st === 'UNEXCUSED' || x.day.checkInMin === null) {
    if (x.day && st !== 'UNEXCUSED' && x.day.checkInMin === null) return none('PENDING');
    if (!dayOver) return none('PENDING');
    return { kind: 'ABSENT', penalty: Math.max(0, Math.round(x.dailyFix)), lateMinutes: 0, missingMinutes: w.normMinutes, note: 'Kelmadi', workedMinutes: 0, normMinutes: w.normMinutes };
  }
  const worked = workedMinutes(x.day.checkInMin, x.day.checkOutMin, x.rules, { isToday, nowMinutes: x.now.minutes });
  // Tasdiqlangan "kech kelish" / "erta ketish" arizasi — shu kun normadan kam bo'lsa ham to'liq hisoblanadi
  const credited = x.leaves.includes('LATE') || x.leaves.includes('EARLY_LEAVE') ? Math.max(worked, w.normMinutes) : worked;
  if (!dayOver) return { kind: 'PENDING', penalty: 0, lateMinutes: 0, missingMinutes: 0, note: null, workedMinutes: credited, normMinutes: 0 };
  const missing = Math.max(0, w.normMinutes - credited);
  const kind: FixDayKind = x.day.checkOutMin === null ? 'NO_CHECKOUT' : 'OK';
  const note = [`Ishladi ${formatHours(credited)}`, missing ? `kam ${formatHours(missing)}` : null, kind === 'NO_CHECKOUT' ? '"Ketdim" bosilmagan (21:00 gacha)' : null].filter(Boolean).join(', ');
  return { kind, penalty: 0, lateMinutes: 0, missingMinutes: missing, note, workedMinutes: credited, normMinutes: w.normMinutes };
}

/** Eski (16.12.2026) qat'iy qoida: kechikish 25%, erta ketish — yetishmagan vaqt ulushi. Erkin ish vaqtida ishlatilmaydi. */
export function fixDayPenaltyStrict(x: FixDayInput): FixDayResult {
  const none = (kind: FixDayKind, note: string | null = null): FixDayResult => ({ kind, penalty: 0, lateMinutes: 0, missingMinutes: 0, note });
  const start = x.startYmd || FIX_RULES_START_YMD;
  if (x.ymd < start || (x.hireYmd && x.ymd < x.hireYmd)) return none('BEFORE');
  if (x.ymd > x.now.ymd) return none('FUTURE');
  const st = x.day?.status || null;
  if (st === 'DAY_OFF' || (!x.day && x.weeklyDayOff && x.weeklyDayOff === x.weekday)) return none('OFF');
  if (st === 'EXCUSED' || x.leaves.includes('PERMIT') || x.leaves.includes('SICK')) return none('EXCUSED', x.leaves.includes('SICK') ? 'Kasal (ariza)' : 'Ruxsat (ariza)');

  const startMin = hmToMinutes(x.rules.attOnTimeUntil);
  const lateLimit = hmToMinutes(x.rules.attLate50Until); // boshlanish + 15 daqiqa
  const endMin = hmToMinutes(x.rules.attLeaveFrom);
  const dayLen = Math.max(60, endMin - startMin);
  const cap = (v: number) => Math.min(x.dailyFix, Math.max(0, Math.round(v)));

  // Kelmadi
  if (!x.day || st === 'UNEXCUSED' || x.day.checkInMin === null) {
    if (x.day && st !== 'UNEXCUSED' && x.day.checkInMin === null) return none('PENDING');
    if (!x.day && x.ymd === x.now.ymd && x.now.minutes < hmToMinutes(x.rules.attAbsentAfter)) return none('PENDING');
    return { kind: 'ABSENT', penalty: cap(x.dailyFix), lateMinutes: 0, missingMinutes: dayLen, note: 'Kelmadi' };
  }

  // Admin qo'lda tuzatgan holat ustun (kechikish bo'yicha)
  let late = false;
  let lateMinutes = Math.max(0, x.day.checkInMin - startMin);
  if (x.day.corrected && (st === 'ON_TIME' || st === 'LATE_50')) late = false;
  else if (x.day.corrected && st === 'LATE_0') late = true;
  else late = x.day.checkInMin > lateLimit;
  if (late && x.leaves.includes('LATE')) late = false;
  if (!late) lateMinutes = x.day.corrected && (st === 'ON_TIME' || st === 'LATE_50') ? 0 : lateMinutes;

  // Erta ketish
  let missing = 0;
  if (x.day.checkOutMin !== null && x.day.checkOutMin < endMin && !x.leaves.includes('EARLY_LEAVE')) {
    if (!(x.day.corrected && st !== 'EARLY_LEAVE')) missing = endMin - x.day.checkOutMin;
  }
  const latePart = late ? (x.dailyFix * FIX_LATE_PENALTY_PCT) / 100 : 0;
  const earlyPart = missing > 0 ? (x.dailyFix * Math.min(missing, dayLen)) / dayLen : 0;
  const penalty = cap(latePart + earlyPart);
  const kind: FixDayKind = late && missing ? 'LATE_EARLY' : late ? 'LATE' : missing ? 'EARLY' : x.day.checkOutMin === null && x.ymd < x.now.ymd ? 'NO_CHECKOUT' : 'OK';
  const notes = [late ? `Kechikdi ${lateMinutes} daq` : null, missing ? `Erta ketdi ${missing} daq` : null, kind === 'NO_CHECKOUT' ? '"Ketdim" bosilmagan' : null].filter(Boolean);
  return { kind, penalty, lateMinutes: late ? lateMinutes : 0, missingMinutes: missing, note: notes.join(', ') || null };
}

/**
 * Kun fiksaga "ishlangan" hisoblanadimi (egasi, 16.12.2026: "fiksa ish kunlariga bo'lib hisoblanadi — bugun zp bersam,
 * shu kungacha ishlagan kunlari uchun"): ishga kirgandan keyin, bugungacha (bugun — kelgan bo'lsa), dam olish kuni emas.
 * Kelmagan kun ham "ishlangan" sanaladi, lekin uning jarimasi kunlik fiksaga teng — natijada 0.
 */
export function fixDayEarned(x: { ymd: string; kind: FixDayKind; hireYmd: string | null; nowYmd: string; offDay: boolean }): boolean {
  if (x.hireYmd && x.ymd < x.hireYmd) return false;
  if (x.ymd > x.nowYmd || x.offDay) return false;
  return !['PENDING', 'FUTURE', 'OFF'].includes(x.kind);
}

/**
 * Oy bo'yicha jami (sof): shu kungacha hisoblangan fiksa (kunlik fiksa × ishlangan kunlar; oy oxirida — to'liq fiksa),
 * jarimalar va to'lanadigan summa.
 */
export function summarizeFix(
  monthlyFix: number,
  days: (FixDayResult & { earned?: boolean })[],
  opts: { dailyFix: number; workingDays: number; normMinutesPerDay?: number; strict?: boolean }
) {
  const sum = (k: FixDayKind[]) => days.filter((d) => k.includes(d.kind)).length;
  // Erkin ish vaqti: oy bo'yicha yetishmagan soat (ortiqcha ishlangan kunlar kamini yopadi) × kunlik fiksa ÷ kunlik norma
  const workedMinutesSum = days.reduce((s, d) => s + (d.normMinutes ? d.workedMinutes || 0 : 0), 0);
  const normMinutesSum = days.reduce((s, d) => s + (d.normMinutes || 0), 0);
  const perDay = opts.normMinutesPerDay || 420;
  const shortMinutes = Math.max(0, normMinutesSum - workedMinutesSum);
  // strict — eski qoida (operatorlar, 16.12): kunlik jarimalar yig'indisi; aks holda (registratorlar) — oy bo'yicha yetishmagan soat
  const penalty = opts.strict ? days.reduce((s, d) => s + d.penalty, 0) : Math.round((shortMinutes / perDay) * opts.dailyFix);
  const earnedDays = days.filter((d) => d.earned).length;
  const accrued = earnedDays >= opts.workingDays ? monthlyFix : Math.min(monthlyFix, Math.round(opts.dailyFix * earnedDays));
  return {
    monthlyFix,
    earnedDays,
    workingDays: opts.workingDays,
    accrued,
    penalty,
    payable: Math.max(0, accrued - penalty),
    absentDays: sum(['ABSENT']),
    lateDays: sum(['LATE', 'LATE_EARLY']),
    earlyDays: sum(['EARLY', 'LATE_EARLY']),
    excusedDays: sum(['EXCUSED']),
    okDays: sum(['OK', 'NO_CHECKOUT']),
    noCheckoutDays: sum(['NO_CHECKOUT']),
    workedMinutes: workedMinutesSum,
    normMinutes: normMinutesSum,
    balanceMinutes: workedMinutesSum - normMinutesSum,
  };
}

// ---------------------------------------------------------------------------
// Registratorlar ish haqi KPI (egasi TZ "зарплата регистраторов по KPI", 21.12.2026)
//   Bonus — faqat TASDIQLANGAN chek uchun (rad etilgan — 0, kutayotgan — "kutilmoqda", jamiga kirmaydi).
//   Stavka chek sanasidagi KpiRate: avval provayder, keyin do'kon (Alif RB), bo'lmasa — standart ("boshqalar").
//   Kunlik reja: ustuvorlik 1–dailyMaxPriority cheklari kun ichida tasdiq tartibida sanaladi —
//     1..dailyThreshold: stavka − dailyMinus, undan keyingilar: stavka + dailyPlus. 6–8 — oddiy stavka.
//   Xato chek (moliyachi belgisi): bonus yo'q, asosiy stavka jarima; kunlik hisobga kirmaydi.
//   Jami = fiksa + min(bonus, chegara) − jarimalar + tuzatishlar (jarima chegaradan KEYIN ayriladi).
// ---------------------------------------------------------------------------
export interface KpiRateRow {
  id: string;
  providerId: string | null;
  storeId: string | null;
  label: string;
  priority: number;
  rate: number;
  validFrom: string;
  validTo: string | null;
}
export interface KpiSettingsRow {
  fixAmount: number;
  bonusCap: number;
  dailyThreshold: number;
  dailyMaxPriority: number;
  dailyMinus: number;
  dailyPlus: number;
  validFrom: string;
}
export const KPI_SETTINGS_DEFAULT: KpiSettingsRow = {
  fixAmount: 3_000_000,
  bonusCap: 4_000_000,
  dailyThreshold: 5,
  dailyMaxPriority: 5,
  dailyMinus: 10_000,
  dailyPlus: 10_000,
  validFrom: '2026-12-01',
};
/** Umumiy "registrator" logini cheklari hech kimga hisoblanmaydi */
export const KPI_SHARED_LOGINS = ['registrator'];
export const isKpiSharedLogin = (username: string | null | undefined) => KPI_SHARED_LOGINS.includes(String(username || '').trim().toLowerCase());

export interface KpiDealInput {
  id: string;
  dealNumber: number;
  ymd: string;
  /** kunlik tartib uchun: tasdiq vaqti (yo'q bo'lsa — kiritilgan vaqt), ms */
  orderTs: number;
  approvalStatus: string;
  providerId: string | null;
  providerName: string;
  storeId: string | null;
  storeName: string;
  withdrawnLimit: number;
  registratorError: boolean;
  registratorErrorNote?: string | null;
}
export type KpiDealState = 'BONUS' | 'PENDING' | 'REJECTED' | 'ERROR';
export interface KpiDealResult {
  id: string;
  dealNumber: number;
  ymd: string;
  storeName: string;
  providerName: string;
  withdrawnLimit: number;
  approvalStatus: string;
  state: KpiDealState;
  priority: number;
  rateLabel: string;
  baseRate: number;
  /** kunlik hisobdagi tartib raqami (faqat ustuvorlik 1–5, tasdiqlangan, xatosiz) */
  dayIndex: number | null;
  bonus: number;
  penalty: number;
  /** kutayotgan chek: tasdiqlansa taxminiy bonus (asosiy stavka) */
  expected: number;
  errorNote: string | null;
}
/**
 * KPI kuchga kirish sanasi (egasi, 21.12.2026: "KPI ish haqi va fiksa ertangi kundan"):
 *   shu kundan oldingi cheklarga bonus yo'q; oldingi kunlar fiksasi — eski qoida (Xodim kartochkasidagi fiksa, davomat bo'yicha),
 *   shu kundan — KPI fiksasi FAKT ishlagan kunlar bo'yicha: fiksa ÷ oy ish kunlari × "Keldim" bosilgan kunlar.
 */
export const KPI_START_YMD = '2026-12-22';

/** KPI fiksasi faktga: fiksa ÷ oy ish kunlari × ishlagan kunlar (ish kunlaridan oshmaydi) */
export function kpiFixByFact(fixAmount: number, workingDays: number, workedDays: number): number {
  if (!(fixAmount > 0) || !(workingDays > 0) || !(workedDays > 0)) return 0;
  return Math.round((fixAmount / workingDays) * Math.min(workedDays, workingDays));
}

export interface KpiFixBreakdown {
  /** KPI dan oldingi kunlar: eski qoida bo'yicha to'lanadigan fiksa */
  legacyFix: number;
  /** KPI kunlari: fakt ishlagan kunlar bo'yicha fiksa */
  kpiFix: number;
  workedDays: number;
  workingDays: number;
  startYmd: string;
}

export interface KpiResult {
  settings: KpiSettingsRow;
  fix: number;
  fixBreakdown?: KpiFixBreakdown | null;
  bonusRaw: number;
  bonusCapped: number;
  capLeft: number;
  penalties: number;
  adjustments: number;
  total: number;
  counts: { approved: number; pending: number; rejected: number; errors: number; aboveThreshold: number };
  pendingBonus: number;
  byPriority: { priority: number; label: string; deals: number; rate: number; bonus: number }[];
  byDay: { ymd: string; deals: number; topDeals: number; bonus: number; penalty: number }[];
  today: { ymd: string; topDeals: number; threshold: number; leftToBoost: number } | null;
  deals: KpiDealResult[];
}

const validOn = (r: KpiRateRow, ymd: string) => r.validFrom <= ymd && (!r.validTo || r.validTo >= ymd);

/** Chek sanasidagi stavka: provayder → do'kon → standart */
export function resolveKpiRate(rates: KpiRateRow[], d: { providerId: string | null; storeId: string | null; ymd: string }): KpiRateRow | null {
  const live = rates.filter((r) => validOn(r, d.ymd)).sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  return (
    (d.providerId && live.find((r) => r.providerId === d.providerId)) ||
    (d.storeId && live.find((r) => !r.providerId && r.storeId === d.storeId)) ||
    live.find((r) => !r.providerId && !r.storeId) ||
    null
  );
}

/** Kunlik reja bo'yicha stavka (n — shu kundagi tartib raqami, 1 dan) */
export function kpiDailyRate(baseRate: number, n: number, s: Pick<KpiSettingsRow, 'dailyThreshold' | 'dailyMinus' | 'dailyPlus'>): number {
  return Math.max(0, n <= s.dailyThreshold ? baseRate - s.dailyMinus : baseRate + s.dailyPlus);
}

export function computeRegistratorKpi(input: {
  deals: KpiDealInput[];
  rates: KpiRateRow[];
  settings: KpiSettingsRow;
  adjustments?: number;
  todayYmd?: string | null;
  /** KPI kuchga kirgan sana — undan oldingi cheklar hisobga olinmaydi */
  startYmd?: string | null;
  /** Fiksa (berilmasa — sozlamalardagi to'liq fiksa) */
  fixBreakdown?: KpiFixBreakdown | null;
}): KpiResult {
  const s = input.settings;
  const start = input.startYmd || null;
  const fixTotal = input.fixBreakdown ? input.fixBreakdown.legacyFix + input.fixBreakdown.kpiFix : s.fixAmount;
  const sorted = [...input.deals].filter((d) => !start || d.ymd >= start).sort((a, b) => a.ymd.localeCompare(b.ymd) || a.orderTs - b.orderTs || a.dealNumber - b.dealNumber);
  const dayCount = new Map<string, number>();
  const out: KpiDealResult[] = [];
  for (const d of sorted) {
    const r = resolveKpiRate(input.rates, d);
    const priority = r?.priority ?? 8;
    const baseRate = r?.rate ?? 0;
    let state: KpiDealState;
    if (d.registratorError) state = 'ERROR';
    else if (d.approvalStatus === 'APPROVED') state = 'BONUS';
    else if (d.approvalStatus === 'REJECTED') state = 'REJECTED';
    else state = 'PENDING';
    let bonus = 0;
    let dayIndex: number | null = null;
    if (state === 'BONUS') {
      if (priority <= s.dailyMaxPriority) {
        dayIndex = (dayCount.get(d.ymd) || 0) + 1;
        dayCount.set(d.ymd, dayIndex);
        bonus = kpiDailyRate(baseRate, dayIndex, s);
      } else bonus = baseRate;
    }
    out.push({
      id: d.id,
      dealNumber: d.dealNumber,
      ymd: d.ymd,
      storeName: d.storeName,
      providerName: d.providerName,
      withdrawnLimit: d.withdrawnLimit,
      approvalStatus: d.approvalStatus,
      state,
      priority,
      rateLabel: r?.label || '—',
      baseRate,
      dayIndex,
      bonus,
      penalty: state === 'ERROR' ? baseRate : 0,
      expected: state === 'PENDING' ? baseRate : 0,
      errorNote: d.registratorErrorNote || null,
    });
  }
  const bonusRaw = out.reduce((a, d) => a + d.bonus, 0);
  const bonusCapped = Math.min(bonusRaw, s.bonusCap);
  const penalties = out.reduce((a, d) => a + d.penalty, 0);
  const adjustments = input.adjustments || 0;

  const pMap = new Map<number, { priority: number; label: string; deals: number; rate: number; bonus: number }>();
  for (const d of out.filter((x) => x.state === 'BONUS')) {
    const p = pMap.get(d.priority) || { priority: d.priority, label: d.rateLabel, deals: 0, rate: d.baseRate, bonus: 0 };
    p.deals++;
    p.bonus += d.bonus;
    pMap.set(d.priority, p);
  }
  const dMap = new Map<string, { ymd: string; deals: number; topDeals: number; bonus: number; penalty: number }>();
  for (const d of out.filter((x) => x.state === 'BONUS' || x.state === 'ERROR')) {
    const b = dMap.get(d.ymd) || { ymd: d.ymd, deals: 0, topDeals: 0, bonus: 0, penalty: 0 };
    if (d.state === 'BONUS') {
      b.deals++;
      if (d.dayIndex) b.topDeals++;
    }
    b.bonus += d.bonus;
    b.penalty += d.penalty;
    dMap.set(d.ymd, b);
  }
  const todayYmd = input.todayYmd || null;
  const todayTop = todayYmd ? dayCount.get(todayYmd) || 0 : 0;
  return {
    settings: s,
    fix: fixTotal,
    fixBreakdown: input.fixBreakdown || null,
    bonusRaw,
    bonusCapped,
    capLeft: Math.max(0, s.bonusCap - bonusRaw),
    penalties,
    adjustments,
    total: fixTotal + bonusCapped - penalties + adjustments,
    counts: {
      approved: out.filter((d) => d.state === 'BONUS').length,
      pending: out.filter((d) => d.state === 'PENDING').length,
      rejected: out.filter((d) => d.state === 'REJECTED').length,
      errors: out.filter((d) => d.state === 'ERROR').length,
      aboveThreshold: out.filter((d) => d.dayIndex !== null && d.dayIndex > s.dailyThreshold).length,
    },
    pendingBonus: out.reduce((a, d) => a + d.expected, 0),
    byPriority: [...pMap.values()].sort((a, b) => a.priority - b.priority),
    byDay: [...dMap.values()].sort((a, b) => a.ymd.localeCompare(b.ymd)),
    today: todayYmd
      ? { ymd: todayYmd, topDeals: todayTop, threshold: s.dailyThreshold, leftToBoost: Math.max(0, s.dailyThreshold + 1 - todayTop) }
      : null,
    deals: out,
  };
}

/** Oy uchun amaldagi sozlamalar: oy oxirigacha kuchga kirganlarning eng yangisi */
export function kpiSettingsFor(rows: KpiSettingsRow[], lastYmd: string): KpiSettingsRow {
  const ok = rows.filter((r) => r.validFrom <= lastYmd).sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  return ok[0] || KPI_SETTINGS_DEFAULT;
}

// ---------------------------------------------------------------------------
// Limit summasi xatosi (egasi, 21.12.2026: #9076 da yechilgan limit 1000 marta katta kiritilgan — 18 432 000 000)
//   1) Yechilgan limit mijoz limitidan katta bo'lmaydi (mijoz limiti kiritilgan bo'lsa).
//   2) Bitta chekda limit LIMIT_SANITY_MAX dan oshmaydi (noyabr–dekabr eng kattasi 33 000 000).
//   Admin sabab bilan o'tkazadi.
// ---------------------------------------------------------------------------
export const LIMIT_SANITY_MAX = 100_000_000;
export function limitSanityProblem(customerLimit: unknown, withdrawnLimit: unknown): string | null {
  const c = Number(customerLimit) || 0;
  const w = Number(withdrawnLimit) || 0;
  const fmt = (v: number) => Math.round(v).toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
  if (w > LIMIT_SANITY_MAX || c > LIMIT_SANITY_MAX) {
    return `Limit juda katta (${fmt(Math.max(w, c))} so'm) — bitta chekda ${fmt(LIMIT_SANITY_MAX)} dan oshmaydi. Ortiqcha nol yozilmaganini tekshiring`;
  }
  if (c > 0 && w > c) return `Yechilgan limit (${fmt(w)}) mijoz limitidan (${fmt(c)}) katta bo'lishi mumkin emas — summalarni tekshiring`;
  return null;
}
