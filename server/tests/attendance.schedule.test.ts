import { describe, expect, it } from 'vitest';
import {
  WORK_RULE_DEFAULTS,
  checkInStatus,
  checkOutStatus,
  cleanWorkTime,
  rulesForEmployee,
  unmarkedDayState,
  workHoursProblem,
  type WorkRules,
} from '../src/services/calculation.service';

const R = { ...WORK_RULE_DEFAULTS } as WorkRules;
const m = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));

describe('Shaxsiy ish vaqti (call-markaz grafigi, 14.12.2026)', () => {
  it("vaqt bo'sh bo'lsa — umumiy qoidalar o'zgarmaydi", () => {
    expect(rulesForEmployee(R, null)).toBe(R);
    expect(rulesForEmployee(R, { workStart: null, workEnd: null })).toBe(R);
    expect(rulesForEmployee(R, { workStart: 'xato', workEnd: '' })).toBe(R);
  });

  it("13:00–20:00: oraliqlar 13:00 ga suriladi (+15 daqiqa 50%, +2 soat Kelmadi, −2 soat ochiladi)", () => {
    const r = rulesForEmployee(R, { workStart: '13:00', workEnd: '20:00' });
    expect(r.attOnTimeUntil).toBe('13:00');
    expect(r.attLate50Until).toBe('13:15');
    expect(r.attAbsentAfter).toBe('15:00');
    expect(r.attOpenFrom).toBe('11:00');
    expect(r.attNotifyAt).toBe('13:05');
    expect(r.attLeaveFrom).toBe('20:00');
    expect(checkInStatus(m('12:59'), r).status).toBe('ON_TIME');
    expect(checkInStatus(m('13:00'), r).status).toBe('ON_TIME');
    expect(checkInStatus(m('13:10'), r).status).toBe('LATE_50');
    expect(checkInStatus(m('13:16'), r).status).toBe('LATE_0');
    // 10:30 da kelgan umumiy xodim kech, 13:00 lik xodim emas
    expect(checkInStatus(m('10:30'), R).status).toBe('LATE_0');
    expect(checkInStatus(m('10:30'), r).status).toBe('ON_TIME');
  });

  it('erta ketish shaxsiy tugash vaqtidan hisoblanadi', () => {
    const r = rulesForEmployee(R, { workStart: '10:00', workEnd: '18:00' });
    const cur = { status: 'ON_TIME', share: 100 };
    expect(checkOutStatus(cur, m('17:59'), false, r).status).toBe('EARLY_LEAVE');
    expect(checkOutStatus(cur, m('18:00'), false, r).status).toBe('ON_TIME');
    // umumiy qoidada 18:00 — erta ketish (20:00 dan)
    expect(checkOutStatus(cur, m('18:00'), false, R).status).toBe('EARLY_LEAVE');
  });

  it('faqat tugash vaqti berilsa — kelish umumiy, ketish shaxsiy', () => {
    const r = rulesForEmployee(R, { workStart: null, workEnd: '21:00' });
    expect(r.attOnTimeUntil).toBe(R.attOnTimeUntil);
    expect(r.attLeaveFrom).toBe('21:00');
  });

  it('"Kelmadi": 16:00 lik xodim 17:59 da hali kutilmoqda, dam olish kunida — DAY_OFF', () => {
    const r = rulesForEmployee(R, { workStart: '16:00', workEnd: '21:00' });
    const emp = { weeklyDayOff: 2, hireYmd: '2026-12-01' };
    expect(unmarkedDayState('2026-12-16', 3, emp, { ymd: '2026-12-16', minutes: m('17:59') }, r)).toBe('PENDING');
    expect(unmarkedDayState('2026-12-16', 3, emp, { ymd: '2026-12-16', minutes: m('18:00') }, r)).toBe('ABSENT');
    expect(unmarkedDayState('2026-12-15', 2, emp, { ymd: '2026-12-16', minutes: m('18:00') }, r)).toBe('DAY_OFF');
  });

  it('kech boshlanish 23:59 dan oshmaydi', () => {
    const r = rulesForEmployee(R, { workStart: '23:00', workEnd: null });
    expect(r.attAbsentAfter).toBe('23:59');
  });

  it('maydon tekshiruvi', () => {
    expect(cleanWorkTime('9:00')).toEqual({ value: '09:00' });
    expect(cleanWorkTime('13.00')).toEqual({ value: '13:00' });
    expect(cleanWorkTime('')).toEqual({ value: null });
    expect('error' in cleanWorkTime('25:00')).toBe(true);
    expect('error' in cleanWorkTime('abc')).toBe(true);
    expect(workHoursProblem('13:00', '20:00')).toBeNull();
    expect(workHoursProblem('20:00', '13:00')).not.toBeNull();
    expect(workHoursProblem('13:00', null)).toBeNull();
  });
});
