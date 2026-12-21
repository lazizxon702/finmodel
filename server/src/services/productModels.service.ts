/**
 * "Boshqa tovar" tugmalari ro'yxati (egasi, 19.12.2026): tovar nomi qo'lda yozilmaydi — tur + model tugmasi;
 * ro'yxatda yo'q tovar "Yangi tovar" bilan tugma qilib qo'shiladi va keyin hammaga chiqadi.
 * Saqlash: AppSetting `product_models` (JSON). Sxema o'zgarishi yo'q.
 */
import { randomUUID } from 'crypto';
import { prisma } from '../lib/prisma';
import { allCategories, productCategoryProblem, productModelProblem, setExtraCategories, type ProductModelRef } from './productCatalog';

const KEY = 'product_models';

export interface ProductModel extends ProductModelRef {
  id: string;
  active: boolean;
  createdBy: string | null;
  createdAt: string;
}

/** Boshlang'ich ro'yxat — 25.11–19.12 cheklarida uchragan tovarlar (tozalangan) */
const SEED: [string, string][] = [
  ['Kir mashina', 'LG'], ['Kir mashina', 'LG F2V5HS2S'], ['Kir mashina', 'Samsung'],
  ['Televizor', 'LG'], ['Televizor', 'LG 43NU900B6LA'], ['Televizor', 'Samsung'],
  ['Changyutgich', 'Samsung VCC8824H35'], ['Changyutgich', 'Samsung VCC882FH3P'],
  ['Noutbuk', 'MacBook'], ['Noutbuk', 'HP'], ['Noutbuk', 'Asus Vivobook'], ['Noutbuk', 'Acer Aspire 3'],
  ['Smart soat', 'Fitbit'], ['Smart soat', 'Fitbit Air'], ['Smart soat', 'Apple Watch'],
  ['Quloqchin', 'AirPods'], ['Planshet', 'iPad'], ["O'yin pristavkasi", 'PlayStation'],
  ['Atir', "Atirlar to'plami"], ['Dazmol', 'Dazmol'], ['Dazmol', 'Dazmol taxtasi'],
  ['Telefon', 'Redmi Note 13 Pro'], ['Telefon', 'Honor X8E'], ['Telefon', 'Samsung A07s'], ['Telefon', 'Samsung A08'], ['Telefon', 'Samsung S26 FE'],
];

export class ProductModelError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

