/**
 * TZ «прибыль по чекам» (13.12.2026): chek ulushi sxemalari va agent foizlari — bazadan o'qish.
 * Hisob-kitob qoidalari calculation.service.ts da (resolveShareScheme, calcShareAmount, resolveAgentRate).
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { withCounterpartyRates } from './calculation.service';
import type { AgentRateItem, CommissionRuleItem, LockedShareScheme, ProfitRules, ShareSchemeItem, ShareSchemeKind } from './calculation.service';

type Db = PrismaClient | Prisma.TransactionClient;

export async function loadShareSchemes(db: Db = prisma): Promise<ShareSchemeItem[]> {
  // Avtotestda lokal bazadagi sxemalar eski testlarga aralashmasin — faqat SHARE_SCHEMES=on bilan
  if (process.env.VITEST && process.env.SHARE_SCHEMES !== 'on') return [];
  const [rows, rates] = await Promise.all([
    db.providerScheme.findMany({ where: { isActive: true }, include: { store: true, provider: true } }),
    db.counterpartyRate.findMany({ where: { isActive: true }, include: { counterparty: { select: { name: true } } }, orderBy: { createdAt: 'desc' } }),
  ]);
  const schemes: ShareSchemeItem[] = rows.map((r) => ({
    storeName: r.store?.name || null,
    providerName: r.provider?.name || null,
    kind: r.kind,
    value: Number(r.value) || 0,
    counterparty: r.counterparty,
    payDays: r.payDays,
    validFrom: r.validFrom,
    validTo: r.validTo,
    isActive: r.isActive,
  }));
  // Kontragent foizi sana oralig'ida (TZ 24.12.2026) — sxemalardan ustun
  return withCounterpartyRates(schemes, rates.map((r) => ({ counterparty: r.counterparty.name, pct: Number(r.pct), validFrom: r.validFrom, validTo: r.validTo })));
}

export async function loadAgentRates(db: Db = prisma): Promise<AgentRateItem[]> {
  if (process.env.VITEST && process.env.SHARE_SCHEMES !== 'on') return [];
  const rows = await db.agentRate.findMany({ where: { isActive: true }, include: { agency: true, provider: true, store: true } });
  return rows.map((r) => ({
    agencyName: r.agency.name,
    providerName: r.provider?.name || null,
    storeName: r.store?.name || null,
    pct: Number(r.pct) || 0,
    validFrom: r.validFrom,
    validTo: r.validTo,
  }));
}

/** Komissiya qoidalariga sxemalar va agent foizlarini qo'shadi (calculateDeal ularni rules.schemes / rules.agentRates dan oladi) */
export async function withProfitExtras(rules: CommissionRuleItem[], db: Db = prisma): Promise<ProfitRules> {
  const [schemes, agentRates] = await Promise.all([loadShareSchemes(db), loadAgentRates(db)]);
  return Object.assign([...rules], { schemes, agentRates }) as ProfitRules;
}

/** Bitimdagi sxema surati (tahrirda o'sha sxema qoladi). Surat yo'q — undefined (qoidalardan topiladi) */
export function lockedSchemeOf(d: {
  shareScheme?: string | null;
  shareValue?: unknown;
  shareCounterparty?: string | null;
  sharePayDays?: number | null;
}): LockedShareScheme | undefined {
  if (!d.shareScheme) return undefined;
  return {
    kind: d.shareScheme as ShareSchemeKind,
    value: d.shareValue === null || d.shareValue === undefined ? 0 : Number(d.shareValue) || 0,
    counterparty: d.shareCounterparty || null,
    payDays: d.sharePayDays ?? null,
  };
}

/** Bitimga yoziladigan sxema maydonlari (calculateDeal natijasidan) */
export function shareFieldsOf(c: {
  shareScheme: string | null;
  shareValue: number | null;
  shareAmount: number;
  shareEstimated: boolean;
  shareCounterparty: string | null;
  sharePayDays: number | null;
}) {
  return {
    shareScheme: c.shareScheme,
    shareValue: c.shareValue,
    shareAmount: c.shareAmount,
    shareEstimated: c.shareEstimated,
    shareCounterparty: c.shareCounterparty,
    sharePayDays: c.sharePayDays,
  };
}

