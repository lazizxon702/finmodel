/** TZ «прибыль по чекам» (13.12.2026): qabul mezonlari — L = 10 000 000, mijozga 7 000 000, agentga 500 000 */
import { describe, expect, it } from 'vitest';
import {
  allocateDaftarAmount,
  allocateLump,
  allocateOldestFirst,
  calcShareAmount,
  CalculationService,
  dealMargin,
  dealMoneyView,
  distributeMonth,
  isLumpPayer,
  monthRange,
  nextMonthKey,
  paymentBuckets,
  providerMonthRows,
  resolveAgentRate,
  resolveShareScheme,
  withCounterpartyRates,
  type ProfitRules,
  type ShareSchemeItem,
} from '../src/services/calculation.service';

const SCHEMES: ShareSchemeItem[] = [
  { storeName: 'Variant RB', kind: 'PERCENT', value: 0.87, counterparty: 'Rebus', validFrom: '2026-11-16T00:00:00+05:00' },
  { storeName: 'Alif RB', kind: 'PERCENT', value: 0.87, counterparty: 'Rebus', validFrom: '2026-11-16T00:00:00+05:00' },
  { storeName: 'Iman', providerName: 'Imanum', kind: 'GOODS', value: 0 },
  { storeName: 'Iman', providerName: 'Imanum', kind: 'PERCENT', value: 0.85, counterparty: 'Iman', validFrom: '2026-11-16T00:00:00+05:00' },
  { storeName: 'Trust', kind: 'MINUS', value: 0.015, counterparty: 'Trust' },
  { storeName: 'Planet Phone', kind: 'MINUS', value: 0.03, counterparty: 'Planet Phone' },
  { providerName: 'Birzum', kind: 'MINUS', value: 0.05, counterparty: 'Birzum' },
  { storeName: 'Media park Angren', kind: 'GOODS', value: 0 },
];
const rules = (extra: Partial<ProfitRules> = {}) => Object.assign([], { schemes: SCHEMES, agentRates: [] }, extra) as ProfitRules;
const deal = (storeName: string, providerName: string, extra: Record<string, unknown> = {}) =>
  CalculationService.calculateDeal(
    {
      customerLimit: 10_000_000,
      withdrawnLimit: 10_000_000,
      calculatedAmount: 7_000_000,
      storeName,
      providerName,
      date: '2026-12-05T12:00:00+05:00',
      agentPctOverride: 0.05, // A = 500 000 (qabul misoli)
      ...extra,
    },
    rules()
  );

