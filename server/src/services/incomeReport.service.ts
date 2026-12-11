/**
 * Kirim hisobotlari (Kirim TZ, 11.12.2026) — 5 ta hisobot, FAQAT O'QIYDI:
 *   1) tur bo'yicha; 2) kontragent bo'yicha; 3) cheklar foydasi (hisoblangan / pul tushgan);
 *   4) bog'lanmagan pullar; 5) provayderlar (kutilgan − tushgan).
 * Hamma yig'indidan chiqariladi: storno juftlari (stornedAt / stornoOfId), ichki o'tkazmalar (transferPairId), summasi 0 yozuvlar.
 * Foyda formulasi bu yerda HISOBLANMAYDI — chekda saqlangan `Deal.profit` o'zicha olinadi.
 */
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { INCOME_TYPES, formatTashkentDateTime, incomeTypeOf, tashkentDayRange } from './calculation.service';
import { buyerOfCounterparty, paidByDeals, providerDeals, serializeDebtCard } from './incomeLink.service';

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v: unknown) => Number(v) || 0;
const norm = (s: unknown) => String(s || '').trim().toLowerCase();

export const UNTYPED_LABEL = 'Turi belgilanmagan';
export const REPORT_ACCOUNTS = ['CASH', 'BANK_CARD', 'SETTLEMENT_ACCOUNT'];
export const REPORT_STATUSES = ['all', 'review', 'confirmed'];
/** "Bog'lanmagan pullar" hisobotiga kiradigan turlar (sotuv / chek / qarzga bog'lanishi kerak bo'lganlar) */
export const LINKABLE_TYPES = ['SALE', 'PROVIDER_RETURN', 'CASH_FOR_GOODS', 'DAFTAR', 'DEBT_REPAYMENT'];
const ACCOUNT_UZ: Record<string, string> = { CASH: 'Kassa (naqd)', BANK_CARD: 'Karta', SETTLEMENT_ACCOUNT: 'Hisob-raqam' };
const DEBT_KIND_UZ: Record<string, string> = { THEY_OWE: 'Bizga qarzdor', WE_OWE: 'Biz olgan qarz', CAPITAL: 'Investitsiya' };

export interface ReportPeriod {
  startDate?: string;
  endDate?: string;
}

const typeLabel = (code: string | null) => (code ? incomeTypeOf(code)?.label || code : UNTYPED_LABEL);

/** Hisobotga kiradigan kirimlar: storno, ichki o'tkazma va 0 summali yozuvlarsiz */
function incomeWhere(p: ReportPeriod): Prisma.DdsTransactionWhereInput {
  const range = tashkentDayRange(p.startDate, p.endDate);
  return {
    type: 'INCOME',
    stornedAt: null,
    stornoOfId: null,
    transferPairId: null,
    amount: { gt: 0 },
    ...(range.start || range.end ? { dateTime: { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) } } : {}),
  };
}

// ─────────────────────────── 1) Tur bo'yicha ───────────────────────────

