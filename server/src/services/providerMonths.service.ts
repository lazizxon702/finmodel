/**
 * Provayder qarzi oyma-oy (TZ 24.12.2026): oylar jadvali, oy tafsiloti, avansni keyingi oyga qo'lda o'tkazish,
 * "umumiy summa" to'lovlarini oy ichida qayta taqsimlash va foizni sana oralig'idagi eski cheklarga qo'llash.
 * Sof qoidalar — calculation.service.ts (paymentBuckets, distributeMonth, providerMonthRows).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { LedgerError } from './ledgerError';
import { distributeMonth, inPayPeriod, isMonthKey, isQodirStore, nextMonthKey, normalizePayPeriod, paymentBuckets, payPeriodRange, providerMonthRows, settleAdvances, subtypeDealFilter, tashkentMonthKey } from './calculation.service';
import { changeAgentPeriodInTx } from './agentMonths.service';
import { linkPoolFor, linkStartDate, poolParts, providerDeals, providerDebt } from './incomeLink.service';

type Db = Prisma.TransactionClient | typeof prisma;
type Cp = { id: string; name: string; matchNames?: string | null; returnPct?: unknown };
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const LUMP_SELECT = {
  id: true, txNumber: true, dateTime: true, amount: true, payMonth: true, incomeSubtype: true, sourcePerson: true,
  links: { where: { kind: 'DEAL' }, select: { id: true, dealId: true, amount: true, fromYm: true } },
  carries: { select: { fromYm: true, toYm: true, amount: true } },
} satisfies Prisma.DdsTransactionSelect;
export type LumpTx = Prisma.DdsTransactionGetPayload<{ select: typeof LUMP_SELECT }>;

const lumpTxs = (cpId: string, db: Db): Promise<LumpTx[]> =>
  db.ddsTransaction.findMany({
    where: { counterpartyId: cpId, lump: true, stornedAt: null, stornoOfId: null },
    orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }],
    select: LUMP_SELECT,
  });

const bucketsOf = (t: Pick<LumpTx, 'payMonth' | 'dateTime' | 'amount' | 'links' | 'carries'>) =>
  paymentBuckets({
    payMonth: t.payMonth, dateTime: t.dateTime, amount: Number(t.amount),
    links: t.links.map((l) => ({ amount: Number(l.amount), fromYm: l.fromYm })),
    carries: t.carries.map((c) => ({ ...c, amount: Number(c.amount) })),
  });

const poolKey = (parts: string[]) => [...new Set(parts)].sort().join(', ');

/** Oylar jadvali: Oy | Cheklar | Berishi kerak | To'langan | Avans | Qarz. `period` — "Davr" filtri (bo'sh — barcha davrlar) */
export async function providerMonths(cp: Cp, period: string | null = null, db: Db = prisma) {
  const debt = await providerDebt(cp, [], db);
  return { counterpartyId: cp.id, name: cp.name, pool: debt.names, ...providerMonthRows(debt.deals, debt.advances, { within: period }) };
}

