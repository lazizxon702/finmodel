import { describe, expect, it } from 'vitest';
import { defaultPeriodStatus, isLateEntry, monthRangeOf, periodWriteProblem, prevMonthKey } from '../src/services/calculation.service';

describe('Davrlar (oy) qoidalari', () => {
  it('oldingi oy kaliti (yil chegarasi bilan)', () => {
    expect(prevMonthKey('2026-12')).toBe('2026-11');
    expect(prevMonthKey('2027-01')).toBe('2026-12');
  });

  it('oy chegaralari Toshkent vaqti bo\'yicha', () => {
    const { start, end } = monthRangeOf('2026-11');
    expect(start.toISOString()).toBe('2026-10-31T19:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-30T18:59:59.999Z');
    expect(monthRangeOf('2026-12').end.toISOString()).toBe('2026-12-31T18:59:59.999Z');
  });

  it('yozuvi yo\'q oy: joriy — ochiq, o\'tgan — tekshiruvda, eskisi — yopilgan', () => {
    expect(defaultPeriodStatus('2026-12', '2026-12')).toBe('OPEN');
    expect(defaultPeriodStatus('2026-11', '2026-12')).toBe('REVIEW');
    expect(defaultPeriodStatus('2026-10', '2026-12')).toBe('CLOSED');
  });

  it('bugun kiritilgan 25.11 sanali operatsiya — kechikib kiritilgan', () => {
    const now = new Date('2026-12-01T10:00:00+05:00');
    expect(isLateEntry(new Date('2026-11-25T12:00:00+05:00'), now)).toBe(true);
    expect(isLateEntry(new Date('2026-12-01T00:30:00+05:00'), now)).toBe(false);
    // 30.11 23:30 Toshkent = noyabr (UTC bo'yicha ham 30.11)
    expect(isLateEntry(new Date('2026-11-30T23:30:00+05:00'), now)).toBe(true);
  });

  it('ochiq oyga hamma yozadi', () => {
    expect(periodWriteProblem('OPEN', '2026-12', 'REGISTRATURA', null)).toBeNull();
  });

  it('tekshiruvdagi oy: registrator yoza olmaydi; moliyachi sababsiz yoza olmaydi, sabab bilan yozadi', () => {
    expect(periodWriteProblem('REVIEW', '2026-11', 'REGISTRATURA', 'sabab bor')?.code).toBe('PERIOD_ROLE');
    expect(periodWriteProblem('REVIEW', '2026-11', 'MANAGER', 'sabab bor')?.code).toBe('PERIOD_ROLE');
    expect(periodWriteProblem('REVIEW', '2026-11', undefined, 'sabab bor')?.code).toBe('PERIOD_ROLE');
    expect(periodWriteProblem('REVIEW', '2026-11', 'CFO', '')?.code).toBe('PERIOD_REASON');
    expect(periodWriteProblem('REVIEW', '2026-11', 'CFO', 'abc')?.code).toBe('PERIOD_REASON');
    expect(periodWriteProblem('REVIEW', '2026-11', 'CFO', 'Novza to\'lovi kiritilmagan edi')).toBeNull();
    expect(periodWriteProblem('REVIEW', '2026-11', 'ADMIN', 'unutilgan chiqim')).toBeNull();
  });

  it('yopilgan oyni hech kim o\'zgartira olmaydi (admin ham, sabab bilan ham)', () => {
    const p = periodWriteProblem('CLOSED', '2026-11', 'ADMIN', 'juda muhim sabab');
    expect(p?.code).toBe('PERIOD_CLOSED');
    expect(p?.status).toBe(403);
    expect(p?.message).toContain('2026-yil noyabr');
  });
});

import { checkExpenseDate } from '../src/services/calculation.service';
describe('Chek chiqimi sanasi (tasdiqlashda)', () => {
  const at = (s: string) => new Date(`${s}+05:00`);
  it('shu oy cheki keyingi kuni tasdiqlansa — chiqim chek sanasida', () => {
    expect(checkExpenseDate(at('2026-12-07T15:00:00'), at('2026-12-08T10:00:00'))).toEqual(at('2026-12-07T15:00:00'));
  });
  it("o'tgan oy cheki yangi oyda tasdiqlansa — tasdiqlangan kun (yopiladigan oyga tushmaydi)", () => {
    expect(checkExpenseDate(at('2026-11-30T15:00:00'), at('2026-12-01T10:00:00'))).toEqual(at('2026-12-01T10:00:00'));
  });
  it('kelajak sanali chek — tasdiqlangan vaqt', () => {
    expect(checkExpenseDate(at('2026-12-20T15:00:00'), at('2026-12-08T10:00:00'))).toEqual(at('2026-12-08T10:00:00'));
  });
});