export async function incomeByType(p: ReportPeriod & { account?: string; status?: string }) {
  const status = REPORT_STATUSES.includes(String(p.status)) ? String(p.status) : 'all';
  const where: Prisma.DdsTransactionWhereInput = {
    ...incomeWhere(p),
    ...(p.account ? { account: p.account as any } : {}),
    ...(status === 'review' ? { needsReview: true } : status === 'confirmed' ? { needsReview: false } : {}),
  };
  const groups = await prisma.ddsTransaction.groupBy({
    by: ['incomeType', 'incomeSubtype'],
    where,
    _sum: { amount: true },
    _count: { _all: true },
  });

  type Row = { code: string | null; label: string; pnl: boolean; total: number; count: number; subtypes: { name: string | null; total: number; count: number }[] };
  const byCode = new Map<string, Row>();
  for (const g of groups) {
    const code = g.incomeType && g.incomeType.trim() ? g.incomeType.trim().toUpperCase() : null;
    const key = code || '';
    let row = byCode.get(key);
    if (!row) {
      row = { code, label: typeLabel(code), pnl: !!(code && incomeTypeOf(code)?.pnl), total: 0, count: 0, subtypes: [] };
      byCode.set(key, row);
    }
    const total = num(g._sum.amount);
    row.total = r2(row.total + total);
    row.count += g._count._all;
    // Turi yo'q yozuvlar bitta qatorda — kichik turga bo'linmaydi
    if (code) row.subtypes.push({ name: g.incomeSubtype || null, total: r2(total), count: g._count._all });
  }
  const order = INCOME_TYPES.map((t) => t.code);
  const pos = (r: Row) => (r.code === null ? 9999 : order.indexOf(r.code) === -1 ? 9000 : order.indexOf(r.code));
  const types = [...byCode.values()].sort((a, b) => pos(a) - pos(b) || String(a.code).localeCompare(String(b.code)));
  for (const t of types) t.subtypes.sort((a, b) => b.total - a.total);

  const sum = (rows: Row[]) => r2(rows.reduce((s, r) => s + r.total, 0));
  const typed = types.filter((t) => t.code !== null);
  return {
    startDate: p.startDate || null,
    endDate: p.endDate || null,
    account: p.account || null,
    status,
    types,
    totals: {
      total: sum(types),
      count: types.reduce((s, r) => s + r.count, 0),
      /** P&L daromadi (pnl turlar: 1–4) */
      pnl: sum(typed.filter((t) => t.pnl)),
      /** P&L ga kirmaydi (qarz, investitsiya, boshqa) */
      nonPnl: sum(typed.filter((t) => !t.pnl)),
      /** Turi belgilanmagan kirimlar — ikkala guruhga ham qo'shilmagan */
      untyped: sum(types.filter((t) => t.code === null)),
    },
  };
}

// ─────────────────────────── 2) Kontragent bo'yicha ───────────────────────────

async function openDebtCards(counterpartyId?: string) {
  const cards = await prisma.debtCard.findMany({
    where: { closedAt: null, ...(counterpartyId ? { counterpartyId } : {}) },
    orderBy: { createdAt: 'asc' },
  });
  return cards.map((c) => serializeDebtCard(c));
}