/** Bitta oy (yoki boshqa davr): cheklari va shu davrga tegishli to'lovlari */
export async function providerMonthDetail(cp: Cp, ymRaw: string, db: Db = prisma) {
  const ym = normalizePayPeriod(ymRaw);
  if (!ym) throw new LedgerError("Davr noto'g'ri (masalan 2026-12)");
  const deals = (await providerDebt(cp, [], db)).deals.filter((d) => inPayPeriod(d.date, ym));
  const ids = new Set(deals.map((d) => d.dealId));
  const txs = await db.ddsTransaction.findMany({
    where: {
      incomeType: { in: ['PROVIDER_RETURN', 'CASH_FOR_GOODS'] }, type: 'INCOME', stornedAt: null, stornoOfId: null,
      OR: [{ counterpartyId: cp.id }, { links: { some: { kind: 'DEAL', dealId: { in: [...ids] } } } }],
    },
    orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }],
    select: { ...LUMP_SELECT, lump: true, account: true, description: true, counterpartyId: true },
  });
  const payments = txs
    .map((t) => ({
      id: t.id, txNumber: t.txNumber, date: t.dateTime, account: t.account, sourcePerson: t.sourcePerson, description: t.description, lump: t.lump,
      amount: Number(t.amount),
      /** Shu oy cheklariga ketgan qismi */
      used: r2(t.links.filter((l) => l.dealId && ids.has(l.dealId)).reduce((s, l) => s + Number(l.amount), 0)),
      /** Shu oyda hali ishlatilmagan qismi (avans) */
      free: t.counterpartyId === cp.id ? Math.max(0, bucketsOf(t).get(ym)?.free || 0) : 0,
    }))
    .filter((p) => p.used > 0 || p.free > 0.5);
  const carries = await db.advanceCarry.findMany({
    where: { counterpartyId: cp.id, OR: [{ fromYm: ym }, { toYm: ym }], ddsTransaction: { stornedAt: null } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, fromYm: true, toYm: true, amount: true, date: true, note: true, ddsTransaction: { select: { txNumber: true } } },
  });
  return {
    ym, deals, payments,
    carries: carries.map(({ ddsTransaction, ...c }) => ({ ...c, amount: Number(c.amount), txNumber: ddsTransaction.txNumber })),
  };
}

/** "Qoldiqni keyingi oyga o'tkazish": avval shu oy qarzi yopiladi, qolgan avans keyingi oyga ko'chadi. DDS yozuvi yaratilmaydi */
export async function carryAdvanceInTx(tx: Prisma.TransactionClient, cp: Cp, input: { ym: string; date: Date; note: string; userId: string | null }) {
  if (!isMonthKey(input.ym)) throw new LedgerError("Oy noto'g'ri (masalan 2026-12)");
  if (input.note.trim().length < 3) throw new LedgerError('Izoh yozing (kamida 3 belgi)');
  const debt = await providerDebt(cp, [], tx);
  const adv = debt.advances.filter((r) => r.ym === input.ym);
  const plan = settleAdvances(debt.deals, adv);
  if ((plan.rest.get(input.ym) || 0) <= 0.5) throw new LedgerError(`${cp.name}: ${input.ym} oyida o'tkaziladigan ortiqcha pul yo'q`, 409);
  const used = new Map<string, number>();
  for (const l of plan.links) used.set(l.ddsTransactionId, r2((used.get(l.ddsTransactionId) || 0) + l.amount));
  if (plan.links.length) await tx.ddsLink.createMany({ data: plan.links.map((l) => ({ ...l, kind: 'DEAL' })) });
  const toYm = nextMonthKey(input.ym);
  const data = adv
    .map((r) => ({ ddsTransactionId: r.id, amount: r2(r.free - (used.get(r.id) || 0)) }))
    .filter((r) => r.amount > 0.004)
    .map((r) => ({ ...r, counterpartyId: cp.id, fromYm: input.ym, toYm, date: input.date, note: input.note.trim().slice(0, 500), createdById: input.userId }));
  await tx.advanceCarry.createMany({ data });
  return { fromYm: input.ym, toYm, amount: r2(data.reduce((s, r) => s + r.amount, 0)) };
}

/**
 * Bitta kontragentning bitta davrdagi (oy, sanalar yoki barcha davrlar) "umumiy summa" to'lovlarini qaytadan taqsimlaydi: eski bog'lanishlari olinadi va pul
 * faqat shu oy cheklariga (eng eskisidan) yoziladi. "Cheklar bo'yicha" to'lovlarga tegilmaydi. `write: false` — faqat hisob.
 */
