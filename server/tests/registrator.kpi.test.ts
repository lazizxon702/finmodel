import { describe, expect, it } from 'vitest';
import { KPI_SETTINGS_DEFAULT, computeRegistratorKpi, isKpiSharedLogin, kpiSettingsFor, resolveKpiRate, type KpiDealInput, type KpiRateRow } from '../src/services/calculation.service';

// TZ "зарплата регистраторов по KPI" (21.12.2026)
const R = (o: Partial<KpiRateRow>): KpiRateRow => ({ id: Math.random().toString(), providerId: null, storeId: null, label: 'x', priority: 8, rate: 12_000, validFrom: '2026-12-01', validTo: null, ...o });
const rates: KpiRateRow[] = [
  R({ providerId: 'birzum', label: 'Birzum', priority: 1, rate: 30_000 }),
  R({ providerId: 'uzum', label: 'Uzum Bank', priority: 3, rate: 24_000 }),
  R({ providerId: 'imanum', label: 'Imanum', priority: 6, rate: 18_000 }),
  R({ storeId: 'alifrb', label: 'Alif RB', priority: 7, rate: 16_000 }),
  R({ label: 'Boshqalar', priority: 8, rate: 12_000 }),
];
let n = 0;
const D = (o: Partial<KpiDealInput>): KpiDealInput => ({
  id: `d${++n}`, dealNumber: n, ymd: '2026-12-10', orderTs: n, approvalStatus: 'APPROVED', providerId: 'uzum', providerName: 'Uzum Bank',
  storeId: 's', storeName: 'Uzum', withdrawnLimit: 1_000_000, registratorError: false, ...o,
});
const S = KPI_SETTINGS_DEFAULT;

describe('registrator KPI', () => {
  it('kunlik reja: 8 ta Uzum — 5×14 000 + 3×34 000 = 172 000', () => {
    const r = computeRegistratorKpi({ deals: Array.from({ length: 8 }, () => D({})), rates, settings: S });
    expect(r.bonusRaw).toBe(172_000);
    expect(r.counts.aboveThreshold).toBe(3);
    expect(r.total).toBe(3_000_000 + 172_000);
  });

  it("6–8 ustuvorlik oddiy stavka, kunlik hisobga kirmaydi; do'kon (Alif RB) va standart", () => {
    const r = computeRegistratorKpi({
      deals: [D({ providerId: 'imanum' }), D({ providerId: 'alifoff', storeId: 'alifrb' }), D({ providerId: 'other', storeId: 'x' })],
      rates,
      settings: S,
    });
    expect(r.deals.map((d) => [d.priority, d.bonus, d.dayIndex])).toEqual([[6, 18_000, null], [7, 16_000, null], [8, 12_000, null]]);
  });

  it('provayder stavkasi do\'kondan ustun', () => {
    expect(resolveKpiRate(rates, { providerId: 'birzum', storeId: 'alifrb', ymd: '2026-12-05' })?.priority).toBe(1);
  });

  it("rad etilgan — 0, kutayotgan jamiga kirmaydi, kunlik hisobni egallamaydi", () => {
    const deals = [D({ approvalStatus: 'REJECTED' }), D({ approvalStatus: 'PENDING_APPROVAL' }), ...Array.from({ length: 5 }, () => D({}))];
    const r = computeRegistratorKpi({ deals, rates, settings: S });
    expect(r.bonusRaw).toBe(5 * 14_000);
    expect(r.counts).toMatchObject({ approved: 5, pending: 1, rejected: 1 });
    expect(r.pendingBonus).toBe(24_000);
  });

  it("xato chek: bonus yo'q, −stavka (Uzum −24 000), kunlik hisobga kirmaydi", () => {
    const deals = [D({ registratorError: true }), ...Array.from({ length: 6 }, () => D({}))];
    const r = computeRegistratorKpi({ deals, rates, settings: S });
    expect(r.penalties).toBe(24_000);
    expect(r.bonusRaw).toBe(5 * 14_000 + 34_000);
    expect(r.total).toBe(3_000_000 + r.bonusRaw - 24_000);
  });

  it('bonus 4 000 000 dan oshsa kesiladi, jarima chegaradan keyin ayriladi', () => {
    const deals = [...Array.from({ length: 200 }, (_, i) => D({ providerId: 'imanum', ymd: `2026-12-${String((i % 28) + 1).padStart(2, '0')}` })), D({ providerId: 'imanum', registratorError: true })];
    const r = computeRegistratorKpi({ deals, rates, settings: S, adjustments: -50_000 });
    expect(r.bonusRaw).toBe(3_600_000);
    const big = computeRegistratorKpi({ deals: Array.from({ length: 300 }, () => D({ providerId: 'imanum' })), rates, settings: S });
    expect(big.bonusCapped).toBe(4_000_000);
    expect(big.capLeft).toBe(0);
    expect(r.total).toBe(3_000_000 + 3_600_000 - 18_000 - 50_000);
  });

  it('yangi stavka sanasidan oldingi cheklar eski stavkada', () => {
    const rs = [R({ providerId: 'imanum', priority: 6, rate: 18_000, validTo: '2026-12-14' }), R({ providerId: 'imanum', priority: 6, rate: 25_000, validFrom: '2026-12-15' }), R({})];
    const r = computeRegistratorKpi({ deals: [D({ providerId: 'imanum', ymd: '2026-12-14' }), D({ providerId: 'imanum', ymd: '2026-12-15' })], rates: rs, settings: S });
    expect(r.deals.map((d) => d.bonus)).toEqual([18_000, 25_000]);
  });

  it('kunlik tartib — tasdiq vaqti bo\'yicha; bugungi hisoblagich', () => {
    const r = computeRegistratorKpi({ deals: [D({ ymd: '2026-12-20', orderTs: 3 }), D({ ymd: '2026-12-20', orderTs: 1 }), D({ ymd: '2026-12-20', orderTs: 2 })], rates, settings: S, todayYmd: '2026-12-20' });
    expect(r.today).toEqual({ ymd: '2026-12-20', topDeals: 3, threshold: 5, leftToBoost: 3 });
    expect(r.byDay).toEqual([{ ymd: '2026-12-20', deals: 3, topDeals: 3, bonus: 42_000, penalty: 0 }]);
  });

  it('sozlamalar: oy oxirigacha kuchga kirgan eng yangisi; umumiy login', () => {
    expect(kpiSettingsFor([{ ...S, fixAmount: 1 }, { ...S, fixAmount: 2, validFrom: '2027-01-01' }], '2026-12-31').fixAmount).toBe(1);
    expect(kpiSettingsFor([], '2026-12-31')).toEqual(S);
    expect(isKpiSharedLogin('Registrator')).toBe(true);
    expect(isKpiSharedLogin('ganixoja')).toBe(false);
  });
});