/**
 * Cheklar ro'yxati/kartochkasi uchun: ulush D, kelgan pul, agentga to'langan, uchta foyda, pul holati va marja (TZ 13.12.2026).
 * Kelgan pul: sotilgan chek — xaridordan olingan ulush (receivedFromBuyer); qolganlari — chekka bog'langan kirimlar (DdsLink DEAL).
 */
export async function moneyViewsFor(
  deals: {
    id: string;
    approvalStatus?: string | null;
    saleId?: string | null;
    shareAmount?: unknown;
    shareScheme?: string | null;
    shareEstimated?: boolean | null;
    withdrawnLimit?: unknown;
    calculatedAmount?: unknown;
    agentAmount?: unknown;
    salePrice?: unknown;
    receivedFromBuyer?: unknown;
    moneyClosedAt?: Date | null;
    agentId?: string | null;
    date?: Date | null;
    store?: { name: string } | null;
    provider?: { name: string } | null;
  }[],
  db: Db = prisma
) {
  const { dealMargin, dealMoneyView, resolveShareScheme, calcShareAmount, isQodirStore } = await import('./calculation.service');
  // Sxemasi hali yozilmagan chek: ulush spravochnikdan shu yerda hisoblanadi (bazaga yozilmaydi)
  const schemes = deals.some((d) => !d.shareScheme) ? await loadShareSchemes(db) : [];
  const virtualOf = (d: (typeof deals)[number]) => {
    if (d.shareScheme || d.saleId || isQodirStore(d.store?.name)) return null;
    const sc = resolveShareScheme(d.store?.name, d.provider?.name, schemes, d.date);
    if (!sc) return null;
    const r = calcShareAmount(sc, Number(d.withdrawnLimit) || 0);
    return { amount: r.amount, estimated: r.estimated, kind: sc.kind };
  };
  const ids = deals.map((d) => d.id);
  const out = new Map<string, { money: ReturnType<typeof dealMoneyView> & { scheme: string | null; estimated: boolean; check: boolean }; margin: ReturnType<typeof dealMargin> }>();
  if (!ids.length) return out;
  const [inc, agent] = await Promise.all([
    db.ddsLink.groupBy({ by: ['dealId'], where: { kind: 'DEAL', dealId: { in: ids }, ddsTransaction: { stornedAt: null, stornoOfId: null } }, _sum: { amount: true } }),
    db.ddsLink.groupBy({ by: ['dealId'], where: { kind: 'AGENT', dealId: { in: ids }, ddsTransaction: { stornedAt: null, stornoOfId: null } }, _sum: { amount: true } }),
  ]);
  const incM = new Map(inc.map((r) => [r.dealId, Number(r._sum.amount) || 0]));
  const agM = new Map(agent.map((r) => [r.dealId, Number(r._sum.amount) || 0]));
  for (const d of deals) {
    const L = Number(d.withdrawnLimit) || 0;
    const v = virtualOf(d);
    const D = Number(d.shareAmount) > 0 ? Number(d.shareAmount) : d.saleId ? Number(d.salePrice) || 0 : v ? v.amount : L;
    const received = d.saleId ? Number(d.receivedFromBuyer) || 0 : incM.get(d.id) || 0;
    const A = Number(d.agentAmount) || 0;
    const money = dealMoneyView({
      shareAmount: D,
      calculatedAmount: Number(d.calculatedAmount) || 0,
      agentAmount: A,
      received,
      agentPaid: agM.get(d.id) || 0,
      closedManually: !!d.moneyClosedAt,
    });
    out.set(d.id, {
      money: { ...money, scheme: d.shareScheme || v?.kind || null, estimated: v ? v.estimated : !!d.shareEstimated, check: A <= 0 && !!d.agentId },
      margin: dealMargin({ calculatedAmount: Number(d.calculatedAmount) || 0, agentAmount: A, salePrice: d.saleId ? Number(d.salePrice) : 0, withdrawn: L }),
    });
  }
  return out;
}
