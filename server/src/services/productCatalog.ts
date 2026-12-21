/**
 * Tovar katalogi (egasi, 29.11.2026 — 3-vazifa "tovar urishdagi xatoliklar uchun cheklov").
 * Telefon modellari klientdagi client/src/constants/phoneModels.ts bilan AYNAN BIR XIL bo'lishi shart
 * (tests/product.catalog.test.ts tekshiradi) — modelni ikkala faylga birga qo'shing.
 */
export interface PhoneModelItem {
  id: string;
  name: string;
  series: string;
  brand: 'apple' | 'samsung' | 'other';
  colors: string[];
  storages: string[];
  rams?: string[];
}

export const PHONE_CATALOG: PhoneModelItem[] = [
  // iPhone 16 Series
  {
    id: 'ip-16e',
    name: 'iPhone 16e',
    series: 'iPhone 16 Series',
    brand: 'apple',
    colors: ['Black', 'White'],
    storages: ['128GB', '256GB', '512GB'],
  },
  {
    id: 'ip-16',
    name: 'iPhone 16',
    series: 'iPhone 16 Series',
    brand: 'apple',
    colors: ['Black', 'White', 'Pink', 'Teal', 'Ultramarine'],
    storages: ['128GB', '256GB', '512GB'],
  },
  {
    id: 'ip-16-plus',
    name: 'iPhone 16 Plus',
    series: 'iPhone 16 Series',
    brand: 'apple',
    colors: ['Black', 'White', 'Pink', 'Teal', 'Ultramarine'],
    storages: ['128GB', '256GB', '512GB'],
  },
  {
    id: 'ip-16-pro',
    name: 'iPhone 16 Pro',
    series: 'iPhone 16 Series',
    brand: 'apple',
    colors: ['Black Titanium', 'White Titanium', 'Natural Titanium', 'Desert Titanium'],
    storages: ['128GB', '256GB', '512GB', '1TB'],
  },
  {
    id: 'ip-16-promax',
    name: 'iPhone 16 Pro Max',
    series: 'iPhone 16 Series',
    brand: 'apple',
    colors: ['Black Titanium', 'White Titanium', 'Natural Titanium', 'Desert Titanium'],
    storages: ['256GB', '512GB', '1TB'],
  },

  // iPhone 17 Series
  {
    id: 'ip-17e',
    name: 'iPhone 17e',
    series: 'iPhone 17 Series',
    brand: 'apple',
    colors: ['Black', 'White', 'Soft Pink'],
    storages: ['256GB', '512GB'],
  },
  {
    id: 'ip-17',
    name: 'iPhone 17',
    series: 'iPhone 17 Series',
    brand: 'apple',
    colors: ['Black', 'White', 'Mist Blue', 'Sage', 'Lavender'],
    storages: ['256GB', '512GB'],
  },
  {
    id: 'ip-air',
    name: 'iPhone Air',
    series: 'iPhone 17 Series',
    brand: 'apple',
    colors: ['Sky Blue', 'Light Gold', 'Cloud White', 'Space Black'],
    storages: ['256GB', '512GB', '1TB'],
  },
  {
    id: 'ip-17-pro',
    name: 'iPhone 17 Pro',
    series: 'iPhone 17 Series',
    brand: 'apple',
    colors: ['Silver', 'Cosmic Orange', 'Deep Blue'],
    storages: ['256GB', '512GB', '1TB'],
  },
  {
    id: 'ip-17-promax',
    name: 'iPhone 17 Pro Max',
    series: 'iPhone 17 Series',
    brand: 'apple',
    colors: ['Silver', 'Cosmic Orange', 'Deep Blue'],
    storages: ['256GB', '512GB', '1TB', '2TB'],
  },

  // iPhone 18 Series
  {
    id: 'ip-18-pro',
    name: 'iPhone 18 Pro',
    series: 'iPhone 18 Series',
    brand: 'apple',
    colors: ['Black', 'Silver', 'Glacier', 'Burgundy'],
    storages: ['256GB', '512GB', '1TB', '2TB'],
  },
  {
    id: 'ip-18-promax',
    name: 'iPhone 18 Pro Max',
    series: 'iPhone 18 Series',
    brand: 'apple',
    colors: ['Black', 'Silver', 'Glacier', 'Burgundy'],
    storages: ['256GB', '512GB', '1TB', '2TB'],
  },

  // Samsung Galaxy Series
  {
    id: 'sam-a18',
    name: 'Samsung Galaxy A18',
    series: 'Galaxy A Series',
    brand: 'samsung',
    colors: ['Black', 'Silver', 'Blue'],
    storages: ['128GB', '256GB'],
    rams: ['4GB', '6GB', '8GB'],
  },
  {
    id: 'sam-a57',
    name: 'Samsung Galaxy A57 5G',
    series: 'Galaxy A Series',
    brand: 'samsung',
    colors: ['Awesome Navy', 'Awesome Gray', 'Awesome Lilac', 'Awesome Icyblue'],
    storages: ['128GB', '256GB', '512GB'],
    rams: ['8GB'],
  },
  {
    id: 'sam-s26',
    name: 'Samsung Galaxy S26',
    series: 'Galaxy S26 Series',
    brand: 'samsung',
    colors: ['Cobalt Violet', 'Black', 'White', 'Sky Blue', 'Pink Gold', 'Silver Shadow'],
    storages: ['256GB', '512GB'],
    rams: ['12GB'],
  },
  {
    id: 'sam-s26-ultra',
    name: 'Samsung Galaxy S26 Ultra',
    series: 'Galaxy S26 Series',
    brand: 'samsung',
    colors: ['Cobalt Violet', 'Black', 'White', 'Sky Blue', 'Pink Gold', 'Silver Shadow'],
    storages: ['256GB', '512GB', '1TB'],
    rams: ['12GB', '16GB'],
  },
];


