/**
 * FAQAT O'QIYDI. Oy chiqimlari tahlili: DDS chiqimlari (kategoriya/manba/kun bo'yicha) va
 * DDS'ga chiqim bo'lib yozilMAGAN cheklar (tasdiq kutayotgan, rad etilgan, Qodir aka, chiqimsiz tasdiqlangan).
 *   tsrun scripts/report-dec-expense.ts [YYYY-MM]
 */
import { prisma } from '../src/lib/prisma';
import { isQodirStore, tashkentDayRange } from '../src/services/calculation.service';

const ym = process.argv[2] || '2026-12';
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/ | /g, ' ');
const dayOf = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);

(async () => {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const { start, end } = tashkentDayRange(`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`);

  const dds = await prisma.ddsTransaction.findMany({
    where: { type: 'EXPENSE', dateTime: { gte: start, lte: end } },
    select: { txNumber: true, dateTime: true, amount: true, categoryName: true, source: true, account: true, dealId: true, description: true },
    orderBy: { dateTime: 'asc' },
  });
  const sum = (a: { amount: any }[]) => a.reduce((s, x) => s + Number(x.amount), 0);
  console.log(`\n=== ${ym} DDS CHIQIMLARI: ${dds.length} ta, jami ${fmt(sum(dds))} ===`);
  const group = (key: (x: (typeof dds)[number]) => string) => {
    const mp = new Map<string, { n: number; s: number }>();
    for (const x of dds) { const k = key(x); const g = mp.get(k) || { n: 0, s: 0 }; g.n++; g.s += Number(x.amount); mp.set(k, g); }
    return [...mp.entries()].sort((a, b) => b[1].s - a[1].s);
  };
  console.log('\n-- kategoriya bo\'yicha');
  for (const [k, g] of group((x) => x.categoryName || '—')) console.log(`  ${fmt(g.s).padStart(15)}  ${String(g.n).padStart(4)} ta  ${k}`);
  console.log('\n-- manba bo\'yicha');
  for (const [k, g] of group((x) => String(x.source))) console.log(`  ${fmt(g.s).padStart(15)}  ${String(g.n).padStart(4)} ta  ${k}`);
  console.log('\n-- hisob bo\'yicha');
  for (const [k, g] of group((x) => String(x.account))) console.log(`  ${fmt(g.s).padStart(15)}  ${String(g.n).padStart(4)} ta  ${k}`);
  console.log('\n-- kun bo\'yicha');
  for (const [k, g] of group((x) => dayOf(x.dateTime)).sort((a, b) => a[0].localeCompare(b[0]))) console.log(`  ${k}  ${fmt(g.s).padStart(15)}  ${g.n} ta`);

  const deals = await prisma.deal.findMany({
    where: { date: { gte: start, lte: end } },
    select: {
      id: true, dealNumber: true, date: true, approvalStatus: true, calculatedAmount: true, actualPaidAmount: true, agentAmount: true,
      withdrawnLimit: true, customerName: true, store: { select: { name: true } }, provider: { select: { name: true } },
    },
    orderBy: { dealNumber: 'asc' },
  });
  const ddsByDeal = await prisma.ddsTransaction.findMany({
    where: { dealId: { in: deals.map((d) => d.id) }, type: 'EXPENSE' },
    select: { dealId: true, amount: true, dateTime: true, source: true },
  });
  const paidFor = (id: string) => ddsByDeal.filter((x) => x.dealId === id);
  console.log(`\n=== ${ym} CHEKLAR: ${deals.length} ta, mijozga jami ${fmt(deals.reduce((s, d) => s + Number(d.calculatedAmount), 0))} ===`);
  const buckets: Record<string, typeof deals> = { 'Tasdiq kutmoqda': [], 'Rad etilgan': [], 'Qodir aka (chiqim yozilmaydi)': [], 'Tasdiqlangan, chiqimi YO\'Q': [], 'Tasdiqlangan, chiqimi bor': [] };
  for (const d of deals) {
    const has = paidFor(d.id).length > 0;
    if (d.approvalStatus === 'PENDING_APPROVAL') buckets['Tasdiq kutmoqda'].push(d);
    else if (d.approvalStatus === 'REJECTED') buckets['Rad etilgan'].push(d);
    else if (has) buckets['Tasdiqlangan, chiqimi bor'].push(d);
    else if (isQodirStore(d.store?.name)) buckets['Qodir aka (chiqim yozilmaydi)'].push(d);
    else buckets['Tasdiqlangan, chiqimi YO\'Q'].push(d);
  }
  for (const [k, list] of Object.entries(buckets)) {
    const s = list.reduce((a, d) => a + Number(d.calculatedAmount), 0);
    const ag = list.reduce((a, d) => a + Number(d.agentAmount), 0);
    console.log(`\n-- ${k}: ${list.length} ta, mijozga ${fmt(s)}, agent ulushi ${fmt(ag)}`);
    if (k !== 'Tasdiqlangan, chiqimi bor') {
      for (const d of list) console.log(`   #${d.dealNumber} ${dayOf(d.date)} ${fmt(Number(d.calculatedAmount)).padStart(13)}  ${d.store?.name || '—'} / ${d.provider?.name || '—'}`);
    }
  }
  // Chiqimi boshqa oyga tushgan yoki summasi farq qiladigan cheklar
  const okList = buckets['Tasdiqlangan, chiqimi bor'];
  let diffTotal = 0;
  console.log('\n-- chiqim summasi chekdan farq qiladi yoki boshqa oyga yozilgan');
  for (const d of okList) {
    const rows = paidFor(d.id);
    const inMonth = rows.filter((x) => x.dateTime >= start! && x.dateTime <= end!).reduce((s, x) => s + Number(x.amount), 0);
    const all = rows.reduce((s, x) => s + Number(x.amount), 0);
    const calc = Number(d.calculatedAmount);
    if (Math.abs(inMonth - calc) > 1) {
      diffTotal += calc - inMonth;
      console.log(`   #${d.dealNumber} chek ${fmt(calc)}, shu oy DDS ${fmt(inMonth)}, jami DDS ${fmt(all)}`);
    }
  }
  console.log(`   farq jami: ${fmt(diffTotal)}`);
  // Shu oyda DDS chiqimi bor, lekin cheki boshqa oyniki
  const other = dds.filter((x) => x.dealId && !deals.some((d) => d.id === x.dealId));
  console.log(`\n-- shu oy DDS chiqimi, cheki boshqa oyniki: ${other.length} ta, ${fmt(sum(other))}`);
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