import { limitSanityProblem } from '../src/services/calculation.service';
describe('limitSanityProblem (#9076 — ortiqcha nol)', () => {
  it('oddiy chek o\'tadi', () => expect(limitSanityProblem(18_432_000, 18_432_000)).toBeNull());
  it('mijoz limiti 0 — faqat chegara', () => expect(limitSanityProblem(0, 30_000_000)).toBeNull());
  it('1000 marta katta — blok', () => expect(limitSanityProblem(18_432_000, 18_432_000_000)).toMatch(/juda katta/));
  it('yechilgan > mijoz limiti — blok', () => expect(limitSanityProblem(10_000_000, 12_000_000)).toMatch(/mijoz limitidan/));
});

import { kpiFixByFact } from '../src/services/calculation.service';
describe('KPI 22.12 dan, fiksa faktga', () => {
  it('fiksa ÷ ish kunlari × ishlagan kunlar', () => {
    expect(kpiFixByFact(3_000_000, 27, 9)).toBe(1_000_000);
    expect(kpiFixByFact(3_000_000, 27, 0)).toBe(0);
    expect(kpiFixByFact(3_000_000, 27, 40)).toBe(3_000_000);
  });
  it('KPI dan oldingi cheklar bonus bermaydi, jami = eski fiksa + KPI fiksa + bonus', () => {
    const rates = [R({ priority: 8, rate: 12_000 })];
    const mk = (ymd: string, n: number): KpiDealInput => ({ id: String(n), dealNumber: n, ymd, orderTs: n, approvalStatus: 'APPROVED', providerId: null, providerName: '', storeId: null, storeName: '', withdrawnLimit: 1, registratorError: false, registratorErrorNote: null });
    const k = computeRegistratorKpi({
      deals: [mk('2026-12-21', 1), mk('2026-12-22', 2)], rates, settings: KPI_SETTINGS_DEFAULT as any, startYmd: '2026-12-22',
      fixBreakdown: { legacyFix: 2_000_000, kpiFix: 500_000, workedDays: 5, workingDays: 30, startYmd: '2026-12-22' },
    });
    expect(k.counts.approved).toBe(1);
    expect(k.bonusRaw).toBe(12_000);
    expect(k.fix).toBe(2_500_000);
    expect(k.total).toBe(2_512_000);
  });
});