/**
 * Telefon bo'lmagan tovar turlari (egasi, 29.11.2026). Tovar nomi "<Tur> <model>" ko'rinishida saqlanadi,
 * masalan "Noutbuk MacBook Air M3", "Kir mashina LG". `phone: true` — rang va xotira ham majburiy.
 * Klientdagi PRODUCT_CATEGORIES bilan bir xil bo'lishi shart.
 */
export interface ProductCategory {
  label: string;
  phone?: boolean;
}
export const PRODUCT_CATEGORIES: ProductCategory[] = [
  { label: 'Telefon', phone: true },
  { label: 'Noutbuk' },
  { label: 'Planshet' },
  { label: 'Smart soat' },
  { label: 'Quloqchin' },
  { label: "O'yin pristavkasi" },
  { label: 'Televizor' },
  { label: 'Kir mashina' },
  { label: 'Muzlatgich' },
  { label: 'Konditsioner' },
  { label: 'Kofe mashinka' },
  { label: 'Atir' },
  // 19.12.2026: cheklarda tez-tez uchraydi (pilesos, dazmol)
  { label: 'Changyutgich' },
  { label: 'Dazmol' },
];

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Foydalanuvchi qo'shgan tovar turlari (egasi, 19.12.2026: "Yangi tur" tugmasi). Serverda AppSetting `product_categories`;
 * productModels.service yuklaganda shu yerga yozadi. Telefon emas (rang/xotira/IMEI majburiy emas).
 */
let EXTRA_CATEGORIES: ProductCategory[] = [];
export function setExtraCategories(labels: string[]) {
  EXTRA_CATEGORIES = labels.filter((l) => !PRODUCT_CATEGORIES.some((c) => norm(c.label) === norm(l))).map((label) => ({ label }));
}
export function allCategories(): ProductCategory[] {
  return [...PRODUCT_CATEGORIES, ...EXTRA_CATEGORIES];
}

/** Yangi tur tugmasi qo'shishdan oldingi tekshiruv */
export function productCategoryProblem(label: string, existing: string[]): string | null {
  const clean = String(label ?? '').trim().replace(/\s+/g, ' ');
  const text = clean.replace(/[^\p{L}\p{N}]/gu, '');
  if (text.length < 3 || !/\p{L}/u.test(text)) return "Tur nomini to'liq yozing (masalan \"Mikroto'lqinli pech\")";
  if (clean.length > 30) return 'Tur nomi juda uzun (30 belgigacha)';
  if ([...PRODUCT_CATEGORIES.map((c) => c.label), ...existing].some((l) => norm(l) === norm(clean))) return `"${clean}" turi bor — tugmasini tanlang`;
  return null;
}

/** Nom boshidagi katalog modeli (eng uzun mos keladigani) yoki null */
export function catalogPhoneOf(productName: string): PhoneModelItem | null {
  const n = norm(productName);
  let best: PhoneModelItem | null = null;
  for (const m of PHONE_CATALOG) {
    const mn = norm(m.name);
    if ((n === mn || n.startsWith(mn + ' ')) && (!best || m.name.length > best.name.length)) best = m;
  }
  return best;
}

/** Nom boshidagi tovar turi va undan keyingi model matni */
export function productCategoryOf(productName: string): { category: ProductCategory; rest: string } | null {
  const raw = String(productName ?? '').trim().replace(/\s+/g, ' ');
  const n = raw.toLowerCase();
  for (const c of allCategories().sort((a, b) => b.label.length - a.label.length)) {
    const l = c.label.toLowerCase();
    if (n === l || n.startsWith(l + ' ')) return { category: c, rest: raw.slice(c.label.length).trim() };
  }
  return null;
}

