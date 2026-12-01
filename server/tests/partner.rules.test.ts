import { describe, expect, it } from 'vitest';
import { cleanWorkRule, isAgentPayoutCategory, oldestUnpaidDebtDate } from '../src/services/calculation.service';
import { TEMPLATE_SEED } from '../src/services/kaizen.service';

const d = (ymd: string) => new Date(`${ymd}T12:00:00+05:00`);

describe('Hamkor qarzi muddati (TZ 3.6) va agentlarga to\'lov (TZ 2.3)', () => {
  it('eng eski to\'lanmagan qarz: to\'lovlar eng eski qarzdan boshlab yopiladi', () => {
    const debts = [
      { type: 'DEBT', amount: 1000, dateTime: d('2026-12-01') },
      { type: 'DEBT', amount: 500, dateTime: d('2026-12-05') },
      { type: 'DEBT', amount: 700, dateTime: d('2026-12-09') },
    ];
    expect(oldestUnpaidDebtDate(debts)).toEqual(d('2026-12-01'));
    // 1000 to'landi — birinchi qarz yopildi
    expect(oldestUnpaidDebtDate([...debts, { type: 'PAYMENT', amount: 1000, dateTime: d('2026-12-10') }])).toEqual(d('2026-12-05'));
    // 1200: birinchisi yopildi, ikkinchisi qisman — hali ochiq
    expect(oldestUnpaidDebtDate([...debts, { type: 'PAYMENT', amount: 1200, dateTime: d('2026-12-10') }])).toEqual(d('2026-12-05'));
    // hammasi yopilgan / ortiqcha to'langan — qarz yo'q
    expect(oldestUnpaidDebtDate([...debts, { type: 'PAYMENT', amount: 2200, dateTime: d('2026-12-10') }])).toBeNull();
    expect(oldestUnpaidDebtDate([...debts, { type: 'PAYMENT', amount: 5000, dateTime: d('2026-12-10') }])).toBeNull();
    expect(oldestUnpaidDebtDate([])).toBeNull();
  });

  it('yozuvlar tartibsiz kelsa ham sana bo\'yicha hisoblanadi', () => {
    expect(
      oldestUnpaidDebtDate([
        { type: 'DEBT', amount: 300, dateTime: d('2026-12-08') },
        { type: 'PAYMENT', amount: 100, dateTime: d('2026-12-09') },
        { type: 'DEBT', amount: 100, dateTime: d('2026-12-02') },
      ])
    ).toEqual(d('2026-12-08'));
  });

  it('hamkor to\'lov muddati sozlamasi: bo\'sh — nazorat o\'chiq; faqat 1…365 butun son', () => {
    expect(cleanWorkRule('partnerPayDays', '')).toEqual({ value: '' });
    expect(cleanWorkRule('partnerPayDays', '7')).toEqual({ value: '7' });
    expect('error' in cleanWorkRule('partnerPayDays', '0')).toBe(true);
    expect('error' in cleanWorkRule('partnerPayDays', '2.5')).toBe(true);
    expect('error' in cleanWorkRule('partnerPayDays', '900')).toBe(true);
  });

  it('agentlarga to\'lov kategoriyasi taniladi', () => {
    expect(isAgentPayoutCategory("Agentlarga to'lov")).toBe(true);
    expect(isAgentPayoutCategory('Агентам выплата')).toBe(true);
    expect(isAgentPayoutCategory('Ijara')).toBe(false);
  });

  it('"Agentlar ulushi" shabloni oyning 10-sanasida, qolganlari har kuni', () => {
    const agent = TEMPLATE_SEED.find((t) => t.title.startsWith('Agentlar ulushini'))!;
    expect(agent).toMatchObject({ repeat: 'MONTHDAY', repeatValue: 10 });
    expect(TEMPLATE_SEED.filter((t) => t !== agent).every((t) => !t.repeat)).toBe(true);
  });
});
