/**
 * "Boshqa tovar" tugmalari ro'yxati (egasi, 19.12.2026): tovar nomi qo'lda yozilmaydi — tur + model tugmasi;
 * ro'yxatda yo'q tovar "Yangi tovar" bilan tugma qilib qo'shiladi va keyin hammaga chiqadi.
 * Saqlash: AppSetting `product_models` (JSON). Sxema o'zgarishi yo'q.
 */
import { randomUUID } from 'crypto';
import { prisma } from '../lib/prisma';
import { PRODUCT_CATEGORIES, productModelProblem, type ProductModelRef } from './productCatalog';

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

/** Faol tugmalar (chek tekshiruvi va forma uchun) */
export async function listProductModels(): Promise<ProductModel[]> {
  return (await load()).filter((m) => m.active);
}

export async function addProductModel(category: string, name: string, userId: string | null): Promise<ProductModel> {
  const list = await load();
  const problem = productModelProblem(category, name, list.filter((m) => m.active));
  if (problem) throw new ProductModelError(problem);
  const label = PRODUCT_CATEGORIES.find((c) => c.label.toLowerCase() === String(category).trim().toLowerCase())!.label;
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