/** Bitta kontragent: davrdagi kirimlari, xaridor bo'lsa — olgan tovari / to'lagani / hozirgi qarzi, ochiq qarz kartochkalari */
export async function incomeByCounterparty(p: ReportPeriod & { counterpartyId: string }) {
  const cp = await prisma.counterparty.findUnique({ where: { id: p.counterpartyId } });
  if (!cp) return null;
  const rows = await prisma.ddsTransaction.findMany({
    where: { ...incomeWhere(p), counterpartyId: cp.id },
    orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }],
    select: {
      id: true, txNumber: true, dateTime: true, incomeType: true, incomeSubtype: true, account: true, amount: true, description: true,
      needsReview: true, links: { select: { kind: true, dealId: true, debtCardId: true, amount: true } },
    },
  });
  const dealIds = [...new Set(rows.flatMap((r) => r.links.map((l) => l.dealId)).filter((x): x is string => !!x))];
  const cardIds = [...new Set(rows.flatMap((r) => r.links.map((l) => l.debtCardId)).filter((x): x is string => !!x))];
  const [deals, cards] = await Promise.all([
    prisma.deal.findMany({ where: { id: { in: dealIds } }, select: { id: true, dealNumber: true } }),
    prisma.debtCard.findMany({ where: { id: { in: cardIds } }, select: { id: true, kind: true, title: true } }),
  ]);
  const dealNo = new Map(deals.map((d) => [d.id, d.dealNumber]));
  const cardOf = new Map(cards.map((c) => [c.id, c]));

  const incomes = rows.map((r) => ({
    id: r.id,
    txNumber: r.txNumber,
    date: r.dateTime,
    incomeType: r.incomeType,
    typeLabel: typeLabel(r.incomeType),
    incomeSubtype: r.incomeSubtype,
    account: r.account as string,
    amount: num(r.amount),
    description: r.description,
    needsReview: r.needsReview,
    links: r.links.map((l) => ({
      kind: l.kind,
      dealId: l.dealId,
      dealNumber: l.dealId ? dealNo.get(l.dealId) ?? null : null,
      debtCardId: l.debtCardId,
      debtCardKind: l.debtCardId ? cardOf.get(l.debtCardId)?.kind ?? null : null,
      debtCardTitle: l.debtCardId ? cardOf.get(l.debtCardId)?.title ?? null : null,
      amount: num(l.amount),
    })),
  }));

  // Xaridor: davrda olgan tovari (sotuv narxi, sotuv sanasi bo'yicha), davrda to'lagani (sotuv to'lovlari), hozirgi qarzi
  const b = await buyerOfCounterparty(cp);
  let buyer: { id: string; name: string; goodsTaken: number; salesCount: number; paid: number; debtNow: number; debtSalesCount: number } | null = null;
  if (b) {
    const range = tashkentDayRange(p.startDate, p.endDate);
    const dateIn = range.start || range.end ? { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) } : undefined;
    const [goods, pays] = await Promise.all([
      prisma.sale.aggregate({ where: { buyerId: b.id, ...(dateIn ? { saleDate: dateIn } : {}) }, _sum: { totalPrice: true }, _count: { _all: true } }),
      prisma.salePayment.aggregate({ where: { sale: { buyerId: b.id }, ...(dateIn ? { date: dateIn } : {}) }, _sum: { amount: true } }),
    ]);
    buyer = {
      id: b.id, name: b.name, goodsTaken: num(goods._sum.totalPrice), salesCount: goods._count._all, paid: num(pays._sum.amount),
      debtNow: b.debt, debtSalesCount: b.salesCount,
    };
  }

  return {
    startDate: p.startDate || null,
    endDate: p.endDate || null,
    counterparty: { id: cp.id, name: cp.name, group: cp.group },
    incomes,
    totalPaid: r2(incomes.reduce((s, r) => s + r.amount, 0)),
    buyer,
    debtCards: await openDebtCards(cp.id),
  };
}

/** Hamma kontragentlar: davrdagi kirimi, sotuv qarzi (xaridor bo'lsa), ochiq qarz kartochkalari qoldig'i */
export async function incomeCounterpartySummary(p: ReportPeriod) {
  const [cps, sums, buyers, saleDebts, cards] = await Promise.all([
    prisma.counterparty.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, group: true, buyerId: true, isActive: true } }),
    prisma.ddsTransaction.groupBy({ by: ['counterpartyId'], where: { ...incomeWhere(p), counterpartyId: { not: null } }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.buyer.findMany({ select: { id: true, name: true } }),
    prisma.sale.groupBy({ by: ['buyerId'], where: { debtRemainder: { gt: 0 } }, _sum: { debtRemainder: true } }),
    openDebtCards(),
  ]);
  const sumOf = new Map(sums.map((s) => [s.counterpartyId as string, { total: num(s._sum.amount), count: s._count._all }]));
  const buyerById = new Map(buyers.map((b) => [b.id, b]));
  const buyerByName = new Map(buyers.map((b) => [norm(b.name), b]));
  const debtOf = new Map(saleDebts.map((s) => [s.buyerId, num(s._sum.debtRemainder)]));

  const rows = cps.map((cp) => {
    // buyerOfCounterparty bilan bir xil qoida: bog'langan xaridor, bo'lmasa nomi bir xil
    const b = cp.buyerId ? buyerById.get(cp.buyerId) : buyerByName.get(norm(cp.name));
    const own = cards.filter((c) => c.counterpartyId === cp.id);
    const left = (kind: string) => r2(own.filter((c) => c.kind === kind).reduce((s, c) => s + c.left, 0));
    return {
      id: cp.id, name: cp.name, group: cp.group, isActive: cp.isActive,
      incomeTotal: r2(sumOf.get(cp.id)?.total || 0),
      incomeCount: sumOf.get(cp.id)?.count || 0,
      isBuyer: !!b,
      saleDebt: b ? r2(debtOf.get(b.id) || 0) : null,
      theyOwe: left('THEY_OWE'),
      weOwe: left('WE_OWE'),
      capital: left('CAPITAL'),
    };
  });
  const t = (k: 'incomeTotal' | 'theyOwe' | 'weOwe' | 'capital') => r2(rows.reduce((s, r) => s + r[k], 0));
  return {
    startDate: p.startDate || null,
    endDate: p.endDate || null,
    rows,
    totals: { incomeTotal: t('incomeTotal'), saleDebt: r2(rows.reduce((s, r) => s + (r.saleDebt || 0), 0)), theyOwe: t('theyOwe'), weOwe: t('weOwe'), capital: t('capital') },
  };
}

