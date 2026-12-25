/**
 * TZ «прибыль по чекам» (13.12.2026) — kutilgan chiqimlar: agent ulushi (A) har chekda "to'lanishi kerak";
 * agentga to'lov DDS chiqimi bo'lib, cheklarni tanlab yoziladi (DdsLink kind 'AGENT').
 * Qoidalar: bitta chekka qoldig'idan ko'p va ikki marta to'lanmaydi; summa eng eski chekdan taqsimlanadi (yoki qo'lda).
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { allocateOldestFirst } from './calculation.service';
import { LedgerError } from './ledgerError';
import { INCOME_LINK_START_YMD, paidByDeals } from './incomeLink.service';

type Db = PrismaClient | Prisma.TransactionClient;
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export const AGENT_PAYOUT_CATEGORY = "Agentlarga to'lov";
const startDate = () => (process.env.VITEST ? undefined : new Date(`${INCOME_LINK_START_YMD}T00:00:00+05:00`));

/** Cheklar bo'yicha agentga to'langan: dealId → so'm */
export async function agentPaidByDeals(dealIds: string[], db: Db = prisma): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!dealIds.length) return out;
  const rows = await db.ddsLink.groupBy({ by: ['dealId'], where: { kind: 'AGENT', dealId: { in: dealIds }, ddsTransaction: { stornedAt: null, stornoOfId: null } }, _sum: { amount: true } });
  for (const r of rows) if (r.dealId) out.set(r.dealId, Number(r._sum.amount) || 0);
  return out;
}

export interface AgentDealRow {
  dealId: string;
  dealNumber: number;
  date: Date;
  agencyName: string;
  agentName: string | null;
  storeName: string;
  providerName: string;
  withdrawnLimit: number;
  agentPct: number;
  agentAmount: number;
  paid: number;
  left: number;
  shareReceived: boolean;
  /** % agenta 0, agent ko'rsatilgan — "tekshirish" (TZ: #8549) */
  check: boolean;
}

/** Agentlik (yoki agent) cheklari: agent ulushi, to'langan, qoldiq */
export async function agencyDeals(
  opts: { agencyId?: string | null; agentId?: string | null; onlyUnpaid?: boolean; onlyReceived?: boolean; from?: Date; to?: Date } = {},
  db: Db = prisma
): Promise<AgentDealRow[]> {
  const from = opts.from || startDate();
  const deals = await db.deal.findMany({
    where: {
      approvalStatus: 'APPROVED',
      agencyId: opts.agencyId ? opts.agencyId : { not: null },
      ...(opts.agentId ? { agentId: opts.agentId } : {}),
      ...(from || opts.to ? { date: { ...(from ? { gte: from } : {}), ...(opts.to ? { lte: opts.to } : {}) } } : {}),
    },
    orderBy: [{ date: 'asc' }, { dealNumber: 'asc' }],
    select: {
      id: true, dealNumber: true, date: true, withdrawnLimit: true, agentAmount: true, shareAmount: true, saleId: true, receivedFromBuyer: true, salePrice: true,
      agency: { select: { name: true } }, agent: { select: { name: true } }, store: { select: { name: true } }, provider: { select: { name: true } },
    },
  });
  const ids = deals.map((d) => d.id);
  const [paid, received] = await Promise.all([agentPaidByDeals(ids, db), paidByDeals(ids, db)]);
  const rows = deals.map((d) => {
    const A = r2(Number(d.agentAmount));
    const p = paid.get(d.id) || 0;
    const L = Number(d.withdrawnLimit) || 0;
    const D = Number(d.shareAmount) || 0;
    const got = d.saleId ? Number(d.receivedFromBuyer) || 0 : received.get(d.id) || 0;
    const target = d.saleId ? Number(d.salePrice) || 0 : D;
    return {
      dealId: d.id, dealNumber: d.dealNumber, date: d.date, agencyName: d.agency?.name || '', agentName: d.agent?.name || null,
      storeName: d.store?.name || '', providerName: d.provider?.name || '', withdrawnLimit: L,
      agentPct: L > 0 ? Math.round((A / L) * 10000) / 100 : 0, agentAmount: A, paid: r2(p), left: r2(A - p),
      shareReceived: target > 0 && got >= target - 0.5, check: A <= 0 && !!d.agent,
    };
  });
  return rows.filter((r) => (!opts.onlyUnpaid || r.left > 0.5) && (!opts.onlyReceived || r.shareReceived));
}

/** Agentga to'lov rejasi: tanlangan cheklar, summa ≤ qoldiqlar yig'indisi */
export async function planAgentPayout(
  db: Db,
  input: { agencyId: string; dealIds: string[]; amount: number; dealAmounts?: Record<string, number> | null }
) {
  const ids = [...new Set((input.dealIds || []).filter(Boolean))];
  if (!ids.length) throw new LedgerError("Agentga to'lov: qaysi cheklar uchun ekanini tanlang", 400, 'AGENT_DEALS');
  const all = await agencyDeals({ agencyId: input.agencyId }, db);
  const byId = new Map(all.map((r) => [r.dealId, r]));
  const chosen: AgentDealRow[] = [];
  for (const id of ids) {
    const r = byId.get(id);
    if (!r) throw new LedgerError("Tanlangan chek shu agentlikniki emas");
    if (r.left <= 0.5) throw new LedgerError(`#${r.dealNumber}: agent ulushi allaqachon to'langan`, 409, 'AGENT_PAID');
    chosen.push(r);
  }
  const totalLeft = r2(chosen.reduce((s, r) => s + r.left, 0));
  if (input.amount > totalLeft + 0.5) {
    throw new LedgerError(`Tanlangan cheklar bo'yicha qoldiq ${totalLeft.toLocaleString('ru-RU')} — undan ko'p to'lab bo'lmaydi`, 409, 'OVER_LEFT');
  }
  const manual = input.dealAmounts && Object.keys(input.dealAmounts).length ? input.dealAmounts : null;
  let parts: { id: string; amount: number }[];
  if (manual) {
    parts = [];
    for (const r of chosen) {
      const a = r2(Number(manual[r.dealId]) || 0);
      if (a < 0 || a > r.left + 0.5) throw new LedgerError(`#${r.dealNumber}: qoldiq ${r.left.toLocaleString('ru-RU')}`, 409, 'OVER_LEFT');
      if (a > 0) parts.push({ id: r.dealId, amount: a });
    }
    const used = r2(parts.reduce((s, p) => s + p.amount, 0));
    if (Math.abs(used - input.amount) > 0.5) throw new LedgerError(`Cheklarga taqsimlangan ${used.toLocaleString('ru-RU')} kirim summasiga teng emas`);
  } else {
    parts = allocateOldestFirst(input.amount, chosen.map((c) => ({ id: c.dealId, left: c.left, date: c.date }))).parts;
  }
  return { links: parts.map((p) => ({ dealId: p.id, amount: p.amount })), totalLeft, diff: r2(input.amount - totalLeft) };
}

export async function applyAgentLinksInTx(tx: Prisma.TransactionClient, ddsId: string, links: { dealId: string; amount: number }[]) {
  for (const l of links) await tx.ddsLink.create({ data: { ddsTransactionId: ddsId, kind: 'AGENT', dealId: l.dealId, amount: l.amount } });
  return links.length;
}
