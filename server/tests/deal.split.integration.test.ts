/**
 * Chekni tovarlar bo'yicha bo'lish (dealSplit.service) — shartnoma raqami noyob bo'lgani uchun (23.11)
 * ajratilgan chekka asl raqam + yangi chek raqami yoziladi (14.12.2026: sotuv P2002 bilan yiqilardi). Faqat lokal baza.
 */
import 'dotenv/config';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { splitDealByItems } from '../src/services/dealSplit.service';

function isLocalDatabase(): boolean {
  const urls = [process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED].filter((u): u is string => !!u && !!u.trim());
  if (!urls.length) return false;
  return urls.every((u) => {
    try {
      return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(u).hostname);
    } catch {
      return false;
    }
  });
}
const LOCAL = isLocalDatabase();
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!LOCAL)('chekni tovarlar bo\'yicha bo\'lish (faqat lokal baza)', () => {
  const TAG = `zz_split_${Date.now()}`;
  const made: string[] = [];

  afterAll(async () => {
    await prisma.dealItem.deleteMany({ where: { dealId: { in: made } } });
    await prisma.storeLedgerEntry.deleteMany({ where: { dealId: { in: made } } }).catch(() => undefined);
    await prisma.trustLedgerEntry.deleteMany({ where: { dealId: { in: made } } }).catch(() => undefined);
    await prisma.deal.deleteMany({ where: { id: { in: made } } });
    await prisma.store.deleteMany({ where: { name: { startsWith: TAG } } });
    await prisma.provider.deleteMany({ where: { name: { startsWith: TAG } } });
  });

  it('shartnoma raqami bor chek bo\'linadi: yangi chekka "<raqam> (№N)", asl chekda raqam o\'zgarmaydi', async () => {
    const userId = (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))!.id;
    const store = await prisma.store.create({ data: { name: `${TAG}_store` } });
    const provider = await prisma.provider.create({ data: { name: `${TAG}_prov` } });
    const deal = await prisma.deal.create({
      data: {
        dealNumber: 993_000_000 + (Date.now() % 1_000_000), date: new Date('2001-06-26T07:00:00Z'), createdById: userId, sellerName: TAG,
        providerId: provider.id, storeId: store.id, customerName: `${TAG}_m`, withdrawnLimit: 10_000_000, calculatedAmount: 7_000_000,
        totalPurchaseCost: 8_000_000, approvalStatus: 'APPROVED', status: 'IN_WAREHOUSE', contractNumber: `${TAG}-K1`,
        items: { create: [{ productName: 'Samsung A57 128GB', quantity: 1, price: 4_000_000, position: 0 }, { productName: 'iWatch', quantity: 1, price: 4_000_000, position: 1 }] },
      },
      include: { items: true },
    });
    made.push(deal.id);
    const r = await splitDealByItems(deal.id, [deal.items[1].id], userId);
    made.push(r.newDealId);
    const created = await prisma.deal.findUnique({ where: { id: r.newDealId } });
    const orig = await prisma.deal.findUnique({ where: { id: deal.id } });
    expect(orig?.contractNumber).toBe(`${TAG}-K1`);
    expect(created?.contractNumber).toBe(`${TAG}-K1 (№${r.newDealNumber})`);
  });
});
