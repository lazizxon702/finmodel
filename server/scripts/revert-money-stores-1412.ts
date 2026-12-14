/**
 * BIR MARTALIK (egasi, 14.12.2026 "Ha, qaytar"): money-stores-to-received-1412 bilan "Pul tushdi" qilingan 108 chekni
 * zaxiradagi oldingi holatga (status, statusChangeReason) qaytaradi. Faqat hali bizning izohimiz turgan cheklar. Standart dry-run; --apply.
 */
import fs from 'fs';
import { prisma } from '../src/lib/prisma';
const APPLY = process.argv.includes('--apply');
const MARK = "Egasi buyrug'i (14.12.2026): bu do'kondan tovar kelmaydi";
(async () => {
  const old: any[] = JSON.parse(fs.readFileSync('../backups/money-stores-before-1412.json', 'utf8'));
  let n = 0, skip = 0; const by: Record<string, number> = {};
  for (const o of old) {
    const cur = await prisma.deal.findUnique({ where: { id: o.id }, select: { status: true, statusChangeReason: true } });
    if (!cur || cur.status !== 'MONEY_RECEIVED' || !(cur.statusChangeReason || '').startsWith(MARK)) { skip++; continue; }
    n++; by[o.status] = (by[o.status] || 0) + 1;
    if (APPLY) await prisma.deal.update({ where: { id: o.id }, data: { status: o.status, statusChangeReason: o.statusChangeReason } });
  }
  console.log(`${APPLY ? 'YOZILDI' : 'DRY-RUN'}: ${n} chek qaytariladi`, by, 'o\'tkazib yuborildi:', skip);
  await prisma.$disconnect();
})();
