/**
 * TZ «прибыль по чекам» (13.12.2026) hisobotlari — faqat o'qiydi. Hamma raqam bitta hisobdan: moneyViewsFor (ulush D,
 * kelgan pul, agentga to'langan, kutilgan / yalpi / sof foyda, marja) — chek, "Sotuvlar" va P&L bilan bir xil.
 *   1) dealProfitReport      — provayder → do'kon → chek
 *   2) expectedIncomesReport — kontragent → chek (bizga qarz) + avanslar
 *   3) expectedExpensesReport — agentlik → agent → chek (biz agentlarga qarz)
 */
import { prisma } from '../lib/prisma';
import { formatTashkentDateTime, resolveShareScheme, tashkentDayRange } from './calculation.service';
import { loadShareSchemes, moneyViewsFor } from './profitRules.service';
import type { SheetDef } from './incomeReport.service';

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const ymd = (d: Date) => formatTashkentDateTime(d).slice(0, 10);
type Period = { startDate?: string; endDate?: string };

const SCHEME_LABEL: Record<string, string> = { PERCENT: 'Limitdan %', MINUS: 'Limit − komissiya', GOODS: 'Tovar', DAFTAR: 'Daftar' };

async function loadDeals(p: Period & { providerId?: string; storeId?: string; agencyId?: string }) {
  const range = tashkentDayRange(p.startDate, p.endDate);
  const deals = await prisma.deal.findMany({
    where: {
      approvalStatus: 'APPROVED',
      ...(range.start || range.end ? { date: { ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) } } : {}),
      ...(p.providerId ? { providerId: p.providerId } : {}),
      ...(p.storeId ? { storeId: p.storeId } : {}),
      ...(p.agencyId ? { agencyId: p.agencyId } : {}),
    },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    include: { store: true, provider: true, agency: true, agent: true, buyer: true },
  });
  const views = await moneyViewsFor(deals as any);
  const schemes = await loadShareSchemes();
  return deals.map((d) => {
    const v = views.get(d.id)!;
    return {
      id: d.id,
      dealNumber: d.dealNumber,
      date: d.date,
      storeName: d.store?.name || '',
      providerName: d.provider?.name || '',
      agencyName: d.agency?.name || '',
      agentName: d.agent?.name || '',
      buyerName: d.buyer?.name || null,
      sold: !!d.saleId,
      scheme: d.shareScheme || v.money.scheme,
      // Qayta hisob yetib bormagan chek — kim to'lashi spravochnikdan
      counterparty: d.saleId
        ? d.buyer?.name || 'Xaridor'
        : d.shareCounterparty || (!d.shareScheme ? resolveShareScheme(d.store?.name, d.provider?.name, schemes, d.date)?.counterparty : null) || d.provider?.name || "Noma'lum",
      payDays: d.sharePayDays ?? (!d.shareScheme ? resolveShareScheme(d.store?.name, d.provider?.name, schemes, d.date)?.payDays ?? null : null),
      L: r2(Number(d.withdrawnLimit)),
      K: r2(Number(d.calculatedAmount)),
      A: r2(Number(d.agentAmount)),
      ...v.money,
      margin: v.margin,
    };
  });
}

type Row = Awaited<ReturnType<typeof loadDeals>>[number];

function sumRows(rows: Row[]) {
  const s = { count: rows.length, L: 0, K: 0, A: 0, D: 0, received: 0, agentPaid: 0, expected: 0, gross: 0, net: 0 };
  for (const r of rows) {
    s.L += r.L; s.K += r.K; s.A += r.A; s.D += r.shareAmount; s.received += r.received; s.agentPaid += r.agentPaid;
    s.expected += r.expectedProfit; s.gross += r.grossProfit || 0; s.net += r.netProfit || 0;
  }
  for (const k of Object.keys(s) as (keyof typeof s)[]) if (k !== 'count') s[k] = r2(s[k]);
  return { ...s, pctOfL: s.L > 0 ? Math.round((s.expected / s.L) * 10000) / 100 : 0 };
}

/** Sotilgan (tovar) cheklarning o'rtacha marjasi: (Σ sotuv − Σ xarid) / Σ sotuv */
function avgMargin(rows: Row[]) {
  const sold = rows.filter((r) => r.sold);
  const price = sold.reduce((s, r) => s + r.margin.price, 0);
  const buy = sold.reduce((s, r) => s + r.margin.buyout, 0);
  return { count: sold.length, price: r2(price), buyout: r2(buy), pct: price > 0 ? Math.round(((price - buy) / price) * 10000) / 100 : null };
}

