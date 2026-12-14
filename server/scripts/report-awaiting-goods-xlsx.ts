/**
 * Qaysi do'kondan tovar kelishi kerak (egasi, 14.12.2026). Faqat o'qiydi.
 * Tovar kelmagan = tasdiqlangan (yoki tasdiq kutayotgan) chek, holati Kutilmoqda / Olish kerak / Yo'lda, sotuvga bog'lanmagan.
 * Ishlatish: tsrun scripts/report-awaiting-goods-xlsx.ts <fayl.xlsx>
 */
import ExcelJS from 'exceljs';
import { prisma } from '../src/lib/prisma';

const LABEL: Record<string, string> = { PENDING: 'Kutilmoqda', NEED_TO_BUY: 'Sotib olish kerak', IN_TRANSIT: "Yo'lda" };
const out = process.argv[2] || '../backups/tovar-kelishi-kerak.xlsx';
// --exclude="Novza RB,Trust" — tovar kelmaydigan do'konlar (egasi 14.12: pul bilan hisob-kitob)
const excludeArg = (process.argv.find((a) => a.startsWith('--exclude='))?.slice(10) || '').split(',').map((x) => x.trim()).filter(Boolean);
// --all-dates="Маргилон Медиа парк" — shu do'konlar sanadan qat'i nazar (hamma kutilayotgan tovarlari)
const allDatesArg = (process.argv.find((a) => a.startsWith('--all-dates='))?.slice(12) || '').split(',').map((x) => x.trim()).filter(Boolean);
const fromArg = process.argv.find((a) => a.startsWith('--from='))?.slice(7); // YYYY-MM-DD

(async () => {
  const deals = await prisma.deal.findMany({
    where: { approvalStatus: { in: ['APPROVED', 'PENDING_APPROVAL'] }, status: { in: ['PENDING', 'NEED_TO_BUY', 'IN_TRANSIT'] }, saleId: null, ...(excludeArg.length ? { NOT: { store: { name: { in: excludeArg, mode: 'insensitive' as const } } } } : {}), ...(fromArg ? (allDatesArg.length ? { OR: [{ date: { gte: new Date(fromArg + 'T00:00:00+05:00') } }, { store: { name: { in: allDatesArg, mode: 'insensitive' as const } } }] } : { date: { gte: new Date(fromArg + 'T00:00:00+05:00') } }) : {}) },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    include: { store: true, provider: true, agency: true, agent: true, items: { orderBy: { position: 'asc' } } },
  });
  const now = Date.now();
  const itemRows = deals.flatMap((d) => {
    const its = d.items.length ? d.items : [{ productName: d.productName, storageGb: null, color: null, quantity: 1, imei1: d.imeiBarcode } as any];
    return its.map((i: any) => ({
      store: d.store?.name || "Do'kon yo'q", no: d.dealNumber, date: d.date, days: Math.max(0, Math.floor((Date.now() - d.date.getTime()) / 86_400_000)),
      status: LABEL[d.status] || d.status, provider: d.provider?.name || '', customer: d.customerName || '',
      product: (i.productName || '').trim() || "NOMI YOZILMAGAN", memory: i.storageGb ? (/^\d+$/.test(String(i.storageGb).trim()) ? i.storageGb + ' GB' : String(i.storageGb)) : '', color: i.color || '', qty: i.quantity || 1, imei: i.imei1 || '',
      limit: Number(d.withdrawnLimit) || 0,
    }));
  });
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

  const dS = (x: Date) => x.toISOString().slice(0, 10).split('-').reverse().join('.');
  const itemCols = [
    { header: "Do'kon", key: 'store', width: 24 }, { header: 'Tovar nomi', key: 'product', width: 40 }, { header: 'Xotira', key: 'memory', width: 9 }, { header: 'Rang', key: 'color', width: 14 },
    { header: 'Dona', key: 'qty', width: 7 }, { header: 'Chek №', key: 'no', width: 9 }, { header: 'Sana', key: 'dateS', width: 11 }, { header: 'Kutmoqda (kun)', key: 'days', width: 13 },
    { header: 'Holat', key: 'status', width: 16 }, { header: 'Provayder', key: 'provider', width: 16 }, { header: 'Mijoz', key: 'customer', width: 24 }, { header: 'IMEI', key: 'imei', width: 17 },
    { header: 'Chek limiti', key: 'limit', width: 15, style: { numFmt: money } },
  ];
  const wsT = wb.addWorksheet('Tovarlar');
  wsT.columns = itemCols as any;
  for (const r of [...itemRows].sort((a, b) => a.store.localeCompare(b.store) || a.product.localeCompare(b.product) || a.date.getTime() - b.date.getTime())) wsT.addRow({ ...r, dateS: dS(r.date) });
  head(wsT); wsT.autoFilter = { from: 'A1', to: 'M1' };
  const wsP = wb.addWorksheet("Tovar bo'yicha");
  wsP.columns = [{ header: "Do'kon", key: 'store', width: 24 }, { header: 'Tovar nomi', key: 'product', width: 40 }, { header: 'Xotira', key: 'memory', width: 9 }, { header: 'Rang', key: 'color', width: 14 }, { header: 'Dona', key: 'qty', width: 7 }, { header: 'Cheklar', key: 'nos', width: 40 }] as any;
  const agg = new Map<string, any>();
  for (const r of itemRows) { const k = [r.store, r.product.toLowerCase(), r.memory, r.color.toLowerCase()].join('|'); const g = agg.get(k) || { store: r.store, product: r.product, memory: r.memory, color: r.color, qty: 0, nos: [] as number[] }; g.qty += r.qty; g.nos.push(r.no); agg.set(k, g); }
  for (const g of [...agg.values()].sort((a, b) => a.store.localeCompare(b.store) || b.qty - a.qty)) wsP.addRow({ ...g, nos: g.nos.map((n: number) => '#' + n).join(', ') });
  head(wsP); wsP.autoFilter = { from: 'A1', to: 'F1' };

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
    ws.columns = itemCols as any;
    for (const r of itemRows.filter((r) => r.store === g.store)) ws.addRow({ ...r, dateS: dS(r.date) });
    head(ws);
  }
  await wb.xlsx.writeFile(out);
  console.log(out, rows.length, 'chek');
  for (const g of groups) console.log(g.store, g.n, g.qty, g.limit, g.maxDays);
  await prisma.$disconnect();
})();
