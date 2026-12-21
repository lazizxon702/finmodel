import { describe, expect, it } from 'vitest';
import {
  WORK_RULE_DEFAULTS,
  dailyFixAmount,
  fixDayPenalty,
  rulesForEmployee,
  fixDayEarned,
  summarizeFix,
  workingDaysInMonth,
  type FixDayInput,
  type WorkRules,
} from '../src/services/calculation.service';

// Erkin ish vaqti (21.12.2026): oyna 09:00–21:00, norma 7 soat — shaxsiy grafik ishlatilmaydi
const R = { ...WORK_RULE_DEFAULTS } as WorkRules;
const m = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
const DAILY = dailyFixAmount(3_000_000, '2026-12', 7); // yakshanba dam — 27 ish kuni
const base = (over: Partial<FixDayInput> = {}): FixDayInput => ({
  ymd: '2026-12-16',
  weekday: 3,
  weeklyDayOff: 7,
  hireYmd: '2026-12-01',
  now: { ymd: '2026-12-20', minutes: m('12:00') },
  rules: R,
  day: null,
  leaves: [],
  dailyFix: DAILY,
  ...over,
});
const day = (inHm: string | null, outHm: string | null, status = 'ON_TIME', corrected = false) => ({
  status,
  checkInMin: inHm ? m(inHm) : null,
  checkOutMin: outHm ? m(outHm) : null,
  corrected,
});

describe('Fiksa: ish kunlari va kunlik fiksa', () => {
  it('dekabr, yakshanba dam — 27 ish kuni, 3 mln → 111 111', () => {
    expect(workingDaysInMonth('2026-12', 7)).toBe(27);
    expect(DAILY).toBe(111_111);
    expect(dailyFixAmount(6_000_000, '2026-12', 6)).toBe(Math.round(6_000_000 / 27));
  });
  it("dam olish kuni yo'q — oyning hamma kunlari", () => {
    expect(workingDaysInMonth('2026-12', null)).toBe(31);
  });
});