// ─────────────────────────── 3) Cheklar foydasi ───────────────────────────

export async function chequeProfit(p: ReportPeriod & { providerId?: string; storeId?: string }) {
  const range = tashkentDayRange(p.startDate, p.endDate);
  const list = await prisma.deal.findMany({
    where: {
      approvalStatus: 'APPROVED',
      ...(range.start || range.end ? { date: { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) } } : {}),
      ...(p.providerId ? { providerId: p.providerId } : {}),
      ...(p.storeId ? { storeId: p.storeId } : {}),
    },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    select: {
      id: true, dealNumber: true, date: true, customerName: true, withdrawnLimit: true, profit: true, providerId: true, storeId: true,
      provider: { select: { name: true } }, store: { select: { name: true } },
    },
  });
  const paid = await paidByDeals(list.map((d) => d.id));

  const deals = list.map((d) => {
    const received = r2(paid.get(d.id) || 0);
    return {
      dealId: d.id, dealNumber: d.dealNumber, date: d.date, customerName: d.customerName,
      providerId: d.providerId, providerName: d.provider?.name || '', storeId: d.storeId, storeName: d.store?.name || '',
      withdrawnLimit: num(d.withdrawnLimit),
      /** Chekda saqlangan kompaniya foydasi (qayta hisoblanmaydi) */
      profit: num(d.profit),
      received,
      /** Kutilmoqda: chekka hech qanday pul bog'lanmagan */
      waiting: !(received > 0),
    };
  });

  type Group = { providerId: string; providerName: string; storeId: string; storeName: string; count: number; withdrawnLimit: number; profit: number; received: number; waitingCount: number; waitingProfit: number };
  const map = new Map<string, Group>();
  for (const d of deals) {
    const key = `${d.providerId}|${d.storeId}`;
    let g = map.get(key);
    if (!g) {
      g = { providerId: d.providerId, providerName: d.providerName, storeId: d.storeId, storeName: d.storeName, count: 0, withdrawnLimit: 0, profit: 0, received: 0, waitingCount: 0, waitingProfit: 0 };
      map.set(key, g);
    }
    g.count += 1;
    g.withdrawnLimit = r2(g.withdrawnLimit + d.withdrawnLimit);
    g.profit = r2(g.profit + d.profit);
    g.received = r2(g.received + d.received);
    if (d.waiting) {
      g.waitingCount += 1;
      g.waitingProfit = r2(g.waitingProfit + d.profit);
    }
  }
  const groups = [...map.values()].sort((a, b) => a.providerName.localeCompare(b.providerName) || a.storeName.localeCompare(b.storeName));
  const t = (k: 'count' | 'withdrawnLimit' | 'profit' | 'received' | 'waitingCount' | 'waitingProfit') => r2(groups.reduce((s, g) => s + g[k], 0));
  return {
    startDate: p.startDate || null,
    endDate: p.endDate || null,
    groups,
    deals,
    totals: { count: t('count'), withdrawnLimit: t('withdrawnLimit'), profit: t('profit'), received: t('received'), waitingCount: t('waitingCount'), waitingProfit: t('waitingProfit') },
  };
}

// ─────────────────────────── 4) Bog'lanmagan pullar ───────────────────────────

