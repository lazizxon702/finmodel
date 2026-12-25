import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/prisma', () => ({ prisma: {} }));
import { agentMonthDetail, agentMonths, agentsSummary, carryAgentAdvanceInTx, changeAgentPeriodInTx, refreshAgentLinksInTx } from '../src/services/agentMonths.service';

const AG = { id: 'ag', name: 'Nafisa' };
/** Bazasiz: jadvallar xotirada (faqat servis ishlatadigan so'rovlar) */
function fakeDb(deals: { id: string; date: string; share: number }[], txs: any[]) {
  const s = { links: [] as any[], carries: [] as any[] };
  const row = (d: any, i: number) => ({ id: d.id, dealNumber: i + 1, date: new Date(d.date), withdrawnLimit: 1e7, agentAmount: d.share, shareAmount: 0, saleId: null, receivedFromBuyer: 0, salePrice: 0, customerName: 'M', agency: { name: 'Nafisa' }, agent: null, store: { name: 'S' }, provider: { name: 'P' } });
  const isLump = (id: string) => !!txs.find((t) => t.id === id)?.lump;
  const db: any = {
    deal: { findMany: async () => deals.map(row) },
    ddsLink: {
      groupBy: async ({ where }: any) => {
        const m = new Map<string, number>();
        for (const l of s.links) {
          if (l.kind !== where.kind || (where.ddsTransaction?.lump === false && isLump(l.ddsTransactionId))) continue;
          m.set(l.dealId, (m.get(l.dealId) || 0) + l.amount);
        }
        return [...m].map(([dealId, amount]) => ({ dealId, _sum: { amount } }));
      },
      deleteMany: async () => void (s.links = s.links.filter((l) => !isLump(l.ddsTransactionId))),
      createMany: async ({ data }: any) => void s.links.push(...data),
    },
    ddsTransaction: {
      findMany: async ({ where }: any) => txs.filter((t) => !where.lump || t.lump).map((t) => ({ ...t, links: s.links.filter((l) => l.ddsTransactionId === t.id), carries: s.carries.filter((c) => c.ddsTransactionId === t.id) })),
      findUniqueOrThrow: async ({ where }: any) => ({ ...txs.find((t) => t.id === where.id), agency: AG, _count: { carries: s.carries.filter((c) => c.ddsTransactionId === where.id).length } }),
      update: async ({ where, data }: any) => void Object.assign(txs.find((t) => t.id === where.id), data),
    },
    advanceCarry: { createMany: async ({ data }: any) => void s.carries.push(...data), findMany: async () => [] },
  };
  return { db, s };
}
const tx = (id: string, day: string, amount: number, payMonth: string | null, lump = true) => ({ id, txNumber: id, dateTime: new Date(day), amount, payMonth, lump });
const D = [
  { id: 'n1', date: '2026-11-10T07:00:00Z', share: 500 },
  { id: 'd1', date: '2026-12-01T07:00:00Z', share: 300 },
  { id: 'd2', date: '2026-12-05T07:00:00Z', share: 200 },
];

describe("agentlarga qarz oyma-oy (umumiy summa)", () => {
  it("faqat tanlangan oyni eng eski chekdan yopadi, noyabrga tegmaydi", async () => {
    const { db, s } = fakeDb(D, [tx('T1', '2026-12-10T07:00:00Z', 400, '2026-12')]);
    const m = await agentMonths(AG, null, db);
    expect(m.rows.map((r) => [r.ym, r.expected, r.paid, r.debt])).toEqual([['2026-11', 500, 0, 500], ['2026-12', 500, 400, 100]]);
    await refreshAgentLinksInTx(db, AG);
    expect(s.links.map((l) => [l.kind, l.dealId, l.amount])).toEqual([['AGENT', 'd1', 300], ['AGENT', 'd2', 100]]);
    // Bog'lanishlar yozilgandan keyin ham natija bir xil (ikki marta ayrilmaydi)
    expect((await agentMonths(AG, '2026-12', db)).totals).toMatchObject({ paid: 400, debt: 100, advance: 0 });
    expect((await agentMonths(AG, '2026-12', db)).others.map((o) => [o.ym, o.debt])).toEqual([['2026-11', 500]]);
  });

  it("chekma-chek to'langani ayriladi, ortig'i avans, keyingi oyga faqat qo'lda o'tadi", async () => {
    const t = [tx('C', '2026-12-02T07:00:00Z', 300, null, false), tx('T1', '2026-12-10T07:00:00Z', 350, '2026-12')];
    const { db, s } = fakeDb([...D, { id: 'j1', date: '2027-01-03T07:00:00Z', share: 100 }], t);
    s.links.push({ ddsTransactionId: 'C', kind: 'AGENT', dealId: 'd1', amount: 300 });
    const row = async (ym: string) => (await agentMonths(AG, null, db)).rows.find((r) => r.ym === ym);
    expect(await row('2026-12')).toMatchObject({ paid: 500, debt: 0, advance: 150 });
    expect(await row('2027-01')).toMatchObject({ debt: 100, advance: 0 });
    const c = await carryAgentAdvanceInTx(db, AG, { ym: '2026-12', date: new Date(), note: 'yanvarga', userId: null });
    expect(c).toMatchObject({ toYm: '2027-01', amount: 150 });
    expect(await row('2026-12')).toMatchObject({ debt: 0, advance: 0 });
    expect(await row('2027-01')).toMatchObject({ debt: 0, advance: 50 });
    await expect(changeAgentPeriodInTx(db, 'T1', 'ALL')).rejects.toThrow();
    await expect(changeAgentPeriodInTx(db, 'C', 'ALL')).rejects.toThrow();
  });

  it("davr o'zgarsa pul yangi davr cheklariga ko'chadi; tafsilotda chek va to'lov yig'indisi mos", async () => {
    const { db, s } = fakeDb(D, [tx('T1', '2026-12-10T07:00:00Z', 400, '2026-12')]);
    expect(await changeAgentPeriodInTx(db, 'T1', '2026-11')).toBe(true);
    expect(s.links.map((l) => [l.dealId, l.amount])).toEqual([['n1', 400]]);
    const d = await agentMonthDetail(AG, '2026-12', db);
    expect(d.payments).toEqual([]);
    const all = await agentMonthDetail(AG, 'ALL', db);
    expect(all.payments.map((p) => p.used)).toEqual([400]);
    expect(all.deals.reduce((x, q) => x + q.paid, 0)).toBe(400);
  });

  it('ulush hisoblanmaydigan agentlik (Anvar) — qarz yo\'q', async () => {
    const { db } = fakeDb(D, []);
    expect((await agentMonths({ id: 'x', name: 'Anvar' }, null, db)).totals.expected).toBe(0);
  });

  it("to'lov formasi: agentlar ro'yxati va qarz to'lovdan keyin kamayadi", async () => {
    const { db } = fakeDb(D, [tx('T1', '2026-12-10T07:00:00Z', 400, '2026-12')]);
    db.agency = { findMany: async () => [AG, { id: 'x', name: 'Anvar' }] };
    const m = await agentsSummary('2026-12', db);
    expect(m.agents).toEqual([{ id: 'ag', name: 'Nafisa', count: 2, debt: 100, advance: 0 }]);
    expect(m.others).toEqual([{ ym: '2026-11', debt: 500, advance: 0 }]);
  });
});
