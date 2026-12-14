/**
 * Qaysi do'kondan tovar kelishi kerak (egasi, 14.12.2026). Faqat o'qiydi.
 * Tovar kelmagan = tasdiqlangan (yoki tasdiq kutayotgan) chek, holati Kutilmoqda / Olish kerak / Yo'lda, sotuvga bog'lanmagan.
 * Ishlatish: tsrun scripts/report-awaiting-goods-xlsx.ts <fayl.xlsx>
 */
import ExcelJS from 'exceljs';
import { prisma } from '../src/lib/prisma';

const LABEL: Record<string, string> = { PENDING: 'Kutilmoqda', NEED_TO_BUY: 'Sotib olish kerak', IN_TRANSIT: "Yo'lda" };
const out = process.argv[2] || '../backups/tovar-kelishi-kerak.xlsx';

(async () => {
  const deals = await prisma.deal.findMany({
    where: { approvalStatus: { in: ['APPROVED', 'PENDING_APPROVAL'] }, status: { in: ['PENDING', 'NEED_TO_BUY', 'IN_TRANSIT'] }, saleId: null },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    include: { store: true, provider: true, agency: true, agent: true, items: { orderBy: { position: 'asc' } } },
  });
  const now = Date.now();
  const rows = deals.map((d) => ({
    store: d.store?.name || "Do'kon yo'q",
    no: d.dealNumber,
    date: d.date,
    days: Math.max(0, Math.floor((now - d.date.getTime()) / 86_400_000)),
    status: LABEL[d.status] || d.status,
    approval: d.approvalStatus === 'APPROVED' ? 'Tasdiqlangan' : 'Tasdiq kutilmoqda',
    provider: d.provider?.name || '',
    agency: d.agency?.name || '',
    operator: d.agent?.name || '',
    customer: d.customerName || '',
    goods: d.items.length ? d.items.map((i) => [i.productName, i.storageGb ? `${i.storageGb}GB` : '', i.color || '', (i.quantity || 1) > 1 ? `${i.quantity} dona` : ''].filter(Boolean).join(' ')).join('; ') : d.productName || '',
    qty: d.items.length ? d.items.reduce((s, i) => s + (i.quantity || 1), 0) : 1,
    limit: Number(d.withdrawnLimit) || 0,
    toCustomer: Number(d.calculatedAmount) || 0,
    cost: Number(d.totalPurchaseCost) || 0,
  }));

  const wb = new ExcelJS.Workbook();
  const money = '#,##0';
  const head = (ws: ExcelJS.Worksheet) => { ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }]; };

  // Xulosa — do'kon bo'yicha
  const ws1 = wb.addWorksheet('Xulosa');
  ws1.columns = [
    { header: "Do'kon", key: 'store', width: 28 }, { header: 'Cheklar', key: 'n', width: 10 }, { header: 'Tovar (dona)', key: 'qty', width: 12 },
    { header: 'Eng eski chek sanasi', key: 'oldest', width: 18 }, { header: 'Eng uzoq kutish (kun)', key: 'maxDays', width: 18 },
    { header: 'Yechilgan limit', key: 'limit', width: 16, style: { numFmt: money } }, { header: 'Xarid xarajati', key: 'cost', width: 16, style: { numFmt: money } },
  ];
  const by = new Map<string, any>();
  for (const r of rows) {
    const g = by.get(r.store) || { store: r.store, n: 0, qty: 0, oldest: r.date, maxDays: 0, limit: 0, cost: 0 };
    g.n++; g.qty += r.qty; g.limit += r.limit; g.cost += r.cost; if (r.date < g.oldest) g.oldest = r.date; g.maxDays = Math.max(g.maxDays, r.days);
    by.set(r.store, g);
  }
  const groups = [...by.values()].sort((a, b) => b.limit - a.limit);
  for (const g of groups) ws1.addRow({ ...g, oldest: g.oldest.toISOString().slice(0, 10).split('-').reverse().join('.') });
  const tot = ws1.addRow({ store: 'JAMI', n: rows.length, qty: rows.reduce((s, r) => s + r.qty, 0), limit: rows.reduce((s, r) => s + r.limit, 0), cost: rows.reduce((s, r) => s + r.cost, 0) });
  tot.font = { bold: true };
  head(ws1);

  const cols = [
    { header: "Do'kon", key: 'store', width: 24 }, { header: 'Chek №', key: 'no', width: 9 }, { header: 'Sana', key: 'dateS', width: 11 },
    { header: 'Kutmoqda (kun)', key: 'days', width: 13 }, { header: 'Holat', key: 'status', width: 16 }, { header: 'Tasdiq', key: 'approval', width: 16 },
    { header: 'Provayder', key: 'provider', width: 16 }, { header: 'Agent', key: 'agency', width: 14 }, { header: 'Operator', key: 'operator', width: 16 },
    { header: 'Mijoz', key: 'customer', width: 24 }, { header: 'Tovar', key: 'goods', width: 50 }, { header: 'Dona', key: 'qty', width: 7 },
    { header: 'Yechilgan limit', key: 'limit', width: 15, style: { numFmt: money } }, { header: 'Mijozga berilgan', key: 'toCustomer', width: 15, style: { numFmt: money } },
    { header: 'Xarid xarajati', key: 'cost', width: 15, style: { numFmt: money } },
  ];
  const fmt = (r: (typeof rows)[number]) => ({ ...r, dateS: r.date.toISOString().slice(0, 10).split('-').reverse().join('.') });

  const ws2 = wb.addWorksheet('Hamma cheklar');
  ws2.columns = cols as any;
  for (const r of [...rows].sort((a, b) => a.store.localeCompare(b.store) || a.date.getTime() - b.date.getTime())) ws2.addRow(fmt(r));
  head(ws2); ws2.autoFilter = { from: 'A1', to: 'O1' };

  for (const g of groups) {
    const name = g.store.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    const ws = wb.addWorksheet(name);
    ws.columns = cols as any;
    for (const r of rows.filter((r) => r.store === g.store)) ws.addRow(fmt(r));
    head(ws);
  }
  await wb.xlsx.writeFile(out);
  console.log(out, rows.length, 'chek');
  for (const g of groups) console.log(g.store, g.n, g.qty, g.limit, g.maxDays);
  await prisma.$disconnect();
})();
