/**
 * BIR MARTALIK (egasi, 14.12.2026): "Novza RB, Alif RB, Split RB, Novza, Umida, Trust, Iman — shulardan tovar kelmaydi", keyin "Ha, o'tkaz".
 * Shu do'konlarning dekabr (01.12 dan) cheklari, holati Kutilmoqda / Olish kerak / Yo'lda, sotuvga bog'lanmagan → "Pul tushdi" (MONEY_RECEIVED).
 * FAQAT holat yoziladi — foyda O'ZGARMAYDI (qayta hisoblansa eski cheklarga yangi sxema qo'llanib, foyda ~51 mln kamayardi; egasi qayta hisobni to'xtatgan). Standart dry-run; --apply bilan yozadi; --backup=<fayl> oldingi holatni saqlaydi.
 */
import fs from 'fs';
import { DealStatus } from '@prisma/client';
import { prisma } from '../src/lib/prisma';
import { computeDealProfitForStatus } from '../src/services/sale.service';

const APPLY = process.argv.includes('--apply');
const BACKUP = process.argv.find((a) => a.startsWith('--backup='))?.slice(9);
const STORES = ['Novza RB', 'Alif RB', 'Split RB', 'Novza', 'Umida', 'Trust', 'Iman'];
const REASON = "Egasi buyrug'i (14.12.2026): bu do'kondan tovar kelmaydi — pul bilan hisob-kitob";

(async () => {
  const where = {
    store: { name: { in: STORES, mode: 'insensitive' as const } },
    date: { gte: new Date('2026-12-01T00:00:00+05:00') },
    status: { in: [DealStatus.PENDING, DealStatus.NEED_TO_BUY, DealStatus.IN_TRANSIT] },
    saleId: null,
  };
  if (BACKUP) { fs.writeFileSync(BACKUP, JSON.stringify(await prisma.deal.findMany({ where }), null, 1)); console.log('zaxira:', BACKUP); }
  const deals = await prisma.deal.findMany({ where, orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }], select: { id: true, dealNumber: true, date: true, status: true, approvalStatus: true, profit: true, store: { select: { name: true } } } });
  let before = 0, after = 0; const by: Record<string, number> = {};
  for (const d of deals) {
    const pf: any = (await computeDealProfitForStatus(d.id, DealStatus.MONEY_RECEIVED)) || {};
    const np = pf.profit !== undefined ? Number(pf.profit) : Number(d.profit);
    before += Number(d.profit); after += np; by[d.store!.name] = (by[d.store!.name] || 0) + 1;
    if (false && Math.abs(np - Number(d.profit)) > 0.5) console.log(`#${d.dealNumber} ${d.store!.name} foyda ${Number(d.profit)} → ${np}`);
    if (APPLY) await prisma.deal.update({ where: { id: d.id, saleId: null }, data: { status: DealStatus.MONEY_RECEIVED, statusChangeReason: REASON } });
  }
  console.log(by, deals.filter((d) => d.approvalStatus !== 'APPROVED').length, 'tasdiq kutayotgan');
  console.log(`${APPLY ? 'YOZILDI' : 'DRY-RUN'}: ${deals.length} chek → MONEY_RECEIVED, foyda ${before} → ${after}`);
  await prisma.$disconnect();
})();
