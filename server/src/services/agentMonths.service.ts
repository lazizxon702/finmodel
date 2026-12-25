/**
 * Agentlarga qarzimiz oyma-oy (egasi, 25.12.2026: "доли агентов тоже делай как приход от Ребуса, но … мы будем дать деньги, расход").
 * Provayder qarzi (providerMonths) bilan bir xil qoida, yo'nalishi teskari: kerak — chekdagi agent ulushi, to'lov — DDS chiqimi.
 * "Umumiy summa" to'lovi (DdsTransaction.lump + agencyId) o'z davri cheklarini eng eskisidan yopadi, ortig'i shu davr avansi.
 * Umumiy to'lovlar taqsimoti har o'qishda qaytadan hisoblanadi (ulush o'zgarsa ham to'g'ri); DdsLink (AGENT) — chek kartochkasi uchun nusxasi.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { LedgerError } from './ledgerError';
import { REGISTRATURA_AGENCY_NAME, inPayPeriod, isMonthKey, isNoCommissionAgency, nextMonthKey, normalizePayPeriod, paymentBuckets, providerMonthRows, settleAdvances, tashkentMonthKey } from './calculation.service';
import { agencyDeals } from './agentPayout.service';

type Db = Prisma.TransactionClient | typeof prisma;
type Ag = { id: string; name: string };
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Ulush hisoblanadigan agentliklar (Anvar va Registraturasiz) */
export async function agentAgencies(db: Db = prisma): Promise<Ag[]> {
  const rows = await db.agency.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } });
  return rows.filter((a) => !isNoCommissionAgency(a.name) && a.name !== REGISTRATURA_AGENCY_NAME);
}

/** Agentlik cheklari (chekma-chek to'langani ayrilgan qoldiq bilan), umumiy to'lovlari va ularning taqsimoti */
async function agentDebt(ag: Ag, db: Db) {
  const rows = isNoCommissionAgency(ag.name) ? [] : (await agencyDeals({ agencyId: ag.id }, db)).filter((d) => d.agentAmount > 0);
  const [picked, lumps] = await Promise.all([
    db.ddsLink.groupBy({
      by: ['dealId'],
      where: { kind: 'AGENT', dealId: { in: rows.map((d) => d.dealId) }, ddsTransaction: { lump: false, stornedAt: null, stornoOfId: null } },
      _sum: { amount: true },
    }),
    db.ddsTransaction.findMany({
      where: { agencyId: ag.id, type: 'EXPENSE', lump: true, stornedAt: null, stornoOfId: null },
      orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }],
      select: { id: true, dateTime: true, amount: true, payMonth: true, carries: { select: { fromYm: true, toYm: true, amount: true } } },
    }),
  ]);
  const paid = new Map(picked.map((p) => [p.dealId, Number(p._sum.amount) || 0]));
  const deals = rows.map((d) => ({ ...d, id: d.dealId, expected: d.agentAmount, left: r2(d.agentAmount - (paid.get(d.dealId) || 0)) }));
  const advances = lumps.flatMap((t) =>
    [...paymentBuckets({ payMonth: t.payMonth, dateTime: t.dateTime, amount: Number(t.amount), links: [], carries: t.carries.map((c) => ({ ...c, amount: Number(c.amount) })) })]
      .filter(([, b]) => b.amount > 0.004)
      .map(([ym, b]) => ({ id: t.id, ym, free: b.amount }))
  );
  return { deals, advances, plan: settleAdvances(deals, advances) };
}

/** Oylar jadvali: Oy | Cheklar | Berishimiz kerak | To'langan | Avans | Qarzimiz. `others` — tanlangan davrdan tashqari qoldiqlar */
export async function agentMonths(ag: Ag, period: string | null = null, db: Db = prisma) {
  const { deals, advances } = await agentDebt(ag, db);
  return {
    agencyId: ag.id,
    name: ag.name,
    pool: [ag.name],
    ...providerMonthRows(deals, advances, { within: period }),
    others: period ? providerMonthRows(deals, advances, { outside: period }).rows.filter((r) => r.debt > 0.5 || r.advance > 0.5) : [],
  };
}

