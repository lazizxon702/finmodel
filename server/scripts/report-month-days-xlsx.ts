/**
 * Bir oyning cheklari KUNMA-KUN, har kun alohida varaqda (FAQAT O'QIYDI) — egasi so'rovi bilan Google Sheets'ga yuklash uchun.
 *   tsrun scripts/report-month-days-xlsx.ts <chiqish.xlsx> [YYYY-MM]   (standart 2026-11)
 * Varaqlar: "Jami" (har kun: cheklar soni, yechilgan limit) + har kun uchun varaq (oxirgi qatorda jami).
 * Kun — Toshkent vaqti bo'yicha chek sanasi. Rad etilgan cheklar ro'yxatda turadi, lekin jamiga QO'SHILMAYDI.
 */
import 'dotenv/config';
import ExcelJS from 'exceljs';
import { prisma } from '../src/lib/prisma';

const APPROVAL: Record<string, string> = { APPROVED: 'Tasdiqlangan', PENDING_APPROVAL: 'Tasdiq kutmoqda', REJECTED: 'Rad etilgan' };
const MONEY = '#,##0';
const n = (v: unknown) => Number(v) || 0;
const ymdOf = (d: Date) => new Date(d.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);

function head(ws: ExcelJS.Worksheet, cols: [string, number][]) {
  ws.columns = cols.map(([header, width]) => ({ header, width }));
  const r = ws.getRow(1);
  r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

async function main() {
  const out = process.argv[2];
  if (!out || out.startsWith('--')) throw new Error('chiqish fayli kerak');
  const ym = process.argv[3] || '2026-11';
  if (!/^\d{4}-\d{2}$/.test(ym)) throw new Error('oy: YYYY-MM');
  const [y, m] = ym.split('-').map(Number);
  const from = new Date(`${ym}-01T00:00:00+05:00`);
  const to = new Date(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01T00:00:00+05:00`);
  const deals = await prisma.deal.findMany({
    where: { date: { gte: from, lt: to } },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    include: {
      store: { select: { name: true } }, provider: { select: { name: true } }, agency: { select: { name: true } },
      agent: { select: { name: true } }, items: { orderBy: { position: 'asc' } },
    },
  });
  const byDay = new Map<string, typeof deals>();
  for (const d of deals) {
    const k = ymdOf(d.date);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k)!.push(d);
  }

  const wb = new ExcelJS.Workbook();
  const sum = wb.addWorksheet('Jami');
  head(sum, [['Sana', 12], ['Cheklar soni', 13], ['Yechilgan limit', 18], ['Mijozga berilgan', 18], ['Agentga', 16], ['Foyda', 16], ['Rad etilgan (soni)', 17], ['Rad etilgan limit', 17]]);
  const T = { c: 0, lim: 0, pay: 0, ag: 0, pr: 0, rc: 0, rl: 0 };
  const days = new Date(to.getTime() - 1 + 5 * 3600 * 1000).getUTCDate();
  for (let day = 1; day <= days; day++) {
    const k = `${ym}-${String(day).padStart(2, '0')}`;
    const label = `${String(day).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
    const list = byDay.get(k) || [];
    const ws = wb.addWorksheet(label);
    head(ws, [
      ['Chek', 8], ['Do\'kon', 22], ['Provayder', 16], ['Agent', 13], ['Operator', 16], ['Mijoz', 26], ['Tovar', 40],
      ['Yechilgan limit', 16], ['Diskont %', 9], ['Mijozga berilgan', 16], ['Agentga', 13], ['Foyda', 13], ['Tasdiq', 15],
    ]);
    const s = { c: 0, lim: 0, pay: 0, ag: 0, pr: 0, rc: 0, rl: 0 };
    for (const d of list) {
      const prod = d.items.length ? d.items.map((i) => [i.productName, i.color].filter(Boolean).join(' ') + ((i.quantity || 1) > 1 ? ` ×${i.quantity}` : '')).join('; ') : d.productName || '';
      ws.addRow([
        `#${d.dealNumber}`, d.store?.name || '', d.provider?.name || '', d.agency?.name || '', d.agent?.name || '', d.customerName || '', prod,
        n(d.withdrawnLimit), Math.round(n(d.purchaseDiscountPct) * 1000) / 10, n(d.calculatedAmount), n(d.agentAmount), n(d.profit), APPROVAL[d.approvalStatus] || d.approvalStatus,
      ]);
      if (d.approvalStatus === 'REJECTED') { s.rc++; s.rl += n(d.withdrawnLimit); continue; }
      s.c++; s.lim += n(d.withdrawnLimit); s.pay += n(d.calculatedAmount); s.ag += n(d.agentAmount); s.pr += n(d.profit);
    }
    const tr = ws.addRow([`JAMI (${s.c} ta chek)`, '', '', '', '', '', '', s.lim, '', s.pay, s.ag, s.pr, s.rc ? `rad etilgan ${s.rc} ta kirmaydi` : '']);
    tr.font = { bold: true };
    tr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    for (const c of [8, 10, 11, 12]) ws.getColumn(c).numFmt = MONEY;
    sum.addRow([label + '.' + y, s.c, s.lim, s.pay, s.ag, s.pr, s.rc, s.rl]);
    (Object.keys(T) as (keyof typeof T)[]).forEach((key) => (T[key] += s[key]));
    console.log(`${label}: ${String(s.c).padStart(3)} ta  ${s.lim.toLocaleString('ru-RU')}`);
  }
  const tr = sum.addRow(['JAMI', T.c, T.lim, T.pay, T.ag, T.pr, T.rc, T.rl]);
  tr.font = { bold: true };
  tr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
  for (const c of [3, 4, 5, 6, 8]) sum.getColumn(c).numFmt = MONEY;
  await wb.xlsx.writeFile(out);
  console.log(`JAMI: ${T.c} ta chek, yechilgan limit ${T.lim.toLocaleString('ru-RU')}; rad etilgan ${T.rc} ta (${T.rl.toLocaleString('ru-RU')})`);
  console.log('Saqlandi:', out);
}

main().catch((e) => { console.error('Xato:', e?.message || e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