export async function redistributeLumpMonth(db: Db, cp: Cp, ym: string, opts: { write: boolean; txs?: LumpTx[] }) {
  const txs = opts.txs || (await lumpTxs(cp.id, db));
  const home = (t: LumpTx) => t.payMonth || tashkentMonthKey(t.dateTime);
  const pays = txs.map((t) => ({ t, amount: bucketsOf(t).get(ym)?.amount || 0 })).filter((p) => p.amount > 0.004);
  const old = txs.flatMap((t) => t.links.filter((l) => (l.fromYm || home(t)) === ym));
  const back = new Map<string, number>();
  for (const l of old) if (l.dealId) back.set(l.dealId, r2((back.get(l.dealId) || 0) + Number(l.amount)));

  const { start, end } = payPeriodRange(ym);
  const from = linkStartDate();
  const providers = (await db.counterparty.findMany({ where: { group: 'PROVIDER' }, select: { name: true } })).map((p) => p.name);
  const pools = new Map<string, Set<string>>();
  const deals = new Map<string, { id: string; left: number; date: Date }>();
  for (const { t } of pays) {
    const key = poolKey(poolParts(t));
    if (pools.has(key)) continue;
    const pool = (await linkPoolFor(cp, { subtype: key }, db)).cp;
    const keep = subtypeDealFilter(cp.name, poolParts(t), providers);
    const rows = (await providerDeals(pool, { from: from && from > start ? from : start, to: end }, db)).filter((d) => !d.sold && keep(d));
    pools.set(key, new Set(rows.map((d) => d.dealId)));
    for (const d of rows) deals.set(d.dealId, { id: d.dealId, left: r2(d.left + (back.get(d.dealId) || 0)), date: d.date });
  }
  const plan = distributeMonth(pays.map(({ t, amount }) => ({ id: t.id, amount, pool: pools.get(poolKey(poolParts(t)))! })), [...deals.values()]);
  if (opts.write) {
    await db.ddsLink.deleteMany({ where: { id: { in: old.map((l) => l.id) } } });
    if (plan.links.length) await db.ddsLink.createMany({ data: plan.links.map((l) => ({ ...l, kind: 'DEAL', fromYm: ym })) });
  }
  return { ym, payments: pays.length, amount: r2(pays.reduce((s, p) => s + p.amount, 0)), oldLinks: old.length, links: plan.links, advance: plan.rest, released: back };
}

/**
 * Saqlangan provayder to'lovining davrini o'zgartirish (TZ 24.12.2026, 6.6). Umumiy summa — eski va yangi davr to'lovlari qayta
 * taqsimlanadi; "cheklar bo'yicha" — tanlangan cheklar o'zgarmaydi, faqat davr (va avansi) ko'chadi. Kassa o'zgarmaydi.
 */
export async function changePayPeriodInTx(tx: Prisma.TransactionClient, id: string, key: string): Promise<boolean> {
  const t = await tx.ddsTransaction.findUniqueOrThrow({
    where: { id },
    select: { ...LUMP_SELECT, lump: true, incomeType: true, stornedAt: true, stornoOfId: true, counterparty: true, agencyId: true },
  });
  if (t.agencyId && !t.stornedAt && !t.stornoOfId) return changeAgentPeriodInTx(tx, id, key);
  if (t.incomeType !== 'PROVIDER_RETURN' || !t.counterparty || t.stornedAt || t.stornoOfId) throw new LedgerError("Davr faqat provayder qaytargan pulda va agentga to'lovda o'zgartiriladi");
  const old = t.payMonth || tashkentMonthKey(t.dateTime);
  if (old === key) return false;
  if (t.carries.length) throw new LedgerError("Bu to'lov qoldig'i keyingi oyga o'tkazilgan — davri o'zgarmaydi", 409);
  if (t.lump) await tx.ddsLink.deleteMany({ where: { ddsTransactionId: id, kind: 'DEAL' } });
  else await tx.ddsLink.updateMany({ where: { ddsTransactionId: id, kind: 'DEAL' }, data: { fromYm: key } });
  await tx.ddsTransaction.update({ where: { id }, data: { payMonth: key } });
  if (t.lump) for (const k of [old, key]) await redistributeLumpMonth(tx, t.counterparty, k, { write: true });
  return true;
}

// ─────────────── Foizni sana oralig'idagi eski cheklarga qo'llash ───────────────