describe('chek ulushi D va kutilgan foyda (qabul mezonlari)', () => {
  it('Variant/Alif RB: D = 8 700 000, kutilgan = 1 200 000', () => {
    for (const s of ['Variant RB', 'Alif RB']) {
      const r = deal(s, 'Variant online');
      expect([r.shareAmount, r.expectedProfit, r.profit, r.agentAmount]).toEqual([8_700_000, 1_200_000, 1_200_000, 500_000]);
      expect(r.shareCounterparty).toBe('Rebus');
    }
  });
  it('Imanum: D = 8 500 000, kutilgan = 1 000 000; 16.11 gacha — tovar (baho = L)', () => {
    expect([deal('Iman', 'Imanum').shareAmount, deal('Iman', 'Imanum').expectedProfit]).toEqual([8_500_000, 1_000_000]);
    const old = deal('Iman', 'Imanum', { date: '2026-11-10T12:00:00+05:00' });
    expect([old.shareScheme, old.shareAmount, old.shareEstimated]).toEqual(['GOODS', 10_000_000, true]);
  });
  it('Trust 1,5%: 9 850 000 / 2 350 000; Planet Phone 3%: 9 700 000 / 2 200 000; Birzum 5%: 9 500 000 / 2 000 000', () => {
    expect([deal('Trust', 'Trust 1').shareAmount, deal('Trust', 'Trust 1').expectedProfit]).toEqual([9_850_000, 2_350_000]);
    expect([deal('Planet Phone', 'Finsum Nasiya').shareAmount, deal('Planet Phone', 'Finsum Nasiya').expectedProfit]).toEqual([9_700_000, 2_200_000]);
    expect([deal('Xusanboy', 'Birzum').shareAmount, deal('Xusanboy', 'Birzum').expectedProfit]).toEqual([9_500_000, 2_000_000]);
  });
  it('Tovar Angren, sotilgan 8 500 000: D = 8 500 000, foyda 1 000 000; sotilmagan — baho', () => {
    const sold = deal('Media park Angren', 'Alif Online', { status: 'SOLD', salePrice: 8_500_000 });
    expect([sold.shareAmount, sold.shareEstimated, sold.profit, sold.shareScheme]).toEqual([8_500_000, false, 1_000_000, 'GOODS']);
    const unsold = deal('Media park Angren', 'Alif Online', { status: 'IN_WAREHOUSE' });
    expect([unsold.shareAmount, unsold.shareEstimated]).toEqual([10_000_000, true]);
  });
  it('sxemasiz — "limit − 0%"; chekka bog\'langan sxema qoidadan ustun', () => {
    const none = deal('Mamlakat', 'Payme');
    expect([none.shareAmount, none.expectedProfit]).toEqual([10_000_000, 2_500_000]);
    const locked = deal('Variant RB', 'Variant online', { lockedScheme: { kind: 'PERCENT', value: 0.8, counterparty: 'Rebus', payDays: null } });
    expect(locked.shareAmount).toBe(8_000_000);
  });
  it('agentlik foizi (Asadbek dekabr Trust 10%) va chekdagi foiz ustunligi', () => {
    const rates = [{ agencyName: 'Asadbek', providerName: 'Trust 1', pct: 0.1, validFrom: '2026-12-01T00:00:00+05:00' }];
    expect(resolveAgentRate('Asadbek', 'Trust', 'Trust 1', rates, '2026-12-03')).toBe(0.1);
    expect(resolveAgentRate('Asadbek', 'Trust', 'Trust 1', rates, '2026-11-20')).toBeNull();
    const r = CalculationService.calculateDeal(
      { customerLimit: 10_000_000, withdrawnLimit: 10_000_000, calculatedAmount: 7_000_000, storeName: 'Trust', providerName: 'Trust 1', date: '2026-12-05', agencyName: 'Asadbek' },
      rules({ agentRates: rates })
    );
    expect([r.agentAmount, r.expectedProfit]).toEqual([1_000_000, 1_850_000]);
  });
  it('resolveShareScheme: do\'kon+provayder aniqroq, sana bo\'yicha keyingisi', () => {
    expect(resolveShareScheme('Iman', 'Imanum', SCHEMES, '2026-11-15T23:00:00+05:00')?.kind).toBe('GOODS');
    expect(resolveShareScheme('Iman', 'Imanum', SCHEMES, '2026-11-16T00:00:00+05:00')?.value).toBe(0.85);
    expect(resolveShareScheme('Variant RB', 'x', SCHEMES, '2026-11-10')).toBeNull();
  });
  it('calcShareAmount daftar: taqsimlangan summa yoki baho', () => {
    expect(calcShareAmount({ kind: 'DAFTAR', value: 0 }, 5_000_000, { daftarAmount: 4_200_000 })).toEqual({ amount: 4_200_000, estimated: false, kind: 'DAFTAR' });
    expect(calcShareAmount({ kind: 'DAFTAR', value: 0 }, 5_000_000).estimated).toBe(true);
    expect(allocateDaftarAmount(10_000_001, [{ id: 'a', withdrawn: 1 }, { id: 'b', withdrawn: 2 }]).reduce((s, x) => s + x.amount, 0)).toBe(10_000_001);
  });
});

