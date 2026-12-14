/**
 * BIR MARTALIK (egasi, 14.12.2026): "Media park Gorkiy dagi 12.12 gacha bo'lgan hamma tovarlarni omborga qo'sh".
 * TUZATISH (egasi): "dekabr oy o'ziniki [omborga], 11 oyniki sotilganga" — dekabr → IN_WAREHOUSE, noyabr → SOLD.
 * Do'koni Media park Gorkiy, sanasi 12.12.2026 gacha (shu kun ham), tasdiqlangan, holati "Kutilmoqda" (PENDING) / "Olish kerak" (NEED_TO_BUY),
 * sotuvga bog'lanmagan cheklar → "Omborda" (IN_WAREHOUSE). Foyda holat bilan qayta hisoblanadi (inventory /status yo'li kabi).
 * Standart dry-run; --apply bilan yozadi.
 */
import { DealStatus } from '@prisma/client';
import { prisma } from '../src/lib/prisma';
import { computeDealProfitForStatus } from '../src/services/sale.service';

const APPLY = process.argv.includes('--apply');
const DEC = new Date('2026-12-01T00:00:00+05:00');
const reasonOf = (st: DealStatus) => st === DealStatus.SOLD ? "Egasi buyrug'i (14.12.2026): Media park Gorkiy — noyabr tovarlari sotilgan" : "Egasi buyrug'i (14.12.2026): Media park Gorkiy — dekabr (12.12 gacha) tovarlari omborga qabul qilindi";

(async () => {
  const deals = await prisma.deal.findMany({
    where: {
      store: { name: { equals: 'Media park Gorkiy', mode: 'insensitive' } },
      date: { lt: new Date('2026-12-13T00:00:00+05:00') },
      approvalStatus: 'APPROVED',
      status: { in: [DealStatus.PENDING, DealStatus.NEED_TO_BUY] },
      saleId: null,
    },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    select: { id: true, dealNumber: true, date: true, status: true, profit: true, withdrawnLimit: true, items: { select: { productName: true } } },
  });
  let before = 0, after = 0, limit = 0;
  for (const d of deals) {
    const target = d.date < DEC ? DealStatus.SOLD : DealStatus.IN_WAREHOUSE;
    const pf: any = (await computeDealProfitForStatus(d.id, target)) || {};
    const newProfit = pf.profit !== undefined ? Number(pf.profit) : Number(d.profit);
    before += Number(d.profit); after += newProfit; limit += Number(d.withdrawnLimit);
    console.log(`#${d.dealNumber} ${d.date.toISOString().slice(0, 10)} ${d.status} → ${target} | foyda ${Number(d.profit)} → ${newProfit} | ${d.items.map((i) => i.productName).join('; ')}`);
    if (APPLY) {
      await prisma.deal.update({ where: { id: d.id, saleId: null }, data: { status: target, statusChangeReason: reasonOf(target), ...pf } });
    }
  }
  console.log(`\n${APPLY ? 'YOZILDI' : 'DRY-RUN'}: ${deals.length} chek, limit ${limit}, foyda ${before} → ${after}`);
  await prisma.$disconnect();
})();