async function load(): Promise<ProductModel[]> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  if (!row) {
    const now = new Date().toISOString();
    const seeded = SEED.map(([category, name]) => ({ id: randomUUID(), category, name, active: true, createdBy: null, createdAt: now }));
    await prisma.appSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: JSON.stringify(seeded), description: "Boshqa tovar tugmalari (tur + model)" },
      update: {},
    });
    return seeded;
  }
  try {
    const list = JSON.parse(row.value);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function save(list: ProductModel[]) {
  await prisma.appSetting.update({ where: { key: KEY }, data: { value: JSON.stringify(list) } });
}

// ---- Foydalanuvchi qo'shgan tovar turlari (AppSetting product_categories) ----
const CAT_KEY = 'product_categories';
export interface CustomCategory {
  label: string;
  active: boolean;
  createdBy: string | null;
  createdAt: string;
}
async function loadCategories(): Promise<CustomCategory[]> {
  const row = await prisma.appSetting.findUnique({ where: { key: CAT_KEY } });
  let list: CustomCategory[] = [];
  try {
    list = row ? JSON.parse(row.value) : [];
  } catch {
    list = [];
  }
  if (!Array.isArray(list)) list = [];
  setExtraCategories(list.filter((c) => c.active).map((c) => c.label));
  return list;
}
async function saveCategories(list: CustomCategory[]) {
  await prisma.appSetting.upsert({
    where: { key: CAT_KEY },
    create: { key: CAT_KEY, value: JSON.stringify(list), description: "Qo'shilgan tovar turlari" },
    update: { value: JSON.stringify(list) },
  });
  setExtraCategories(list.filter((c) => c.active).map((c) => c.label));
}
let catLoadedAt = 0;
/** Tur ro'yxatini xotiraga yuklaydi (1 daqiqa kesh) — IMEI/telefon tekshiruvlaridan oldin */
export async function ensureProductCategoriesLoaded() {
  if (Date.now() - catLoadedAt < 60_000) return;
  try {
    await loadCategories();
    catLoadedAt = Date.now();
  } catch {
    /* baza javob bermasa — ichki turlar bilan davom etadi */
  }
}

export async function addProductCategory(label: string, userId: string | null): Promise<string> {
  const list = await loadCategories();
  const clean = String(label ?? '').trim().replace(/\s+/g, ' ');
  const hidden = list.find((c) => !c.active && c.label.toLowerCase() === clean.toLowerCase());
  if (hidden) {
    hidden.active = true;
    await saveCategories(list);
    return hidden.label;
  }
  const problem = productCategoryProblem(clean, list.filter((c) => c.active).map((c) => c.label));
  if (problem) throw new ProductModelError(problem);
  list.push({ label: clean, active: true, createdBy: userId, createdAt: new Date().toISOString() });
  await saveCategories(list);
  catLoadedAt = Date.now();
  await prisma.auditLog
    .create({ data: { userId, entity: 'ProductCategory', entityId: clean, action: 'CREATE', newValues: { label: clean } as any } })
    .catch(() => undefined);
  return clean;
}

/** Qo'shilgan turni yashirish (faqat admin; ichki turlar yashirilmaydi; eski cheklar o'zgarmaydi) */
export async function hideProductCategory(label: string, userId: string | null) {
  const list = await loadCategories();
  const c = list.find((x) => x.active && x.label.toLowerCase() === String(label).trim().toLowerCase());
  if (!c) throw new ProductModelError("Bu turni o'chirib bo'lmaydi (ichki tur yoki topilmadi)", 404);
  c.active = false;
  await saveCategories(list);
  catLoadedAt = Date.now();
  await prisma.auditLog
    .create({ data: { userId, entity: 'ProductCategory', entityId: c.label, action: 'DELETE', oldValues: { label: c.label } as any } })
    .catch(() => undefined);
}

/** Forma uchun turlar: ichki + qo'shilganlar (`custom: true`) */
export async function listCategoriesForForm() {
  const custom = (await loadCategories()).filter((c) => c.active).map((c) => c.label);
  catLoadedAt = Date.now();
  return allCategories().map((c) => ({ ...c, custom: custom.includes(c.label) }));
}

/** Faol tugmalar (chek tekshiruvi va forma uchun). Yashirilgan turdagi modellar ham qoladi (eski tugmalar) */
export async function listProductModels(): Promise<ProductModel[]> {
  await ensureProductCategoriesLoaded();
  return (await load()).filter((m) => m.active);
}

export async function addProductModel(category: string, name: string, userId: string | null): Promise<ProductModel> {
  await ensureProductCategoriesLoaded();
  const list = await load();
  const problem = productModelProblem(category, name, list.filter((m) => m.active));
  if (problem) throw new ProductModelError(problem);
  await ensureProductCategoriesLoaded();
  const label = allCategories().find((c) => c.label.toLowerCase() === String(category).trim().toLowerCase())?.label;
  if (!label) throw new ProductModelError('Tovar turini tanlang');
  const clean = String(name).trim().replace(/\s+/g, ' ');
  // Avval yashirilgan bo'lsa — qayta yoqiladi
  const hidden = list.find((m) => !m.active && m.category === label && m.name.toLowerCase() === clean.toLowerCase());
  if (hidden) {
    hidden.active = true;
    await save(list);
    return hidden;
  }
  const item: ProductModel = { id: randomUUID(), category: label, name: clean, active: true, createdBy: userId, createdAt: new Date().toISOString() };
  list.push(item);
  await save(list);
  await prisma.auditLog
    .create({ data: { userId, entity: 'ProductModel', entityId: item.id, action: 'CREATE', newValues: item as any } })
    .catch(() => undefined);
  return item;
}

/** Noto'g'ri qo'shilgan tugmani yashirish (faqat admin; eski cheklar o'zgarmaydi) */
export async function hideProductModel(id: string, userId: string | null) {
  const list = await load();
  const m = list.find((x) => x.id === id);
  if (!m) throw new ProductModelError('Tovar topilmadi', 404);
  m.active = false;
  await save(list);
  await prisma.auditLog
    .create({ data: { userId, entity: 'ProductModel', entityId: id, action: 'DELETE', oldValues: m as any } })
    .catch(() => undefined);
}