describe('pul holati va uchta foyda', () => {
  const base = { shareAmount: 8_700_000, calculatedAmount: 7_000_000, agentAmount: 500_000 };
  it('Rebus misoli: kutilgan 1 200 000 → yalpi 1 700 000 → sof 1 200 000', () => {
    expect(dealMoneyView({ ...base, received: 0, agentPaid: 0 })).toMatchObject({ status: 'WAIT', expectedProfit: 1_200_000, grossProfit: null, netProfit: null });
    expect(dealMoneyView({ ...base, received: 4_000_000, agentPaid: 0 })).toMatchObject({ status: 'PARTIAL', shareLeft: 4_700_000 });
    expect(dealMoneyView({ ...base, received: 8_700_000, agentPaid: 0 })).toMatchObject({ status: 'RECEIVED', grossProfit: 1_700_000, netProfit: null });
    expect(dealMoneyView({ ...base, received: 8_700_000, agentPaid: 500_000 })).toMatchObject({ status: 'CLOSED', netProfit: 1_200_000 });
    expect(dealMoneyView({ ...base, received: 8_000_000, agentPaid: 500_000, closedManually: true })).toMatchObject({ status: 'CLOSED', netProfit: 500_000, difference: -700_000 });
  });
  it('taqsimlash eng eski chekdan, ortgani qoladi', () => {
    const r = allocateOldestFirst(10_000_000, [
      { id: 'new', left: 5_000_000, date: '2026-12-10' },
      { id: 'old', left: 3_000_000, date: '2026-12-01' },
    ]);
    expect(r).toEqual({ parts: [{ id: 'old', amount: 3_000_000 }, { id: 'new', amount: 5_000_000 }], rest: 2_000_000 });
  });
  it('marja: 31 027 000 va 25 250 000 → 5 777 000, 18,62%', () => {
    expect(dealMargin({ calculatedAmount: 25_000_000, agentAmount: 250_000, salePrice: 31_027_000, withdrawn: 30_000_000 })).toMatchObject({ sum: 5_777_000, pct: 18.62, level: 'OK', estimated: false });
    expect(dealMargin({ calculatedAmount: 9_800_000, agentAmount: 0, salePrice: 10_000_000, withdrawn: 1 }).level).toBe('YELLOW');
  });
});

describe("Umumiy summa bilan to'lov (Uzum, Rebus — 23.12.2026)", () => {
  const deals = [
    { id: 'b', left: 300, date: '2026-12-02' },
    { id: 'a', left: 100, date: '2026-12-01' },
  ];
  it("qarzdan kam: eng eski chekdan yopiladi, qarz qoladi", () => {
    expect(allocateLump(150, [], deals)).toEqual({
      newLinks: [{ dealId: 'a', amount: 100 }, { dealId: 'b', amount: 50 }], advanceLinks: [], debt: 400, oldAdvance: 0, debtLeft: 250, prepaid: 0,
    });
  });
  it("qarzdan ko'p: ortig'i oldindan to'lov", () => {
    const r = allocateLump(1000, [], deals);
    expect(r.newLinks.reduce((s, l) => s + l.amount, 0)).toBe(400);
    expect([r.debtLeft, r.prepaid]).toEqual([0, 600]);
  });
  it("oldingi oldindan to'lov avval ishlatiladi", () => {
    const r = allocateLump(100, [{ id: 'tx1', free: 120 }], deals);
    expect(r.advanceLinks).toEqual([{ ddsTransactionId: 'tx1', dealId: 'a', amount: 100 }, { ddsTransactionId: 'tx1', dealId: 'b', amount: 20 }]);
    expect(r.newLinks).toEqual([{ dealId: 'b', amount: 100 }]);
    expect([r.debtLeft, r.prepaid]).toEqual([180, 0]);
  });
  it("qarz yo'q: hammasi oldindan to'lov", () => {
    expect(allocateLump(50, [{ id: 't', free: 10 }], [])).toMatchObject({ newLinks: [], advanceLinks: [], debtLeft: 0, prepaid: 60 });
  });
  it('sukut bo\'yicha faqat Rebus va Uzum', () => {
    expect(['Rebus', ' uzum ', 'Iman', 'Trust', null].map(isLumpPayer)).toEqual([true, true, false, false, false]);
  });
});