const UNLINKED_SELECT = {
  id: true, txNumber: true, dateTime: true, incomeType: true, incomeSubtype: true, account: true, amount: true, description: true,
  needsReview: true, reviewReason: true, counterpartyId: true, counterparty: { select: { name: true } }, _count: { select: { links: true } },
} satisfies Prisma.DdsTransactionSelect;

export async function unlinkedIncomes(p: ReportPeriod & { counterpartyId?: string }) {
  const base: Prisma.DdsTransactionWhereInput = { ...incomeWhere(p), ...(p.counterpartyId ? { counterpartyId: p.counterpartyId } : {}) };
  const [unlinkedRows, reviewRows] = await Promise.all([
    prisma.ddsTransaction.findMany({
      where: { ...base, incomeType: { in: LINKABLE_TYPES }, links: { none: {} }, source: { not: 'SALE_PAYMENT' } },
      orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }],
      select: UNLINKED_SELECT,
    }),
    prisma.ddsTransaction.findMany({ where: { ...base, needsReview: true }, orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }], select: UNLINKED_SELECT }),
  ]);
  const ser = (r: (typeof unlinkedRows)[number]) => ({
    id: r.id, txNumber: r.txNumber, date: r.dateTime, incomeType: r.incomeType, typeLabel: typeLabel(r.incomeType), incomeSubtype: r.incomeSubtype,
    counterpartyId: r.counterpartyId, counterpartyName: r.counterparty?.name || null, account: r.account as string, amount: num(r.amount),
    description: r.description, needsReview: r.needsReview, reviewReason: r.reviewReason, linked: r._count.links > 0,
  });
  const unlinked = unlinkedRows.map(ser);
  const review = reviewRows.map(ser);
  const sum = (rows: { amount: number }[]) => r2(rows.reduce((s, r) => s + r.amount, 0));
  return {
    startDate: p.startDate || null,
    endDate: p.endDate || null,
    unlinked,
    review,
    totals: { unlinkedTotal: sum(unlinked), unlinkedCount: unlinked.length, reviewTotal: sum(review), reviewCount: review.length },
  };
}

// ─────────────────────────── 5) Provayderlar ───────────────────────────

export async function providersReport(p: ReportPeriod) {
  const range = tashkentDayRange(p.startDate, p.endDate);
  const cps = await prisma.counterparty.findMany({ where: { group: 'PROVIDER' }, orderBy: { name: 'asc' } });
  const rows = [];
  for (const cp of cps) {
    const deals = await providerDeals(cp, { from: range.start, to: range.end });
    const returnPct = cp.returnPct === null || cp.returnPct === undefined ? null : Number(cp.returnPct);
    const expected = r2(deals.reduce((s, d) => s + d.expected, 0));
    const received = r2(deals.reduce((s, d) => s + d.paid, 0));
    rows.push({
      id: cp.id, name: cp.name, isActive: cp.isActive,
      /** 0.87 = 87%; null — foiz kiritilmagan (kutilgan summa chekdagi "mijozga berilgan summa" bo'yicha olinadi) */
      returnPct,
      returnPctSet: !!(returnPct && returnPct > 0),
      count: deals.length,
      withdrawnLimit: r2(deals.reduce((s, d) => s + d.withdrawnLimit, 0)),
      expected,
      received,
      difference: r2(expected - received),
      unpaidCount: deals.filter((d) => d.left > 0.5).length,
    });
  }
  const t = (k: 'count' | 'withdrawnLimit' | 'expected' | 'received' | 'difference' | 'unpaidCount') => r2(rows.reduce((s, r) => s + r[k], 0));
  return {
    startDate: p.startDate || null,
    endDate: p.endDate || null,
    rows,
    totals: { count: t('count'), withdrawnLimit: t('withdrawnLimit'), expected: t('expected'), received: t('received'), difference: t('difference'), unpaidCount: t('unpaidCount') },
    missingPct: rows.filter((r) => !r.returnPctSet).map((r) => r.name),
  };
}