describe('Fiksa: kunlik jarima (15.12.2026 dan)', () => {
  it("o'z vaqtida va to'liq ishladi — 0", () => {
    expect(fixDayPenalty(base({ day: day('12:55', '20:05') })).penalty).toBe(0);
  });
  it('15 daqiqagacha kechikish — jarima yo\'q', () => {
    expect(fixDayPenalty(base({ day: day('13:15', '20:00', 'LATE_50') })).penalty).toBe(0);
  });
  it("erkin ish vaqti: kech kelish jarimasi yo'q — kun bo'yi soat sanaladi", () => {
    const r = fixDayPenalty(base({ day: day('13:16', '20:16', 'PRESENT') }));
    expect(r.kind).toBe('OK');
    expect(r.penalty).toBe(0);
    expect(r).toMatchObject({ workedMinutes: 420, normMinutes: 420, missingMinutes: 0 });
  });
  it('kelmadi — kunlik fiksa to\'liq', () => {
    const r = fixDayPenalty(base());
    expect(r.kind).toBe('ABSENT');
    expect(r.penalty).toBe(DAILY);
  });
  it('bugun, hali 2 soat o\'tmagan — kutilmoqda (jarima yo\'q)', () => {
    expect(fixDayPenalty(base({ ymd: '2026-12-20', now: { ymd: '2026-12-20', minutes: m('14:00') } })).kind).toBe('PENDING');
  });
  it('dam olish kuni, ruxsat, kasal — 0', () => {
    expect(fixDayPenalty(base({ weekday: 7 })).kind).toBe('OFF');
    expect(fixDayPenalty(base({ leaves: ['SICK'] })).penalty).toBe(0);
    expect(fixDayPenalty(base({ leaves: ['PERMIT'] })).penalty).toBe(0);
    expect(fixDayPenalty(base({ day: day(null, null, 'EXCUSED', true) })).penalty).toBe(0);
  });
  it('15.12 gacha va ishga kirishdan oldin — hisoblanmaydi', () => {
    expect(fixDayPenalty(base({ ymd: '2026-12-14' })).kind).toBe('BEFORE');
    expect(fixDayPenalty(base({ hireYmd: '2026-12-18' })).kind).toBe('BEFORE');
  });
  it('kam ishlagan kun — kunlik jarima yo\'q, yetishmagan daqiqa oy jamiga o\'tadi', () => {
    // 13:00–19:00 = 360 daq; norma 420 → 60 daq kam
    const r = fixDayPenalty(base({ day: day('13:00', '19:00', 'PRESENT') }));
    expect(r.kind).toBe('OK');
    expect(r.missingMinutes).toBe(60);
    expect(r.penalty).toBe(0);
  });
  it('09:00 dan oldin kelgan vaqt sanalmaydi; "Ketdim" bosilmasa 21:00 gacha', () => {
    expect(fixDayPenalty(base({ day: day('08:00', '12:00', 'PRESENT') })).workedMinutes).toBe(180);
    const r = fixDayPenalty(base({ day: day('16:00', null, 'PRESENT') }));
    expect(r).toMatchObject({ kind: 'NO_CHECKOUT', workedMinutes: 300 });
  });
  it('erta ketish arizasi tasdiqlangan — 0', () => {
    expect(fixDayPenalty(base({ day: day('12:50', '17:00', 'EARLY_LEAVE'), leaves: ['EARLY_LEAVE'] })).penalty).toBe(0);
  });
  it('kech kelish arizasi tasdiqlangan — 25% olinmaydi', () => {
    expect(fixDayPenalty(base({ day: day('14:30', '20:00', 'LATE_0'), leaves: ['LATE'] })).penalty).toBe(0);
  });
  it("bir kun kam, ertasi ko'p — oy oxirida tenglashadi, jarima 0", () => {
    const d1 = fixDayPenalty(base({ day: day('10:00', '16:00', 'PRESENT') })); // 6 soat
    const d2 = fixDayPenalty(base({ ymd: '2026-12-17', day: day('10:00', '18:00', 'PRESENT') })); // 8 soat
    const s = summarizeFix(3_000_000, [d1, d2].map((d) => ({ ...d, earned: true })), { dailyFix: DAILY, workingDays: 27, normMinutesPerDay: 420 });
    expect(s).toMatchObject({ workedMinutes: 840, normMinutes: 840, balanceMinutes: 0, penalty: 0 });
  });
  it("admin tuzatib o'z vaqtida qilgan kun — jarima yo'q", () => {
    expect(fixDayPenalty(base({ day: day('14:00', '20:00', 'ON_TIME', true) })).penalty).toBe(0);
  });
  it('admin "Sababsiz" deb belgilagan kun — to\'liq', () => {
    expect(fixDayPenalty(base({ day: day(null, null, 'UNEXCUSED', true) })).penalty).toBe(DAILY);
  });
  it('oy jami: to\'lanadigan fiksa = fiksa − yetishmagan soat jarimasi', () => {
    // kelmadi (7 soat kam) + 6 soat ishladi (1 soat kam) + 7 soat ishladi → 8 soat kam
    const days = [fixDayPenalty(base()), fixDayPenalty(base({ day: day('13:00', '19:00', 'PRESENT') })), fixDayPenalty(base({ day: day('12:59', '19:59') }))];
    const s = summarizeFix(3_000_000, days.map((d) => ({ ...d, earned: true })), { dailyFix: DAILY, workingDays: 27, normMinutesPerDay: 420 });
    expect(s.penalty).toBe(Math.round((480 / 420) * DAILY));
    // 3 kun ishlangan → hisoblangan fiksa 3 × 111 111, to'liq oy emas
    expect(s.accrued).toBe(DAILY * 3);
    expect(s.payable).toBe(DAILY * 3 - s.penalty);
    expect(s.absentDays).toBe(1);
    expect(s.lateDays).toBe(0);
  });
  it("fiksa ishlangan kunlarga bo'linadi; oy oxirida — to'liq", () => {
    const ok = fixDayPenalty(base({ day: day('12:59', '20:00') }));
    const s14 = summarizeFix(3_000_000, Array.from({ length: 14 }, () => ({ ...ok, earned: true })), { dailyFix: DAILY, workingDays: 27 });
    expect(s14.accrued).toBe(DAILY * 14);
    const s27 = summarizeFix(3_000_000, Array.from({ length: 27 }, () => ({ ...ok, earned: true })), { dailyFix: DAILY, workingDays: 27 });
    expect(s27.accrued).toBe(3_000_000);
  });
  it('ishlangan kun: dam olish, bugun kelmagan, ishga kirishdan oldin — yo\'q', () => {
    expect(fixDayEarned({ ymd: '2026-12-05', kind: 'BEFORE', hireYmd: '2026-12-01', nowYmd: '2026-12-16', offDay: false })).toBe(true);
    expect(fixDayEarned({ ymd: '2026-12-06', kind: 'BEFORE', hireYmd: '2026-12-01', nowYmd: '2026-12-16', offDay: true })).toBe(false);
    expect(fixDayEarned({ ymd: '2026-12-16', kind: 'PENDING', hireYmd: '2026-12-01', nowYmd: '2026-12-16', offDay: false })).toBe(false);
    expect(fixDayEarned({ ymd: '2026-11-30', kind: 'BEFORE', hireYmd: '2026-12-01', nowYmd: '2026-12-16', offDay: false })).toBe(false);
    expect(fixDayEarned({ ymd: '2026-12-15', kind: 'ABSENT', hireYmd: '2026-12-01', nowYmd: '2026-12-16', offDay: false })).toBe(true);
  });
});