/**
 * Bitta tovar qatori to'g'ri kiritilganmi (xato matni yoki null):
 *   • katalogdagi telefon — rang va xotira majburiy;
 *   • tovar turi ("Noutbuk ...") — turidan keyin model/brend yozilishi shart ("Telefon" turida rang va xotira ham);
 *   • boshqa nom — qo'lda yozilgan tovar: to'ldirgich ("-", ".") rad etiladi; telefonga o'xshasa rang va xotira majburiy.
 */
export interface ProductModelRef {
  category: string;
  name: string;
}

/**
 * "Boshqa tovar" nomi ro'yxatdagi tugmadan tanlanganmi (egasi, 19.12.2026: nom qo'lda yozilmaydi — faqat tugmalar,
 * yangi tovar tugma qilib qo'shiladi). Nom "<Tur> <model> [xotira] [rang]" ko'rinishida.
 */
export function productModelOf(
  it: { productName?: string | null; color?: string | null; storageGb?: string | null },
  models: ProductModelRef[]
): ProductModelRef | null {
  const cat = productCategoryOf(String(it.productName ?? ''));
  if (!cat) return null;
  let rest = norm(cat.rest);
  for (const suffix of [it.color, it.storageGb]) {
    const s = norm(suffix);
    if (s && (rest === s || rest.endsWith(' ' + s))) rest = rest.slice(0, rest.length - s.length).trim();
  }
  return models.find((m) => norm(m.category) === norm(cat.category.label) && norm(m.name) === rest) || null;
}

/** Yangi tovar tugmasi qo'shishdan oldingi tekshiruv (xato matni yoki null) */
export function productModelProblem(category: string, name: string, existing: ProductModelRef[]): string | null {
  const cat = allCategories().find((c) => norm(c.label) === norm(category));
  if (!cat) return "Tovar turini tanlang";
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ');
  const text = clean.replace(/[^\p{L}\p{N}]/gu, '');
  if (text.length < 2 || !/\p{L}/u.test(text)) return "Tovar nomini to'liq yozing (masalan \"LG F2V5HS2S\")";
  if (clean.length > 60) return 'Tovar nomi juda uzun (60 belgigacha)';
  if (norm(clean) === norm(cat.label) || productCategoryOf(clean)) return "Tur nomini qayta yozmang — faqat brend va modelni yozing";
  if (existing.some((m) => norm(m.category) === norm(cat.label) && norm(m.name) === norm(clean))) return `"${cat.label} ${clean}" ro'yxatda bor — tugmasini tanlang`;
  return null;
}

export function productItemProblem(
  it: { productName?: string | null; color?: string | null; storageGb?: string | null },
  models?: ProductModelRef[] | null
): string | null {
  const name = String(it.productName ?? '').trim();
  const color = String(it.color ?? '').trim();
  const storage = String(it.storageGb ?? '').trim();
  const label = name || 'Tovar';
  const needsSpecs = () => {
    const miss = [!storage && 'xotira', !color && 'rang'].filter(Boolean);
    return miss.length ? `${label}: ${miss.join(' va ')} tanlanmagan` : null;
  };
  if (catalogPhoneOf(name)) return needsSpecs();
  const cat = productCategoryOf(name);
  if (models) {
    // 19.12.2026 dan: "Boshqa tovar" faqat ro'yxatdagi tugmadan (tur + model); qo'lda yozilgan nom yo'q
    if (!cat) return `"${label}" — tovarni ro'yxatdan tanlang (Boshqa tovar → tur → model) yoki "Yangi tovar" tugmasi bilan qo'shing`;
    if (!productModelOf(it, models)) return `"${label}" — ${cat.category.label} ro'yxatida bunday model yo'q: tugmadan tanlang yoki "Yangi tovar" bilan qo'shing`;
    return cat.category.phone ? needsSpecs() : null;
  }
  if (cat) {
    // Model matni: kamida 2 belgi va kamida bitta harf (".", "-", "12" kabi to'ldirgich emas)
    const model = cat.rest.replace(/[^\p{L}\p{N}]/gu, '');
    if (model.length < 2 || !/\p{L}/u.test(model)) return `${label}: tovar turidan keyin model yoki brendni yozing (masalan "${cat.category.label} ...")`;
    return cat.category.phone ? needsSpecs() : null;
  }
  // "Boshqa tovar → Boshqa" (egasi, 01.12.2026): ro'yxatda yo'q tovar nomi QO'LDA yoziladi, hamma rollarga.
  // Nom to'ldirgich bo'lmasin (kamida 3 belgi va harf); telefonga o'xshasa — rang va xotira baribir majburiy.
  const text = name.replace(/[^\p{L}\p{N}]/gu, '');
  if (text.length < 3 || !/\p{L}/u.test(text)) return `"${label}" — tovar nomini to'liq yozing (masalan "Changyutgich Dyson V15")`;
  return looksLikePhone(name) ? needsSpecs() : null;
}