/** Qaysi cheklarning foizi o'zgaradi: sotilmagan, foizli sxemali, shu kontragent; "cheklar bo'yicha" to'langanlarga tegilmaydi */
export async function planRateApply(db: Db, rate: { counterparty: { name: string }; pct: unknown; validFrom: Date | null; validTo: Date | null }) {
  const pct = Number(rate.pct);
  const start = linkStartDate();
  const from = rate.validFrom && start ? new Date(Math.max(+rate.validFrom, +start)) : rate.validFrom || start;
  const rows = await db.deal.findMany({
    where: {
      approvalStatus: { not: 'REJECTED' }, saleId: null, shareScheme: { in: ['PERCENT', 'MINUS'] },
      shareCounterparty: { equals: rate.counterparty.name, mode: 'insensitive' },
      date: { ...(from ? { gte: from } : {}), ...(rate.validTo ? { lte: rate.validTo } : {}) },
    },
    orderBy: { date: 'asc' },
    select: { id: true, dealNumber: true, date: true, withdrawnLimit: true, calculatedAmount: true, agentAmount: true, profit: true, shareScheme: true, shareValue: true, shareAmount: true, store: { select: { name: true } } },
  });
  const changed = rows.filter((d) => !isQodirStore(d.store?.name) && Math.abs(Number(d.shareAmount) - r2(Number(d.withdrawnLimit) * pct)) > 0.5);
  const picked = new Set(
    (await db.ddsLink.findMany({
      where: { kind: 'DEAL', dealId: { in: changed.map((d) => d.id) }, ddsTransaction: { lump: false, stornedAt: null, stornoOfId: null } },
      select: { dealId: true },
    })).map((l) => l.dealId)
  );
  const items = changed.filter((d) => !picked.has(d.id)).map((d) => {
    const oldShare = Number(d.shareAmount) || 0;
    const newShare = r2(Number(d.withdrawnLimit) * pct);
    // Foyda D − mijozga − agent bo'yicha yozilgan bo'lsagina o'zgaradi (qo'lda / eski usulda yozilgani saqlanadi)
    const own = Math.abs(Number(d.profit) - (oldShare - Number(d.calculatedAmount) - Number(d.agentAmount))) < 1;
    return { id: d.id, dealNumber: d.dealNumber, date: d.date, oldShare, newShare, profit: Number(d.profit), profitDelta: own ? r2(newShare - oldShare) : 0, limit: Number(d.withdrawnLimit) };
  });
  const sum = (k: 'oldShare' | 'newShare' | 'profitDelta') => r2(items.reduce((s, i) => s + i[k], 0));
  return { items, count: items.length, skippedPaid: picked.size, oldShare: sum('oldShare'), newShare: sum('newShare'), profitDelta: sum('profitDelta') };
}

export async function applyRateInTx(tx: Prisma.TransactionClient, rate: Parameters<typeof planRateApply>[1]) {
  const plan = await planRateApply(tx, rate);
  const pct = Number(rate.pct);
  for (const d of plan.items) {
    await tx.deal.update({
      where: { id: d.id },
      data: {
        shareScheme: 'PERCENT', shareValue: pct, shareAmount: d.newShare, shareEstimated: false,
        ...(d.profitDelta ? { profit: r2(d.profit + d.profitDelta), marginPct: d.limit > 0 ? (d.profit + d.profitDelta) / d.limit : 0 } : {}),
      },
    });
  }
  // Kutilgan summa o'zgardi — shu oylardagi umumiy to'lovlar qayta taqsimlanadi (shu cheklarni yopgan hamma kontragent)
  const payers = await tx.counterparty.findMany({ where: { dds: { some: { lump: true, stornedAt: null } } } });
  for (const cp of plan.count ? payers : []) {
    const txs = await lumpTxs(cp.id, tx);
    const keys = [...new Set(txs.flatMap((t) => [...bucketsOf(t).keys()]))].filter((k) => plan.items.some((d) => inPayPeriod(d.date, k)));
    for (const k of keys) await redistributeLumpMonth(tx, cp, k, { write: true });
  }
  return plan;
}