/** To'lov formasi: davr bo'yicha HAMMA agentlarga qarzimiz (egasi, 25.12.2026: Rebus blokidagi kabi ro'yxat va jami) */
export async function agentsSummary(period: string, db: Db = prisma) {
  const all = await Promise.all((await agentAgencies(db)).map((a) => agentMonths(a, period, db)));
  const others = new Map<string, { ym: string; debt: number; advance: number }>();
  for (const o of all.flatMap((m) => m.others)) {
    const x = others.get(o.ym) || { ym: o.ym, debt: 0, advance: 0 };
    others.set(o.ym, { ym: o.ym, debt: r2(x.debt + o.debt), advance: r2(x.advance + o.advance) });
  }
  return {
    period,
    agents: all
      .map((m) => ({ id: m.agencyId, name: m.name, count: m.totals.count, debt: m.totals.debt, advance: m.totals.advance }))
      .sort((a, b) => b.debt - a.debt || a.name.localeCompare(b.name)),
    others: [...others.values()].sort((a, b) => a.ym.localeCompare(b.ym)),
  };
}

/** Bitta davr: cheklari va shu davrga tegishli to'lovlari */
export async function agentMonthDetail(ag: Ag, ymRaw: string, db: Db = prisma) {
  const ym = normalizePayPeriod(ymRaw);
  if (!ym) throw new LedgerError("Davr noto'g'ri (masalan 2026-12)");
  const { deals: all, advances, plan } = await agentDebt(ag, db);
  const deals = all.filter((d) => inPayPeriod(d.date, ym));
  const ids = new Set(deals.map((d) => d.dealId));
  const [txs, customers] = await Promise.all([
    db.ddsTransaction.findMany({
      where: { type: 'EXPENSE', stornedAt: null, stornoOfId: null, OR: [{ agencyId: ag.id }, { links: { some: { kind: 'AGENT', dealId: { in: [...ids] } } } }] },
      orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }],
      select: { id: true, txNumber: true, dateTime: true, account: true, description: true, lump: true, amount: true, links: { where: { kind: 'AGENT' }, select: { dealId: true, amount: true } } },
    }),
    db.deal.findMany({ where: { id: { in: [...ids] } }, select: { id: true, customerName: true } }),
  ]);
  const nameOf = new Map(customers.map((c) => [c.id, c.customerName]));
  const payments = txs
    .map((t) => {
      const mine = t.lump ? plan.links.filter((l) => l.ddsTransactionId === t.id) : t.links.map((l) => ({ ...l, amount: Number(l.amount), fromYm: '' }));
      const got = advances.filter((a) => a.id === t.id && a.ym === ym).reduce((s, a) => s + a.free, 0);
      return {
        id: t.id, txNumber: t.txNumber, date: t.dateTime, account: t.account, description: t.description, lump: t.lump, amount: Number(t.amount),
        used: r2(mine.filter((l) => l.dealId && ids.has(l.dealId)).reduce((s, l) => s + l.amount, 0)),
        free: r2(Math.max(0, got - mine.filter((l) => l.fromYm === ym).reduce((s, l) => s + l.amount, 0))),
      };
    })
    .filter((p) => p.used > 0 || p.free > 0.5);
  const carries = await db.advanceCarry.findMany({
    where: { OR: [{ fromYm: ym }, { toYm: ym }], ddsTransaction: { agencyId: ag.id, stornedAt: null } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, fromYm: true, toYm: true, amount: true, date: true, note: true, ddsTransaction: { select: { txNumber: true } } },
  });
  return {
    ym,
    deals: deals.map((d) => {
      const left = plan.left.get(d.dealId)!;
      return { dealId: d.dealId, dealNumber: d.dealNumber, date: d.date, storeName: d.storeName, customerName: nameOf.get(d.dealId) || null, expected: d.expected, paid: r2(d.expected - left), left };
    }),
    payments,
    carries: carries.map(({ ddsTransaction, ...c }) => ({ ...c, amount: Number(c.amount), txNumber: ddsTransaction.txNumber })),
  };
}

