/**
 * Operatorlar reytingi — har kun alohida, yechilgan limit bo'yicha (FAQAT O'QIYDI; egasi so'rovi 12.12.2026).
 *   tsrun scripts/report-operator-rating-xlsx.ts <chiqish.xlsx> <dan YYYY-MM-DD> <gacha YYYY-MM-DD>
 * Varaqlar: "Jami" (butun davr) + har kun. Operator = chekdagi operator (Agent yozuvi), Jamoa = agentlik.
 * Rad etilgan cheklar hisobga KIRMAYDI; tasdiq kutayotganlar kiradi (alohida ustunda soni ko'rsatiladi).
 */
import 'dotenv/config';
import ExcelJS from 'exceljs';
import { prisma } from '../src/lib/prisma';

const MONEY = '#,##0';
const ymdOf = (d: Date) => new Date(d.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const dm = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}`;

type Row = { op: string; team: string; count: number; pending: number; limit: number };

function rank(list: { agent: { name: string } | null; agency: { name: string } | null; withdrawnLimit: unknown; approvalStatus: string }[]) {
  const m = new Map<string, Row>();
  for (const d of list) {
    const op = d.agent?.name?.trim() || '(operator yozilmagan)';
    const team = d.agency?.name?.trim() || '—';
    const k = `${op}|${team}`;
    const r = m.get(k) || { op, team, count: 0, pending: 0, limit: 0 };
    r.count++;
    if (d.approvalStatus === 'PENDING_APPROVAL') r.pending++;
    r.limit += Number(d.withdrawnLimit) || 0;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.limit - a.limit || b.count - a.count);
}

function sheet(wb: ExcelJS.Workbook, name: string, title: string, rows: Row[]) {
  const ws = wb.addWorksheet(name);
  ws.addRow([title]).font = { bold: true, size: 13 };
  const total = rows.reduce((s, r) => s + r.limit, 0);
  const cnt = rows.reduce((s, r) => s + r.count, 0);
  ws.addRow([`Jami: ${cnt} ta chek, yechilgan limit ${Math.round(total).toLocaleString('ru-RU')} so'm, ${rows.length} ta operator`]);
  ws.addRow([]);
  const h = ws.addRow(["O'rin", 'Operator', 'Jamoa (agent)', 'Cheklar soni', 'Shundan tasdiq kutmoqda', 'Yechilgan limit', 'Ulushi %']);
  h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  h.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } }));
  rows.forEach((r, i) => {
    const row = ws.addRow([i + 1, r.op, r.team, r.count, r.pending || '', Math.round(r.limit), total ? Math.round((r.limit / total) * 1000) / 10 : 0]);
    row.getCell(6).numFmt = MONEY;
    if (i < 3) row.font = { bold: true };
  });
  const t = ws.addRow(['', 'JAMI', '', cnt, rows.reduce((s, r) => s + r.pending, 0) || '', Math.round(total), 100]);
  t.font = { bold: true };
  t.getCell(6).numFmt = MONEY;
  [7, 26, 18, 13, 22, 18, 10].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: 'frozen', ySplit: 4 }];
}

async function main() {
  const [out, fromYmd, toYmd] = process.argv.slice(2);
  if (!out || !/^\d{4}-\d{2}-\d{2}$/.test(fromYmd || '') || !/^\d{4}-\d{2}-\d{2}$/.test(toYmd || '')) {
    throw new Error('foydalanish: <chiqish.xlsx> <YYYY-MM-DD> <YYYY-MM-DD>');
  }
  const from = new Date(`${fromYmd}T00:00:00+05:00`);
  const to = new Date(new Date(`${toYmd}T00:00:00+05:00`).getTime() + 24 * 3600 * 1000);
  const deals = await prisma.deal.findMany({
    where: { date: { gte: from, lt: to }, approvalStatus: { not: 'REJECTED' } },
    select: { date: true, withdrawnLimit: true, approvalStatus: true, agent: { select: { name: true } }, agency: { select: { name: true } } },
  });
  const wb = new ExcelJS.Workbook();
  sheet(wb, 'Jami', `Operatorlar reytingi ${dm(fromYmd)}–${dm(toYmd)} (yechilgan limit bo'yicha)`, rank(deals));
  for (let t = from.getTime(); t < to.getTime(); t += 24 * 3600 * 1000) {
    const ymd = ymdOf(new Date(t));
    const list = deals.filter((d) => ymdOf(d.date) === ymd);
    sheet(wb, dm(ymd), `${dm(ymd)}.${ymd.slice(0, 4)} — operatorlar reytingi`, rank(list));
    const r = rank(list);
    console.log(`${ymd}: ${list.length} chek, ${r.length} operator; top-3: ${r.slice(0, 3).map((x) => `${x.op} (${x.team}) ${Math.round(x.limit).toLocaleString('ru-RU')}`).join('; ')}`);
  }
  await wb.xlsx.writeFile(out);
  console.log('yozildi:', out);
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e?.message || e); process.exit(1); });