export async function dealProfitReport(p: Period & { providerId?: string; storeId?: string }) {
  const rows = await loadDeals(p);
  const byProvider = new Map<string, Map<string, Row[]>>();
  for (const r of rows) {
    const m = byProvider.get(r.providerName) || new Map<string, Row[]>();
    m.set(r.storeName, [...(m.get(r.storeName) || []), r]);
    byProvider.set(r.providerName, m);
  }
  const providers = [...byProvider.entries()]
    .map(([provider, stores]) => {
      const all = [...stores.values()].flat();
      return {
        provider,
        ...sumRows(all),
        margin: avgMargin(all),
        stores: [...stores.entries()].map(([store, list]) => ({ store, ...sumRows(list), margin: avgMargin(list), deals: list })).sort((a, b) => b.expected - a.expected),
      };
    })
    .sort((a, b) => b.expected - a.expected);
  const byBuyer = new Map<string, Row[]>();
  for (const r of rows.filter((x) => x.sold)) byBuyer.set(r.buyerName || '—', [...(byBuyer.get(r.buyerName || '—') || []), r]);
  return {
    total: { ...sumRows(rows), margin: avgMargin(rows) },
    providers,
    buyers: [...byBuyer.entries()].map(([buyer, list]) => ({ buyer, ...avgMargin(list) })).sort((a, b) => b.price - a.price),
  };
}

export async function expectedIncomesReport(p: Period & { counterparty?: string; onlyOpen?: boolean }) {
  const rows = (await loadDeals(p)).filter((r) => (p.onlyOpen === false ? true : r.shareLeft > 0.5 && r.status !== 'CLOSED'));
  const now = Date.now();
  const byCp = new Map<string, Row[]>();
  for (const r of rows) {
    if (p.counterparty && r.counterparty !== p.counterparty) continue;
    byCp.set(r.counterparty, [...(byCp.get(r.counterparty) || []), r]);
  }
  const advances = await prisma.ddsTransaction.findMany({
    where: { type: 'INCOME', incomeType: { in: ['PROVIDER_RETURN', 'CASH_FOR_GOODS'] }, stornedAt: null, stornoOfId: null, counterpartyId: { not: null } },
    select: { amount: true, counterparty: { select: { name: true } }, links: { where: { kind: 'DEAL' }, select: { amount: true } } },
  });
  const advByCp = new Map<string, number>();
  for (const t of advances) {
    const free = Number(t.amount) - t.links.reduce((s, l) => s + Number(l.amount), 0);
    if (free > 0.5 && t.counterparty) advByCp.set(t.counterparty.name, r2((advByCp.get(t.counterparty.name) || 0) + free));
  }
  const counterparties = [...byCp.entries()]
    .map(([name, list]) => {
      const deals = list.map((r) => {
        const days = Math.max(0, Math.floor((now - new Date(r.date).getTime()) / 86_400_000));
        return { ...r, daysWaiting: days, overdue: r.payDays !== null && r.payDays !== undefined && days > r.payDays };
      });
      return {
        counterparty: name,
        count: deals.length,
        expected: r2(deals.reduce((s, r) => s + r.shareAmount, 0)),
        received: r2(deals.reduce((s, r) => s + r.received, 0)),
        left: r2(deals.reduce((s, r) => s + r.shareLeft, 0)),
        overdue: r2(deals.filter((r) => r.overdue).reduce((s, r) => s + r.shareLeft, 0)),
        maxDays: deals.reduce((m, r) => Math.max(m, r.daysWaiting), 0),
        advance: advByCp.get(name) || 0,
        deals,
      };
    })
    .sort((a, b) => b.left - a.left);
  return {
    total: {
      count: counterparties.reduce((s, c) => s + c.count, 0),
      expected: r2(counterparties.reduce((s, c) => s + c.expected, 0)),
      received: r2(counterparties.reduce((s, c) => s + c.received, 0)),
      left: r2(counterparties.reduce((s, c) => s + c.left, 0)),
      overdue: r2(counterparties.reduce((s, c) => s + c.overdue, 0)),
      advance: r2([...advByCp.values()].reduce((s, v) => s + v, 0)),
    },
    counterparties,
  };
}

export async function expectedExpensesReport(p: Period & { agencyId?: string; onlyOpen?: boolean }) {
  const rows = (await loadDeals(p)).filter((r) => r.agencyName && (p.onlyOpen === false ? r.A > 0 || r.agentPaid > 0 : r.agentLeft > 0.5));
  const byAgency = new Map<string, Map<string, Row[]>>();
  for (const r of rows) {
    const m = byAgency.get(r.agencyName) || new Map<string, Row[]>();
    m.set(r.agentName || '—', [...(m.get(r.agentName || '—') || []), r]);
    byAgency.set(r.agencyName, m);
  }
  const s = (list: Row[]) => ({
    count: list.length,
    accrued: r2(list.reduce((t, r) => t + r.A, 0)),
    paid: r2(list.reduce((t, r) => t + r.agentPaid, 0)),
    left: r2(list.reduce((t, r) => t + r.agentLeft, 0)),
    leftShareReceived: r2(list.filter((r) => r.status === 'RECEIVED' || r.status === 'CLOSED').reduce((t, r) => t + r.agentLeft, 0)),
  });
  const agencies = [...byAgency.entries()]
    .map(([agency, agents]) => ({
      agency,
      ...s([...agents.values()].flat()),
      agents: [...agents.entries()].map(([agent, list]) => ({ agent, ...s(list), deals: list })).sort((a, b) => b.left - a.left),
    }))
    .sort((a, b) => b.left - a.left);
  return { total: s(rows), agencies, check: rows.filter((r) => r.check).map((r) => r.dealNumber) };
}