const PHONE_WORDS = ['iphone', 'айфон', 'ayfon', 'хонор', 'самсунг', 'редми', 'samsung', 'galaxy', 'redmi', 'xiaomi', 'honor', 'tecno', 'infinix', 'pro max', 'titanium', 'telefon', 'телефон', 'смартфон', 'smartfon'];
/**
 * Maishiy texnika / telefon bo'lmagan tovar so'zlari (egasi, 15.12.2026): nomida shulardan biri bo'lsa — telefon emas,
 * brend ("Samsung", "Xiaomi") yozilgan bo'lsa ham ("Пылесос Samsung", "Samsung televizor") IMEI so'ralmaydi.
 */
const NON_PHONE_WORDS = [
  'televizor', 'телевизор', ' tv', 'muzlatgich', 'холодильник', 'xolodilnik', 'kir mashina', 'kir yuvish', 'kirmoshina', 'стиральн',
  'konditsioner', 'кондиционер', 'pilesos', 'pilisos', 'plisos', 'пылесос', 'changyutgich', 'dazmol', 'дазмол', 'утюг', 'gladil', 'гладил',
  'mikrovolnov', 'микроволнов', 'pech', 'генератор', 'generator', 'doska', 'доска', 'kofe', 'кофе', 'noutbuk', 'ноутбук', 'macbook', 'mocbook',
  'макбук', 'макбул', 'planshet', 'планшет', 'ipad', 'watch', 'warch', 'ватч', 'смарт-час', 'soat', 'fitbit', 'фитбит', 'braslet', 'браслет',
  'quloqchin', 'наушник', 'airpods', 'air pro', 'atir', 'атир', 'parfum', 'духи', 'pristavka', 'playstation',
];
/** Qo'lda yozilgan nom telefonmi (brend yoki "pro max" so'zi bo'yicha) */
export function looksLikePhone(productName: string): boolean {
  const n = norm(productName);
  // "Samsung muzlatgich", "Xiaomi televizor" — brend telefonniki, lekin tovar turi boshqa: telefon emas
  if (allCategories().some((c) => !c.phone && n.includes(c.label.toLowerCase()))) return false;
  if (NON_PHONE_WORDS.some((w) => (' ' + n).includes(w))) return false;
  // "A07S 128GB", "S26 Ultra" — Samsung model kodi
  return PHONE_WORDS.some((w) => n.includes(w)) || /(^|[\s,(])[asас]\d{2}[a-z]?(\s|$|,)/.test(n);
}

/**
 * Tovarda IMEI bo'ladimi (egasi, 01.12.2026: maishiy texnika omborga IMEI'siz qabul qilinadi).
 * Telefon — katalog modeli, "Telefon" turi yoki nomi telefonga o'xshash; nomi bo'sh tovar ham telefon deb olinadi
 * (eski cheklarda nom yo'q — qoida bo'shashmasin). Qolgani (kir mashina, noutbuk, atir ...) — IMEI majburiy emas.
 */
export function needsImei(productName: string | null | undefined): boolean {
  const name = String(productName ?? '').trim();
  if (!name.replace(/[^\p{L}\p{N}]/gu, '')) return true;
  if (catalogPhoneOf(name)) return true;
  const cat = productCategoryOf(name);
  if (cat) return Boolean(cat.category.phone);
  return looksLikePhone(name);
}

/**
 * Chekdagi tovarlar katalog qoidasiga mosmi. `previous` berilsa (tahrir) — o'zgarmagan eski qatorlar
 * (nomi, rangi, xotirasi aynan bir xil) tekshirilmaydi: eski cheklarni boshqa maydon uchun tahrirlash to'xtamasin.
 */
export function productEntryProblem(
  items: { productName?: string | null; color?: string | null; storageGb?: string | null }[],
  previous: { productName?: string | null; color?: string | null; storageGb?: string | null }[] = [],
  models?: ProductModelRef[] | null
): string | null {
  const key = (x: { productName?: string | null; color?: string | null; storageGb?: string | null }) =>
    [norm(x.productName), norm(x.color), norm(x.storageGb)].join('|');
  const old = new Set(previous.map(key));
  for (const it of items) {
    if (old.has(key(it))) continue;
    const p = productItemProblem(it, models);
    if (p) return p;
  }
  return null;
}
