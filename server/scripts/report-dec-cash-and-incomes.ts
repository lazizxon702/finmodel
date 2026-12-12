/**
 * FAQAT O'QIYDI (egasi so'rovi 12.12.2026):
 *  1) Dekabr kassasi: har hisob (naqd/karta/hisob-raqam) bo'yicha boshlang'ich qoldiq, kirim, chiqim, ichki o'tkazma, qoldiq + jami.
 *  2) 01–10.12 kirimlari ro'yxati (o'chirish rejasi uchun): TX-1624 va TX-1578 dan tashqari; har biri nimaga bog'langanini ko'rsatadi.
 *   tsrun scripts/report-dec-cash-and-incomes.ts [xlsx]
 */
import 'dotenv/config';
import ExcelJS from 'exceljs';
import { prisma } from '../src/lib/prisma';
import { getCashOpening } from '../src/services/ledger.service';

const KEEP = ['TX-1624', 'TX-1578'];
const ACC: Record<string, string> = { CASH: 'Naqd', BANK_CARD: 'Karta', SETTLEMENT_ACCOUNT: 'Hisob-raqam' };
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/\s/g, ' ');
const loc = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
const MONEY = '#,##0';

(async () => {
  const out = process.argv[2];
  const from = new Date('2026-12-01T00:00:00+05:00');
  const to = new Date('2027-01-01T00:00:00+05:00');
  const opening = await getCashOpening();
  const rows = await prisma.ddsTransaction.findMany({ where: { dateTime: { gte: from, lt: to } }, orderBy: { dateTime: 'asc' } });
  console.log(`=== DEKABR KASSASI (01.12 – bugun), ${rows.length} yozuv ===`);
  const acc: Record<string, { open: number; inc: number; exp: number; trIn: number; trOut: number }> = {};
  for (const a of Object.keys(ACC)) acc[a] = { open: Number(opening[a] || 0), inc: 0, exp: 0, trIn: 0, trOut: 0 };
  for (const r of rows) {
    const a = acc[r.account];
    const amt = Number(r.amount);
    if (r.transferPairId) (r.type === 'INCOME' ? (a.trIn += amt) : (a.trOut += amt));
    else if (r.type === 'INCOME') a.inc += amt;
    else a.exp += amt;
  }
  const lines: (string | number)[][] = [];
  const T = { open: 0, inc: 0, exp: 0, tr: 0, close: 0 };
  for (const [k, a] of Object.entries(acc)) {
    const close = a.open + a.inc - a.exp + a.trIn - a.trOut;
    lines.push([ACC[k], a.open, a.inc, a.exp, a.trIn - a.trOut, close]);
    T.open += a.open; T.inc += a.inc; T.exp += a.exp; T.tr += a.trIn - a.trOut; T.close += close;
    console.log(`${ACC[k].padEnd(12)} boshl. ${fmt(a.open)} | kirim ${fmt(a.inc)} | chiqim ${fmt(a.exp)} | o'tkazma ${fmt(a.trIn - a.trOut)} | qoldiq ${fmt(close)}`);
  }
  lines.push(['JAMI', T.open, T.inc, T.exp, T.tr, T.close]);
  console.log(`JAMI         boshl. ${fmt(T.open)} | kirim ${fmt(T.inc)} | chiqim ${fmt(T.exp)} | o'tkazma ${fmt(T.tr)} | qoldiq ${fmt(T.close)}`);

  // 2) 01–10.12 kirimlari
  const delTo = new Date('2026-12-11T00:00:00+05:00');
  const incomes = await prisma.ddsTransaction.findMany({
    where: { type: 'INCOME', dateTime: { gte: from, lt: delTo } },
    orderBy: { dateTime: 'asc' },
    include: { salePayment: { select: { id: true, sale: { select: { saleNumber: true } } } }, links: { select: { id: true } } },
  });
  const trust = await prisma.trustLedgerEntry.findMany({ where: { ddsTransactionId: { in: incomes.map((x) => x.id) } }, select: { ddsTransactionId: true } });
  const store = await prisma.storeLedgerEntry.findMany({ where: { ddsTransactionId: { in: incomes.map((x) => x.id) } }, select: { ddsTransactionId: true } });
  const tag = (x: (typeof incomes)[number]) => {
    const t: string[] = [];
    if (x.salePayment) t.push(`sotuv №${x.salePayment.sale?.saleNumber} to'lovi`);
    if (trust.some((e) => e.ddsTransactionId === x.id)) t.push('Trust daftari');
    if (store.some((e) => e.ddsTransactionId === x.id)) t.push("do'kon daftari");
    if (x.transferPairId) t.push("ichki o'tkazma");
    if (x.stornoOfId) t.push('storno yozuvi');
    if (x.stornedAt) t.push('storno qilingan');
    if (x.dealId) t.push('chekka bog\'langan');
    if (x.links.length) t.push('chek/qarz bog\'lanishi');
    return t.join(', ');
  };
  const keep = incomes.filter((x) => KEEP.includes(String(x.txNumber)));
  const del = incomes.filter((x) => !KEEP.includes(String(x.txNumber)));
  console.log(`\n=== 01–10.12 KIRIMLARI: ${incomes.length} ta, ${fmt(incomes.reduce((s, x) => s + Number(x.amount), 0))} ===`);
  console.log(`QOLADI (${keep.length}):`);
  for (const x of keep) console.log(`  ${x.txNumber} ${loc(x.dateTime)} ${fmt(Number(x.amount))} ${ACC[x.account]} ${x.categoryName} — ${x.description} [${x.source}] ${tag(x)}`);
  const missing = KEEP.filter((k) => !incomes.some((x) => x.txNumber === k));
  if (missing.length) {
    const other = await prisma.ddsTransaction.findMany({ where: { txNumber: { in: missing } } as any });
    for (const x of other) console.log(`  DIQQAT: ${x.txNumber} bu oraliqdagi kirim emas — ${x.type} ${loc(x.dateTime)} ${fmt(Number(x.amount))} ${x.categoryName} — ${x.description}`);
    for (const k of missing.filter((m) => !other.some((o) => o.txNumber === m))) console.log(`  DIQQAT: ${k} bazada topilmadi`);
  }
  console.log(`O'CHIRILADI (${del.length}), jami ${fmt(del.reduce((s, x) => s + Number(x.amount), 0))}:`);
  const byAcc: Record<string, number> = {};
  for (const x of del) byAcc[x.account] = (byAcc[x.account] || 0) + Number(x.amount);
  console.log('  hisob bo\'yicha:', Object.entries(byAcc).map(([a, s]) => `${ACC[a]} ${fmt(s)}`).join(', '));
  const bySrc = new Map<string, { n: number; s: number }>();
  for (const x of del) { const k = `${x.source} | ${tag(x) || 'bog\'liqsiz'}`; const g = bySrc.get(k) || { n: 0, s: 0 }; g.n++; g.s += Number(x.amount); bySrc.set(k, g); }
  for (const [k, g] of bySrc) console.log(`  ${String(g.n).padStart(3)} ta ${fmt(g.s).padStart(14)}  ${k}`);
  for (const x of del) console.log(`  - ${x.txNumber} ${loc(x.dateTime)} ${fmt(Number(x.amount)).padStart(13)} ${ACC[x.account]} ${x.categoryName} — ${(x.description || '').slice(0, 60)} ${tag(x) ? '[' + tag(x) + ']' : ''}`);

  if (out) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Dekabr kassa');
    ws.addRow(['Hisob', "Boshlang'ich qoldiq (01.12)", 'Kirim', 'Chiqim', "Ichki o'tkazma (±)", 'Qoldiq']).font = { bold: true };
    for (const l of lines) { const r = ws.addRow(l); for (let i = 2; i <= 6; i++) r.getCell(i).numFmt = MONEY; if (l[0] === 'JAMI') r.font = { bold: true }; }
    [16, 24, 18, 18, 18, 18].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    const ws2 = wb.addWorksheet("01–10.12 kirimlari");
    ws2.addRow(['Holat', 'TX', 'Sana', 'Summa', 'Hisob', 'Modda', 'Izoh', 'Manba', "Bog'liqligi"]).font = { bold: true };
    for (const x of [...keep, ...del]) {
      const r = ws2.addRow([KEEP.includes(String(x.txNumber)) ? 'QOLADI' : "O'chiriladi", x.txNumber, loc(x.dateTime), Number(x.amount), ACC[x.account], x.categoryName, x.description, x.source, tag(x)]);
      r.getCell(4).numFmt = MONEY;
    }
    [12, 10, 17, 15, 12, 30, 50, 14, 30].forEach((w, i) => (ws2.getColumn(i + 1).width = w));
    await wb.xlsx.writeFile(out);
    console.log('\nyozildi:', out);
  }
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