describe('Provayder qarzi oyma-oy (TZ 24.12.2026)', () => {
  const nov = { id: 'n1', left: 500, date: '2026-11-20T12:00:00+05:00' };
  const d1 = { id: 'd1', left: 300, date: '2026-12-01T00:30:00+05:00' }; // Toshkentda dekabr, UTC da hali noyabr
  const d2 = { id: 'd2', left: 400, date: '2026-12-31T23:30:00+05:00' };
  it('oy chegarasi Toshkent vaqti bilan; yil almashadi', () => {
    const { start, end } = monthRange('2026-12');
    for (const d of [d1, d2]) expect(+new Date(d.date) >= +start && +new Date(d.date) <= +end).toBe(true);
    expect(+new Date('2027-01-01T00:00:00+05:00') > +end).toBe(true);
    expect([nextMonthKey('2026-12'), nextMonthKey('2026-09')]).toEqual(['2027-01', '2026-10']);
  });
  it("to'lov puli: o'z oyida qoladi, faqat qo'lda o'tkazma bilan ko'chadi, bog'lanish o'z oyidan ayriladi", () => {
    const t = { payMonth: '2026-12', dateTime: '2027-01-03T12:00:00+05:00', amount: 1000, links: [{ amount: 600, fromYm: '2026-12' }, { amount: 50, fromYm: '2027-01' }], carries: [{ fromYm: '2026-12', toYm: '2027-01', amount: 300 }] };
    const b = paymentBuckets(t);
    expect(b.get('2026-12')).toEqual({ amount: 700, free: 100 });
    expect(b.get('2027-01')).toEqual({ amount: 300, free: 250 });
    // Oy yozilmagan eski yozuv — to'lov sanasining oyi
    expect([...paymentBuckets({ ...t, payMonth: null, links: [], carries: [] }).keys()]).toEqual(['2027-01']);
  });
  it("oy ichida FIFO; boshqa to'lov cheklariga (pool) tegmaydi; ortig'i qoladi", () => {
    const r = distributeMonth([{ id: 'p1', amount: 350, pool: new Set(['d1', 'd2']) }, { id: 'p2', amount: 500, pool: new Set(['d2']) }], [d2, d1]);
    expect(r.links).toEqual([
      { ddsTransactionId: 'p1', dealId: 'd1', amount: 300 },
      { ddsTransactionId: 'p1', dealId: 'd2', amount: 50 },
      { ddsTransactionId: 'p2', dealId: 'd2', amount: 350 },
    ]);
    expect(r.rest).toBe(150);
  });
  it("jadval: dekabr avansi noyabr qarzini kamaytirmaydi; berishi kerak − to'langan = qarz", () => {
    const x = (d: { date: string; left: number }, expected: number) => ({ date: d.date, left: d.left, expected });
    const { rows, totals } = providerMonthRows([x(nov, 500), x(d1, 1000), { ...x(d2, 400), left: 0 }], [{ ym: '2026-12', free: 450 }]);
    expect(rows).toEqual([
      { ym: '2026-11', count: 1, expected: 500, paid: 0, advance: 0, debt: 500 },
      { ym: '2026-12', count: 2, expected: 1400, paid: 1400, advance: 150, debt: 0 },
    ]);
    expect(totals).toEqual({ count: 3, expected: 1900, paid: 1400, advance: 150, debt: 500 });
  });
  it("TZ misoli: 1 356 812 300 − 1 264 572 250 = 92 240 050", () => {
    expect(providerMonthRows([{ date: d1.date, expected: 1_356_812_300, left: 92_240_050 }], []).rows[0]).toMatchObject({ paid: 1_264_572_250, debt: 92_240_050 });
  });
  it("foiz sana oralig'ida: 16.12 dan Rebus 85% — Alif RB va Variant RB, boshqalarga ta'sir qilmaydi", () => {
    const list = withCounterpartyRates(SCHEMES, [{ counterparty: 'rebus', pct: 0.85, validFrom: '2026-12-16T00:00:00+05:00', validTo: '2026-12-31T23:59:59+05:00' }]);
    const at = (store: string, provider: string, date: string) => resolveShareScheme(store, provider, list, `${date}T12:00:00+05:00`)?.value;
    expect([at('Alif RB', 'Alif Offline', '2026-12-15'), at('Alif RB', 'Alif Offline', '2026-12-16'), at('Variant RB', 'Variant online', '2026-12-20'), at('Alif RB', 'Alif Offline', '2027-01-02')]).toEqual([0.87, 0.85, 0.85, 0.87]);
    expect([at('Trust', 'Trust 1', '2026-12-20'), at('Planet Phone', 'x', '2026-12-20')]).toEqual([0.015, 0.03]);
  });
  it("sxemaning o'z tugash sanasi", () => {
    const list: ShareSchemeItem[] = [{ storeName: 'Alif RB', kind: 'PERCENT', value: 0.85, counterparty: 'Rebus', validFrom: '2026-12-16T00:00:00+05:00', validTo: '2026-12-20T23:59:59+05:00' }];
    expect(resolveShareScheme('Alif RB', 'x', list, '2026-12-20T20:00:00+05:00')?.value).toBe(0.85);
    expect(resolveShareScheme('Alif RB', 'x', list, '2026-12-21T01:00:00+05:00')).toBeNull();
  });
});
