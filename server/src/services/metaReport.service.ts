/**
 * TZ Meta Ads (15.12.2026) hisobotlari: agentlar bo'yicha voronka, kunlar, reklamalar, yo'qotish sabablari.
 * Hammasi shu jadvallardan "jonli" hisoblanadi (chek o'zgarsa hisobot darhol o'zgaradi).
 * Davr rejimi: "lead" — lid sanasi bo'yicha (kogorta, standart), "deal" — chek sanasi bo'yicha.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import {
  AdFunnelCounts,
  adMetrics,
  emptyAdCounts,
  isAdSuccessDeal,
  splitSpend,
  tashkentDayRange,
  tashkentYmd,
} from './calculation.service';
import { loadMetaSecrets, metaToken } from './metaApi';
import { MetaScope, getMetaSettings, loadFxResolver, loadMetaAgents, maybeRunMetaSync } from './meta.service';
import { moneyViewsFor } from './profitRules.service';

export interface AdReportFilters {
  from: string;
  to: string;
  mode?: 'lead' | 'deal';
  agentId?: string;
  providerId?: string;
  storeId?: string;
  campaignId?: string;
}

const NO_AGENT = '';
const QUALIFIED_STATUSES = new Set(['QUALIFIED', 'DEAL_CREATED', 'SUCCESS', 'PROVIDER_REFUSED']);
const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

type Bucket = AdFunnelCounts & { spendCur: Record<string, number>; cross: number; speedSum: number; speedN: number };
const newBucket = (): Bucket => ({ ...emptyAdCounts(), spendCur: {}, cross: 0, speedSum: 0, speedN: 0 });

const dealSelect = {
  id: true,
  dealNumber: true,
  date: true,
  agentId: true,
  approvalStatus: true,
  status: true,
  withdrawnLimit: true,
  profit: true,
  agentAmount: true,
  calculatedAmount: true,
  shareAmount: true,
  shareScheme: true,
  shareEstimated: true,
  saleId: true,
  salePrice: true,
  receivedFromBuyer: true,
  moneyClosedAt: true,
  providerId: true,
  storeId: true,
  provider: { select: { name: true } },
  store: { select: { name: true } },
  agent: { select: { name: true } },
} satisfies Prisma.DealSelect;
type DealRow = Prisma.DealGetPayload<{ select: typeof dealSelect }>;

const isSuccess = (d: DealRow) => isAdSuccessDeal({ approvalStatus: d.approvalStatus, status: d.status, providerName: d.provider?.name, storeName: d.store?.name });

export async function buildAdReport(filters: AdReportFilters, scope: MetaScope, opts: { skipSync?: boolean } = {}) {
  await loadMetaSecrets();
  if (!opts.skipSync) await maybeRunMetaSync();
  const mode = filters.mode === 'deal' ? 'deal' : 'lead';
  const settings = await getMetaSettings();
  const { agents } = await loadMetaAgents(settings);
  const agentName = new Map(agents.map((a) => [a.id, a.name]));
  const { start, end } = tashkentDayRange(filters.from, filters.to);
  if (!start || !end) throw new Error('Davr noto\'g\'ri');

  // ── 1. Xarajat va statistika (Meta) ──
  const insights = await prisma.metaInsightDaily.findMany({
    where: { ymd: { gte: filters.from, lte: filters.to }, ...(filters.campaignId ? { campaignId: filters.campaignId } : {}) },
  });
  const adIds = [...new Set(insights.map((r) => r.adId))];
  const ads = await prisma.metaAd.findMany({ where: filters.campaignId ? { OR: [{ adId: { in: adIds } }, { campaignId: filters.campaignId }] } : {} });
  const adMap = new Map(ads.map((a) => [a.adId, a]));
  const campaigns = await prisma.metaCampaign.findMany();
  const campMap = new Map(campaigns.map((c) => [c.campaignId, c]));
  const fx = await loadFxResolver([...new Set(insights.map((r) => r.currency))], filters.from, filters.to);

  // Lidlar (davr ichidagi) — bo'linadigan kampaniyalar uchun kunlik lid soni ham shundan
  const leadsInRange = await prisma.adLead.findMany({
    where: { leadAt: { gte: start, lte: end }, ...(filters.campaignId ? { campaignId: filters.campaignId } : {}) },
    include: { deal: { select: dealSelect } },
  });
  const splitLeads = new Map<string, Record<string, number>>(); // `${campaignId}|${ymd}` → agentId → soni
  for (const l of leadsInRange) {
    if (!l.campaignId || !l.agentId) continue;
    const k = `${l.campaignId}|${tashkentYmd(l.leadAt)}`;
    const m = splitLeads.get(k) || {};
    m[l.agentId] = (m[l.agentId] || 0) + 1;
    splitLeads.set(k, m);
  }

  const buckets = new Map<string, Bucket>();
  const B = (k: string) => {
    if (!buckets.has(k)) buckets.set(k, newBucket());
    return buckets.get(k)!;
  };
  const daily = new Map<string, Map<string, { spend: number; leads: number; success: number }>>(); // agent → ymd → ...
  const D = (k: string, ymd: string) => {
    if (!daily.has(k)) daily.set(k, new Map());
    const m = daily.get(k)!;
    if (!m.has(ymd)) m.set(ymd, { spend: 0, leads: 0, success: 0 });
    return m.get(ymd)!;
  };
  type AdAgg = { spend: number; spendCur: Record<string, number>; impressions: number; clicks: number; metaLeads: number; leads: number; applications: number; approved: number; success: number; profit: number };
  const adAgg = new Map<string, AdAgg>();
  const A = (id: string) => {
    if (!adAgg.has(id)) adAgg.set(id, { spend: 0, spendCur: {}, impressions: 0, clicks: 0, metaLeads: 0, leads: 0, applications: 0, approved: 0, success: 0, profit: 0 });
    return adAgg.get(id)!;
  };
  let missingFx = 0;
  for (const r of insights) {
    const rate = fx(r.currency, r.ymd);
    if (rate == null) missingFx++;
    const uzs = round2((Number(r.spend) || 0) * (rate || 0));
    const ad = adMap.get(r.adId);
    const aa = A(r.adId);
    aa.spend += uzs;
    aa.spendCur[r.currency] = round2((aa.spendCur[r.currency] || 0) + Number(r.spend));
    aa.impressions += r.impressions;
    aa.clicks += r.linkClicks;
    aa.metaLeads += r.metaLeads;
    const camp = (r.campaignId || ad?.campaignId) ? campMap.get((r.campaignId || ad?.campaignId)!) : undefined;
    const splitAgents = camp && camp.splitMode !== 'NONE' && Array.isArray(camp.splitAgents) ? (camp.splitAgents as string[]).filter(Boolean) : [];
    const parts = splitAgents.length
      ? splitSpend(uzs, camp!.splitMode, splitAgents, { leads: splitLeads.get(`${camp!.campaignId}|${r.ymd}`), shares: (camp!.splitShares as Record<string, number>) || {} })
      : [{ agentId: ad?.agentId || NO_AGENT, amount: uzs }];
    for (const p of parts) {
      const share = uzs > 0 ? p.amount / uzs : 1 / parts.length;
      const b = B(p.agentId);
      b.spend += p.amount;
      b.spendCur[r.currency] = round2((b.spendCur[r.currency] || 0) + Number(r.spend) * share);
      b.impressions += Math.round(r.impressions * share);
      b.reach += Math.round(r.reach * share);
      b.clicks += Math.round(r.linkClicks * share);
      b.metaLeads = (b.metaLeads || 0) + Math.round(r.metaLeads * share);
      D(p.agentId, r.ymd).spend += p.amount;
    }
  }

  // ── 2. Lidlar va cheklar (sayt) ──
  const dealOk = (d: DealRow | null | undefined) =>
    !!d && (!filters.providerId || d.providerId === filters.providerId) && (!filters.storeId || d.storeId === filters.storeId);
  const leadKey = (l: { agentId: string | null }) => l.agentId || NO_AGENT;

  for (const l of leadsInRange) {
    const k = leadKey(l);
    const b = B(k);
    b.leads++;
    D(k, tashkentYmd(l.leadAt)).leads++;
    if (l.adId) A(l.adId).leads++;
    if (QUALIFIED_STATUSES.has(l.status) || l.deal) b.qualified++;
    if (l.firstActionAt) {
      b.speedSum += (l.firstActionAt.getTime() - l.leadAt.getTime()) / 3600_000;
      b.speedN++;
    }
  }

  // Cheklar: kogortada — shu lidlarning cheklari; "chek sanasi" rejimida — davrdagi lidli cheklar
  let dealLeads: { agentId: string | null; adId: string | null; deal: DealRow }[];
  if (mode === 'lead') {
    dealLeads = leadsInRange.filter((l) => l.deal).map((l) => ({ agentId: l.agentId, adId: l.adId, deal: l.deal! }));
  } else {
    const ds = await prisma.deal.findMany({
      where: { leadId: { not: null }, date: { gte: start, lte: end }, ...(filters.campaignId ? { lead: { campaignId: filters.campaignId } } : {}) },
      select: { ...dealSelect, lead: { select: { agentId: true, adId: true } } },
    });
    dealLeads = ds.map((d) => ({ agentId: d.lead?.agentId || null, adId: d.lead?.adId || null, deal: d }));
  }
  dealLeads = dealLeads.filter((x) => dealOk(x.deal));
  const successDeals = dealLeads.filter((x) => isSuccess(x.deal)).map((x) => x.deal);
  const money = await moneyViewsFor(successDeals as any);
  for (const x of dealLeads) {
    const k = x.agentId || NO_AGENT;
    const b = B(k);
    const d = x.deal;
    b.applications++;
    if (x.adId) A(x.adId).applications++;
    if (d.agentId && x.agentId && d.agentId !== x.agentId) b.cross++;
    if (d.approvalStatus === 'APPROVED') {
      b.approved++;
      if (x.adId) A(x.adId).approved++;
    }
    if (isSuccess(d)) {
      b.success++;
      b.withdrawn += Number(d.withdrawnLimit) || 0;
      b.profit += Number(d.profit) || 0;
      b.agentShare += Number(d.agentAmount) || 0;
      if (money.get(d.id)?.money.status === 'CLOSED') b.profitReceived++;
      D(k, tashkentYmd(d.date)).success++;
      if (x.adId) {
        A(x.adId).success++;
        A(x.adId).profit += Number(d.profit) || 0;
      }
    }
  }

  // ── 2b. Operator cheklari (lidga bog'lanmagan ham) — Direct reklamada lid yozilmaydi, chekni operator uradi ──
  if (agents.length) {
    const opDeals = await prisma.deal.findMany({
      where: {
        agentId: { in: agents.map((a) => a.id) },
        date: { gte: start, lte: end },
        approvalStatus: { not: 'REJECTED' },
        // manbai yozilmagan (null) cheklar ham kiradi — SQL'da NOT IN null'ni tashlab yuboradi
        OR: [{ clientSource: null }, { clientSource: { notIn: ['OWN', 'REFERRAL', 'OTHER'] } }],
        ...(filters.providerId ? { providerId: filters.providerId } : {}),
        ...(filters.storeId ? { storeId: filters.storeId } : {}),
      },
      select: dealSelect,
    });
    for (const d of opDeals) {
      const b = B(d.agentId!);
      b.opOrders = (b.opOrders || 0) + 1;
      if (isSuccess(d)) {
        b.opSuccess = (b.opSuccess || 0) + 1;
        b.opSuccessSum = round2((b.opSuccessSum || 0) + (Number(d.withdrawnLimit) || 0));
      }
    }
  }

  // ── 3. Qatorlar (kirish huquqi bo'yicha) ──
  const visible = (agentId: string) => (scope.all ? true : agentId !== NO_AGENT && scope.agentIds.includes(agentId));
  const wanted = (agentId: string) => (!filters.agentId || filters.agentId === agentId) && visible(agentId);
  const rowFor = (agentId: string, b: Bucket) => ({
    agentId: agentId || null,
    agentName: agentId ? agentName.get(agentId) || 'Agent' : 'Agentsiz',
    spendCur: Object.fromEntries(Object.entries(b.spendCur).map(([c, v]) => [c, round2(v)])),
    counts: { ...b, spend: round2(b.spend), profit: round2(b.profit), withdrawn: round2(b.withdrawn), agentShare: round2(b.agentShare), spendCur: undefined, speedSum: undefined, speedN: undefined },
    crossDeals: b.cross,
    avgResponseHours: b.speedN ? round2(b.speedSum / b.speedN) : null,
    metrics: adMetrics(b),
  });
  const agentIds = new Set<string>([...agents.filter((a) => a.isActive).map((a) => a.id), ...buckets.keys()]);
  const rows = [...agentIds].filter((id) => id !== NO_AGENT && wanted(id)).map((id) => rowFor(id, buckets.get(id) || newBucket()));
  rows.sort((a, b) => (b.metrics.romi ?? -Infinity) - (a.metrics.romi ?? -Infinity));
  const noAgent = scope.all && !filters.agentId && buckets.has(NO_AGENT) ? rowFor(NO_AGENT, buckets.get(NO_AGENT)!) : null;
  const totalB = newBucket();
  for (const r of [...rows, ...(noAgent ? [noAgent] : [])]) {
    const b = buckets.get(r.agentId || NO_AGENT);
    if (!b) continue;
    for (const key of Object.keys(emptyAdCounts()) as (keyof AdFunnelCounts)[]) (totalB as any)[key] += b[key] || 0;
    for (const [c, v] of Object.entries(b.spendCur)) totalB.spendCur[c] = (totalB.spendCur[c] || 0) + v;
    totalB.cross += b.cross;
    totalB.speedSum += b.speedSum;
    totalB.speedN += b.speedN;
  }
  const total = rowFor('', totalB);
  total.agentName = 'Jami';

  // Kunlar (karta grafigi)
  const dailyOut = (agentId: string | null) => {
    const keys = agentId != null ? [agentId] : [...daily.keys()].filter((k) => visible(k));
    const m = new Map<string, { spend: number; leads: number; success: number }>();
    for (const k of keys) for (const [ymd, v] of daily.get(k) || []) {
      const cur = m.get(ymd) || { spend: 0, leads: 0, success: 0 };
      cur.spend += v.spend;
      cur.leads += v.leads;
      cur.success += v.success;
      m.set(ymd, cur);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ymd, v]) => ({ ymd, spend: round2(v.spend), leads: v.leads, success: v.success }));
  };

  // Reklamalar jadvali
  const agentMaxCac = new Map(rows.map((r) => [r.agentId || NO_AGENT, r.metrics.maxCac]));
  const adRows = [...adAgg.entries()]
    .map(([adId, v]) => {
      const ad = adMap.get(adId);
      const camp = ad?.campaignId ? campMap.get(ad.campaignId) : undefined;
      const split = camp && camp.splitMode !== 'NONE';
      const agentId = ad?.agentId || null;
      const cac = v.success > 0 ? round2(v.spend / v.success) : null;
      const romi = v.spend > 0 ? Math.round(((v.profit - v.spend) / v.spend) * 10000) / 100 : null;
      const maxCac = agentMaxCac.get(agentId || NO_AGENT) ?? null;
      return {
        adId,
        name: ad?.name || adId,
        adsetName: ad?.adsetName || null,
        campaignId: ad?.campaignId || null,
        campaignName: ad?.campaignName || camp?.name || null,
        status: ad?.status || null,
        agentId,
        agentName: split ? `Bo'linadi (${(camp!.splitAgents as string[] || []).map((id) => agentName.get(id) || '?').join(', ')})` : agentId ? agentName.get(agentId) || 'Agent' : null,
        bindMode: ad?.bindMode || 'NONE',
        spend: round2(v.spend),
        spendCur: v.spendCur,
        impressions: v.impressions,
        clicks: v.clicks,
        metaLeads: v.metaLeads,
        leads: v.leads,
        applications: v.applications,
        approved: v.approved,
        success: v.success,
        profit: round2(v.profit),
        cpl: v.leads > 0 ? round2(v.spend / v.leads) : null,
        cac,
        romi,
        flag: !agentId && !split ? 'NO_AGENT' : cac != null && maxCac != null && cac > maxCac ? 'CAC_HIGH' : v.spend > 0 && v.success === 0 && v.leads > 0 ? 'NO_RESULT' : null,
      };
    })
    .filter((r) => (scope.all ? true : r.agentId != null && scope.agentIds.includes(r.agentId)) && (!filters.agentId || r.agentId === filters.agentId))
    .sort((a, b) => b.spend - a.spend);

  // Yo'qotish sabablari
  const lossRows = new Map<string, { agentId: string | null; agentName: string; leads: number; noAction: number; noAnswer: number; clientRefused: number; providerRefused: number; duplicate: number; qualifiedNoDeal: number; dealNotSuccess: number }>();
  const reasons = new Map<string, number>();
  const campaignLoss = new Map<string, { campaignId: string; campaignName: string; leads: number; lost: number; clientRefused: number; providerRefused: number; noAnswer: number; duplicate: number }>();
  for (const l of leadsInRange) {
    const k = leadKey(l);
    if (!wanted(k) && !(k === NO_AGENT && scope.all && !filters.agentId)) continue;
    const r =
      lossRows.get(k) ||
      { agentId: k || null, agentName: k ? agentName.get(k) || 'Agent' : 'Agentsiz', leads: 0, noAction: 0, noAnswer: 0, clientRefused: 0, providerRefused: 0, duplicate: 0, qualifiedNoDeal: 0, dealNotSuccess: 0 };
    r.leads++;
    const c = l.campaignId
      ? campaignLoss.get(l.campaignId) || { campaignId: l.campaignId, campaignName: campMap.get(l.campaignId)?.name || l.campaignId, leads: 0, lost: 0, clientRefused: 0, providerRefused: 0, noAnswer: 0, duplicate: 0 }
      : null;
    if (c) c.leads++;
    let lost = true;
    if (l.status === 'NEW') r.noAction++;
    else if (l.status === 'NO_ANSWER') { r.noAnswer++; if (c) c.noAnswer++; }
    else if (l.status === 'CLIENT_REFUSED') { r.clientRefused++; if (c) c.clientRefused++; }
    else if (l.status === 'PROVIDER_REFUSED') { r.providerRefused++; if (c) c.providerRefused++; }
    else if (l.status === 'DUPLICATE') { r.duplicate++; if (c) c.duplicate++; }
    else if (l.status === 'QUALIFIED') r.qualifiedNoDeal++;
    else if (l.status === 'DEAL_CREATED') r.dealNotSuccess++;
    else lost = false;
    if (lost && c) c.lost++;
    if (l.rejectReason && ['CLIENT_REFUSED', 'PROVIDER_REFUSED'].includes(l.status)) {
      const key = `${l.status}|${l.rejectReason.trim()}`;
      reasons.set(key, (reasons.get(key) || 0) + 1);
    }
    lossRows.set(k, r);
    if (c) campaignLoss.set(l.campaignId!, c);
  }

  const accounts = await prisma.metaAccount.findMany({ select: { name: true, adAccountId: true, lastSyncOkAt: true, lastSyncError: true, isActive: true } });

  return {
    filters: { ...filters, mode },
    rows,
    noAgent,
    total,
    daily: dailyOut,
    ads: adRows,
    losses: {
      byAgent: [...lossRows.values()].sort((a, b) => b.leads - a.leads),
      byCampaign: scope.all ? [...campaignLoss.values()].sort((a, b) => b.leads - a.leads) : [],
      reasons: [...reasons.entries()].map(([k, n]) => ({ status: k.split('|')[0], reason: k.split('|').slice(1).join('|'), count: n })).sort((a, b) => b.count - a.count),
    },
    missingFx,
    accounts: accounts.map((a) => ({ ...a, lastSyncError: scope.manage ? a.lastSyncError : a.lastSyncError ? 'Xato' : null })),
    tokenConfigured: !!metaToken(),
  };
}

/** Voronka 8 qadami (karta uchun) */
export function funnelSteps(c: AdFunnelCounts & { reach?: number }) {
  const steps = [
    { key: 'impressions', label: "Ko'rishlar", value: c.impressions },
    { key: 'clicks', label: 'Bosishlar', value: c.clicks },
    { key: 'leads', label: 'Lidlar', value: c.leads },
    { key: 'qualified', label: 'Sifatli lid', value: c.qualified },
    { key: 'applications', label: 'Ariza (chek)', value: c.applications },
    { key: 'approved', label: 'Tasdiqlangan', value: c.approved },
    { key: 'success', label: 'Muvaffaqiyatli mijoz', value: c.success },
    { key: 'profitReceived', label: 'Foyda olindi', value: c.profitReceived },
  ];
  return steps.map((s, i) => ({ ...s, pctOfPrev: i > 0 && steps[i - 1].value > 0 ? Math.round((s.value / steps[i - 1].value) * 10000) / 100 : null }));
}