/** Umumiy to'lovlar bog'lanishini (chek kartochkasidagi "agentga to'langan") hozirgi taqsimot bilan yangilaydi. Kassa o'zgarmaydi */
export async function refreshAgentLinksInTx(tx: Prisma.TransactionClient, ag: Ag) {
  const { plan } = await agentDebt(ag, tx);
  await tx.ddsLink.deleteMany({ where: { kind: 'AGENT', ddsTransaction: { agencyId: ag.id, lump: true } } });
  if (plan.links.length) await tx.ddsLink.createMany({ data: plan.links.map((l) => ({ ...l, kind: 'AGENT' })) });
  return plan;
}

/** To'lov o'chirilgan yoki chek ulushi o'zgargandan keyin. Hisob har o'qishda qaytadan qilinadi — xato bo'lsa asosiy amal to'xtamaydi */
export async function refreshAgentLinks(agencyId: string | null | undefined): Promise<void> {
  if (!agencyId) return;
  try {
    if (!(await prisma.ddsTransaction.count({ where: { agencyId, lump: true } }))) return;
    const ag = await prisma.agency.findUnique({ where: { id: agencyId }, select: { id: true, name: true } });
    if (ag) await prisma.$transaction((tx) => refreshAgentLinksInTx(tx, ag), { timeout: 30_000 });
  } catch (e) {
    console.error("[agent] to'lovlarni qayta taqsimlashda xato:", e);
  }
}

/** Avansni keyingi oyga o'tkazish: shu oy qarzi yopilgandan keyin qolgan pul. DDS yozuvi yaratilmaydi */
export async function carryAgentAdvanceInTx(tx: Prisma.TransactionClient, ag: Ag, input: { ym: string; date: Date; note: string; userId: string | null }) {
  const { ym } = input;
  if (!isMonthKey(ym)) throw new LedgerError("Oy noto'g'ri (masalan 2026-12)");
  if (input.note.trim().length < 3) throw new LedgerError('Izoh yozing (kamida 3 belgi)');
  const { advances, plan } = await agentDebt(ag, tx);
  if ((plan.rest.get(ym) || 0) <= 0.5) throw new LedgerError(`${ag.name}: ${ym} oyida o'tkaziladigan ortiqcha pul yo'q`, 409);
  const toYm = nextMonthKey(ym);
  const data = advances
    .filter((a) => a.ym === ym)
    .map((a) => ({ ddsTransactionId: a.id, amount: r2(a.free - plan.links.filter((l) => l.ddsTransactionId === a.id && l.fromYm === ym).reduce((s, l) => s + l.amount, 0)) }))
    .filter((r) => r.amount > 0.004)
    .map((r) => ({ ...r, fromYm: ym, toYm, date: input.date, note: input.note.trim().slice(0, 500), createdById: input.userId }));
  await tx.advanceCarry.createMany({ data });
  await refreshAgentLinksInTx(tx, ag);
  return { fromYm: ym, toYm, amount: r2(data.reduce((s, r) => s + r.amount, 0)) };
}

/** Saqlangan agent to'lovining davrini o'zgartirish. Chekma-chek to'lovda cheklar tanlangan — davr faqat umumiy summada ma'noli */
export async function changeAgentPeriodInTx(tx: Prisma.TransactionClient, id: string, key: string): Promise<boolean> {
  const t = await tx.ddsTransaction.findUniqueOrThrow({ where: { id }, select: { lump: true, payMonth: true, dateTime: true, agency: { select: { id: true, name: true } }, _count: { select: { carries: true } } } });
  if (!t.lump) throw new LedgerError("Cheklar bo'yicha to'lovda davr o'zgarmaydi");
  if ((t.payMonth || tashkentMonthKey(t.dateTime)) === key) return false;
  if (t._count.carries) throw new LedgerError("Bu to'lov qoldig'i keyingi oyga o'tkazilgan — davri o'zgarmaydi", 409);
  await tx.ddsTransaction.update({ where: { id }, data: { payMonth: key } });
  await refreshAgentLinksInTx(tx, t.agency!);
  return true;
}