// ─────────────────────────── Excel ───────────────────────────

type Cell = string | number | null;
export interface SheetDef {
  name: string;
  headers: string[];
  rows: Cell[][];
  /** Oxirgi qalin qator ("Jami") */
  total?: Cell[];
}

const MONEY_FMT = '#,##0';

/** Varaqlardan Excel kitobi: sarlavha qalin, sonlar son bo'lib yoziladi, "Jami" qatori qalin */
export function buildWorkbook(sheets: SheetDef[]): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31));
    ws.addRow(s.headers).font = { bold: true };
    for (const r of s.rows) ws.addRow(r);
    if (s.total) ws.addRow(s.total).font = { bold: true };
    s.headers.forEach((h, i) => {
      const col = ws.getColumn(i + 1);
      let max = h.length;
      for (const r of [...s.rows, ...(s.total ? [s.total] : [])]) max = Math.max(max, String(r[i] ?? '').length);
      col.width = Math.min(50, Math.max(10, max + 3));
      if ([...s.rows, ...(s.total ? [s.total] : [])].some((r) => typeof r[i] === 'number')) col.numFmt = MONEY_FMT;
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
  return wb;
}

const dt = (d: Date | string | null) => formatTashkentDateTime(d);
const acc = (a: string) => ACCOUNT_UZ[a] || a;
const pctText = (v: number | null) => (v && v > 0 ? `${r2(v * 100)}%` : 'foiz kiritilmagan');

export function byTypeSheets(d: Awaited<ReturnType<typeof incomeByType>>): SheetDef[] {
  const rows: Cell[][] = [];
  for (const t of d.types) {
    rows.push([t.label, '', t.pnl ? 'Ha' : t.code ? "Yo'q" : '—', t.count, t.total]);
    for (const s of t.subtypes) if (s.name) rows.push(['', s.name, '', s.count, s.total]);
  }
  rows.push(['P&L daromadi', '', '', null, d.totals.pnl], ['P&L ga kirmaydi', '', '', null, d.totals.nonPnl], [UNTYPED_LABEL, '', '', null, d.totals.untyped]);
  return [{ name: "Tur bo'yicha", headers: ['Kirim turi', 'Kichik tur', 'P&L daromadi', 'Soni', "Summa (so'm)"], rows, total: ['Jami', '', '', d.totals.count, d.totals.total] }];
}

export function byCounterpartySheets(d: NonNullable<Awaited<ReturnType<typeof incomeByCounterparty>>>): SheetDef[] {
  const linkText = (l: (typeof d.incomes)[number]['links'][number]) =>
    l.kind === 'DEAL' ? `Chek #${l.dealNumber ?? '?'}: ${l.amount}` : `${DEBT_KIND_UZ[String(l.debtCardKind)] || 'Qarz'}: ${l.amount}`;
  const sheets: SheetDef[] = [
    {
      name: 'Kirimlar',
      headers: ['Sana', 'Operatsiya', 'Kirim turi', 'Kichik tur', 'Hisob', "Summa (so'm)", "Bog'langan", 'Izoh'],
      rows: d.incomes.map((r) => [dt(r.date), r.txNumber, r.typeLabel, r.incomeSubtype || '', acc(r.account), r.amount, r.links.map(linkText).join('; '), r.description || '']),
      total: [`Jami — ${d.counterparty.name}`, '', '', '', '', d.totalPaid, '', ''],
    },
  ];
  const info: Cell[][] = [];
  if (d.buyer) {
    info.push(['Davrda olgan tovari (sotuv narxi)', d.buyer.goodsTaken], ["Davrda to'lagan (sotuv to'lovlari)", d.buyer.paid], ['Hozirgi sotuv qarzi', d.buyer.debtNow]);
  }
  for (const c of d.debtCards) info.push([`${DEBT_KIND_UZ[c.kind] || c.kind}${c.title ? ` — ${c.title}` : ''} (qoldiq)`, c.left]);
  if (info.length) sheets.push({ name: 'Qarz holati', headers: ["Ko'rsatkich", "Summa (so'm)"], rows: info });
  return sheets;
}

export function counterpartySummarySheets(d: Awaited<ReturnType<typeof incomeCounterpartySummary>>): SheetDef[] {
  return [{
    name: 'Kontragentlar',
    headers: ['Kontragent', 'Guruh', 'Davrdagi kirim', 'Kirimlar soni', 'Sotuv qarzi (hozir)', 'Bizga qarzdor (kartochka)', 'Biz olgan qarz', 'Investitsiya'],
    rows: d.rows.map((r) => [r.name, r.group, r.incomeTotal, r.incomeCount, r.saleDebt, r.theyOwe, r.weOwe, r.capital]),
    total: ['Jami', '', d.totals.incomeTotal, null, d.totals.saleDebt, d.totals.theyOwe, d.totals.weOwe, d.totals.capital],
  }];
}

export function chequeProfitSheets(d: Awaited<ReturnType<typeof chequeProfit>>): SheetDef[] {
  return [
    {
      name: "Provayder va do'kon",
      headers: ['Provayder', "Do'kon", 'Cheklar soni', 'Yechilgan limit', 'Hisoblangan foyda', 'Tushgan pul', 'Pul kutilayotgan cheklar', 'Kutilayotgan cheklar foydasi'],
      rows: d.groups.map((g) => [g.providerName, g.storeName, g.count, g.withdrawnLimit, g.profit, g.received, g.waitingCount, g.waitingProfit]),
      total: ['Jami', '', d.totals.count, d.totals.withdrawnLimit, d.totals.profit, d.totals.received, d.totals.waitingCount, d.totals.waitingProfit],
    },
    {
      name: 'Cheklar',
      headers: ['Chek', 'Sana', 'Provayder', "Do'kon", 'Mijoz', 'Yechilgan limit', 'Hisoblangan foyda', 'Tushgan pul', 'Holat'],
      rows: d.deals.map((x) => [x.dealNumber, dt(x.date), x.providerName, x.storeName, x.customerName || '', x.withdrawnLimit, x.profit, x.received, x.waiting ? 'Pul kutilmoqda' : 'Pul tushgan']),
      total: ['Jami', '', '', '', '', d.totals.withdrawnLimit, d.totals.profit, d.totals.received, ''],
    },
  ];
}

export function unlinkedSheets(d: Awaited<ReturnType<typeof unlinkedIncomes>>): SheetDef[] {
  const headers = ['Sana', 'Operatsiya', 'Kirim turi', 'Kontragent', 'Hisob', "Summa (so'm)", 'Tekshiruv sababi', 'Izoh'];
  const row = (r: (typeof d.unlinked)[number]): Cell[] => [dt(r.date), r.txNumber, r.typeLabel, r.counterpartyName || '', acc(r.account), r.amount, r.reviewReason || '', r.description || ''];
  return [
    { name: "Bog'lanmagan", headers, rows: d.unlinked.map(row), total: ['Jami', '', '', '', '', d.totals.unlinkedTotal, '', ''] },
    { name: 'Tasdiq kutmoqda', headers, rows: d.review.map(row), total: ['Jami', '', '', '', '', d.totals.reviewTotal, '', ''] },
  ];
}

export function providersSheets(d: Awaited<ReturnType<typeof providersReport>>): SheetDef[] {
  return [{
    name: 'Provayderlar',
    headers: ['Provayder', 'Qaytarish foizi', 'Cheklar soni', 'Yechilgan limit', 'Kutilgan', 'Tushgan', 'Farq (kutilgan − tushgan)', "To'lanmagan cheklar"],
    rows: d.rows.map((r) => [r.name, pctText(r.returnPct), r.count, r.withdrawnLimit, r.expected, r.received, r.difference, r.unpaidCount]),
    total: ['Jami', '', d.totals.count, d.totals.withdrawnLimit, d.totals.expected, d.totals.received, d.totals.difference, d.totals.unpaidCount],
  }];
}
