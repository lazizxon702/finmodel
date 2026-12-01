import { describe, expect, it } from 'vitest';
import { APP_PROVIDERS, appProviderOf, isNoGoodsAppDeal, summarizeAppDebts } from '../src/services/calculation.service';

describe('Ilovalar (Payme, Uzum, Birzum, Hamroh, Open)', () => {
  it('ilova faqat aniq nom bo\'yicha taniladi', () => {
    expect(appProviderOf(' payme ')).toBe('Payme');
    expect(appProviderOf('UZUM')).toBe('Uzum');
    expect(appProviderOf('Узум')).toBe('Uzum');
    expect(appProviderOf('Uzum bank')).toBe('Uzum Bank'); // alohida ilova — Uzum bilan aralashmaydi
    expect(appProviderOf('UzumBank')).toBe('Uzum Bank');
    expect(appProviderOf('Birzum')).toBe('Birzum');
    expect(appProviderOf('Hamroh')).toBe('Hamroh');
    expect(appProviderOf('Open')).toBe('Open');
    for (const n of ['Alif Online', 'Trust 1', 'Uzum Market', 'Openbank', 'Imanum', '', null]) expect(appProviderOf(n)).toBeNull();
  });

  it('tovarsiz ilova cheki: provayder ilova va mahsulot yozilmagan', () => {
    expect(isNoGoodsAppDeal('Payme', null)).toBe(true);
    expect(isNoGoodsAppDeal('Payme', 'iPhone 17 256GB Black')).toBe(false); // eski, tovarli chek
    expect(isNoGoodsAppDeal('Alif Online', null)).toBe(false);
  });

  it('har bir ilova ALOHIDA yig\'iladi — summalar bir-biriga qo\'shilmaydi; cheki yo\'q ilova 0 bilan chiqadi', () => {
    const out = summarizeAppDebts([
      { providerName: 'Uzum', withdrawnLimit: 5_000_000 },
      { providerName: 'uzum', withdrawnLimit: 2_500_000 },
      { providerName: 'Hamroh', withdrawnLimit: 1_000_000 },
      { providerName: 'Uzum Bank', withdrawnLimit: 400_000 },
      { providerName: 'Alif Online', withdrawnLimit: 9_000_000 },
    ]);
    expect(out.map((a) => a.app)).toEqual([...APP_PROVIDERS]);
    expect(out.find((a) => a.app === 'Uzum')).toEqual({ app: 'Uzum', count: 2, withdrawnLimit: 7_500_000 });
    expect(out.find((a) => a.app === 'Hamroh')).toEqual({ app: 'Hamroh', count: 1, withdrawnLimit: 1_000_000 });
    expect(out.find((a) => a.app === 'Open')).toEqual({ app: 'Open', count: 0, withdrawnLimit: 0 });
    expect(out.find((a) => a.app === 'Uzum Bank')).toEqual({ app: 'Uzum Bank', count: 1, withdrawnLimit: 400_000 });
    expect(out.reduce((s, a) => s + a.withdrawnLimit, 0)).toBe(8_900_000); // Alif kirmaydi
  });
});

import { appDebtBalance } from '../src/services/calculation.service';
describe('Ilova qarzi qoldig\'i', () => {
  it('qoldiq = tasdiqlangan limitlar − to\'lovlar; ortiqcha to\'lov manfiy qoldiq beradi', () => {
    expect(appDebtBalance([5_000_000, 2_500_000], [3_000_000])).toEqual({ debtTotal: 7_500_000, paidTotal: 3_000_000, debtLeft: 4_500_000 });
    expect(appDebtBalance([], [])).toEqual({ debtTotal: 0, paidTotal: 0, debtLeft: 0 });
    expect(appDebtBalance([1_000_000], [1_500_000]).debtLeft).toBe(-500_000);
  });
});