// ─────────────────────────── Excel varaqlari ───────────────────────────

export function dealProfitSheets(d: Awaited<ReturnType<typeof dealProfitReport>>): SheetDef[] {
  const head = ['Provayder', "Do'kon", 'Cheklar', 'Limit (L)', 'Mijozga (K)', 'Agentga (A)', 'Ulush (D)', 'Kutilgan foyda', 'Yalpi foyda', 'Sof foyda', '% L dan', "O'rtacha marja %"];
  const rows: (string | number | null)[][] = [];
  for (const p of d.providers)
    for (const s of p.stores) rows.push([p.provider, s.store, s.count, s.L, s.K, s.A, s.D, s.expected, s.gross, s.net, s.pctOfL, s.margin.pct]);
  const dealHead = ['Chek', 'Sana', 'Provayder', "Do'kon", 'Sxema', 'L', 'K', 'A', 'D', 'Baho', 'Kelgan', 'Agentga to\'langan', 'Kutilgan', 'Yalpi', 'Sof', 'Holat', 'Xarid', 'Sotuv narxi', 'Marja', 'Marja %'];
  const dealRows = d.providers.flatMap((p) => p.stores.flatMap((s) => s.deals)).map((r) => [
    `#${r.dealNumber}`, ymd(r.date), r.providerName, r.storeName, SCHEME_LABEL[r.scheme || ''] || '—', r.L, r.K, r.A, r.shareAmount, r.estimated ? 'baho' : '',
    r.received, r.agentPaid, r.expectedProfit, r.grossProfit, r.netProfit, r.status, r.margin.buyout, r.margin.price, r.margin.sum, r.margin.pct,
  ]);
  const t = d.total;
  return [
    { name: 'Provayder va do\'kon', headers: head, rows, total: ['JAMI', '', t.count, t.L, t.K, t.A, t.D, t.expected, t.gross, t.net, t.pctOfL, t.margin.pct] },
    { name: 'Cheklar', headers: dealHead, rows: dealRows },
    { name: 'Marja (xaridor)', headers: ['Xaridor', 'Cheklar', 'Sotuv', 'Xarid', 'Marja %'], rows: d.buyers.map((b) => [b.buyer, b.count, b.price, b.buyout, b.pct]) },
  ];
}

export function expectedIncomesSheets(d: Awaited<ReturnType<typeof expectedIncomesReport>>): SheetDef[] {
  return [
    {
      name: 'Kontragentlar',
      headers: ['Kontragent', 'Cheklar', 'Kutilgan', 'Kelgan', 'Qoldiq', "Muddati o'tgan", 'Eng uzoq kutish (kun)', 'Avans'],
      rows: d.counterparties.map((c) => [c.counterparty, c.count, c.expected, c.received, c.left, c.overdue, c.maxDays, c.advance]),
      total: ['JAMI', d.total.count, d.total.expected, d.total.received, d.total.left, d.total.overdue, '', d.total.advance],
    },
    {
      name: 'Cheklar',
      headers: ['Kontragent', 'Chek', 'Sana', "Do'kon", 'Provayder', 'Kutilgan', 'Kelgan', 'Qoldiq', 'Kutish (kun)', "Muddati o'tgan"],
      rows: d.counterparties.flatMap((c) => c.deals.map((r) => [c.counterparty, `#${r.dealNumber}`, ymd(r.date), r.storeName, r.providerName, r.shareAmount, r.received, r.shareLeft, r.daysWaiting, r.overdue ? 'ha' : ''])),
    },
  ];
}

export function expectedExpensesSheets(d: Awaited<ReturnType<typeof expectedExpensesReport>>): SheetDef[] {
  return [
    {
      name: 'Agentliklar',
      headers: ['Agentlik', 'Agent', 'Cheklar', 'Hisoblangan', "To'langan", 'Qoldiq', 'Qoldiq (ulush kelgan cheklar)'],
      rows: d.agencies.flatMap((a) => a.agents.map((g) => [a.agency, g.agent, g.count, g.accrued, g.paid, g.left, g.leftShareReceived])),
      total: ['JAMI', '', d.total.count, d.total.accrued, d.total.paid, d.total.left, d.total.leftShareReceived],
    },
    {
      name: 'Cheklar',
      headers: ['Agentlik', 'Agent', 'Chek', 'Sana', 'Provayder', 'L', 'Agent %', 'Hisoblangan', "To'langan", 'Qoldiq', 'Ulush keldimi', 'Tekshirish'],
      rows: d.agencies.flatMap((a) =>
        a.agents.flatMap((g) =>
          g.deals.map((r) => [a.agency, g.agent, `#${r.dealNumber}`, ymd(r.date), r.providerName, r.L, r.L > 0 ? Math.round((r.A / r.L) * 10000) / 100 : 0, r.A, r.agentPaid, r.agentLeft, r.status === 'RECEIVED' || r.status === 'CLOSED' ? 'ha' : "yo'q", r.check ? 'agent % 0' : ''])
        )
      ),
    },
  ];
}
