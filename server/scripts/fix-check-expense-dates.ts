/**
 * Chek chiqimlari sanasini CHEK SANASIGA keltirish (egasi, 08.12.2026): tasdiqlash keyingi kuni bo'lgani uchun
 * DDS'da boshqa kunga tushib qolgan "chek uchun mijozga to'lov" (DEAL_CHECK) va "Yaxlitlash farqi" (DEAL_ROUNDING) yozuvlari.
 * Faqat chek bilan BIR OY ichidagi yozuvlar (oy almashgan holatlarga tegilmaydi); summa va hisob o'zgarmaydi — kassa qoldig'i o'zgarmaydi.
 *   tsrun scripts/fix-check-expense-dates.ts [--from=YYYY-MM-DD] [--apply]     (standart: dry-run, 2026-12-01 dan)
 */
import { prisma } from '../src/lib/prisma';
import { tashkentMonthKey } from '../src/services/calculation.service';

const apply = process.argv.includes('--apply');
const from = (process.argv.find((a) => a.startsWith('--from=')) || '--from=2026-12-01').slice(7);
const day = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/ | /g, ' ');

(async () => {
  const start = new Date(`${from}T00:00:00+05:00`);
  const rows = await prisma.ddsTransaction.findMany({
    where: { source: { in: ['DEAL_CHECK', 'DEAL_ROUNDING'] }, dealId: { not: null }, dateTime: { gte: start } },
    select: { id: true, txNumber: true, dateTime: true, amount: true, source: true, deal: { select: { dealNumber: true, date: true } } },
    orderBy: { dateTime: 'asc' },
  });
  const todo = rows.filter(
    (r) => r.deal && r.deal.date >= start && day(r.dateTime) !== day(r.deal.date) && tashkentMonthKey(r.dateTime) === tashkentMonthKey(r.deal.date)
  );
  const skippedOtherMonth = rows.filter((r) => r.deal && day(r.dateTime) !== day(r.deal.date) && tashkentMonthKey(r.dateTime) !== tashkentMonthKey(r.deal.date)).length;
  console.log(`${apply ? 'APPLY' : 'DRY-RUN'}: ${from} dan ${rows.length} ta chek yozuvi; sanasi chek sanasidan farq qiladi: ${todo.length} ta, jami ${fmt(todo.reduce((s, r) => s + Number(r.amount), 0))}`);
  console.log(`oy almashgani uchun tegilmaydi: ${skippedOtherMonth} ta`);
  const moves = new Map<string, { n: number; s: number }>();
  for (const r of todo) {
    const k = `${day(r.dateTime)} → ${day(r.deal!.date)}`;
    const g = moves.get(k) || { n: 0, s: 0 };
    g.n++; g.s += Number(r.amount); moves.set(k, g);
  }
  for (const [k, g] of [...moves.entries()].sort()) console.log(`  ${k}: ${g.n} ta, ${fmt(g.s)}`);
  for (const r of todo) console.log(`   ${r.txNumber} #${r.deal!.dealNumber} ${fmt(Number(r.amount)).padStart(12)}  ${day(r.dateTime)} → ${day(r.deal!.date)}`);
  if (apply && todo.length) {
    await prisma.$transaction(todo.map((r) => prisma.ddsTransaction.update({ where: { id: r.id }, data: { dateTime: r.deal!.date } })), { timeout: 60_000 });
    console.log(`yozildi: ${todo.length} ta`);
  }
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
