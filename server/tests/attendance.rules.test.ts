import { describe, expect, it } from 'vitest';
import {
  WORK_RULE_DEFAULTS,
  attendancePlace,
  checkInStatus,
  checkOutStatus,
  cleanWorkRule,
  distanceMeters,
  shareOfStatus,
  tashkentClock,
  unmarkedDayState,
  type WorkRules,
} from '../src/services/calculation.service';
import { canAssignTask, managerUserId, subtreeOf, visibleEmployeeIds, visibleUserIds, wouldCycle, type OrgEmployee } from '../src/services/staff.service';

const R = { ...WORK_RULE_DEFAULTS } as WorkRules;
const m = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));

describe('Davomat qoidalari (TZ 4-bo\'lim)', () => {
  it('kelish: 10:00 → O\'z vaqtida; 10:01 → Kech (50%); 10:15 → Kech (50%); 10:16 → Kech (0%)', () => {
    expect(checkInStatus(m('08:00'), R)).toEqual({ status: 'ON_TIME', share: 100 });
    expect(checkInStatus(m('10:00'), R)).toEqual({ status: 'ON_TIME', share: 100 });
    expect(checkInStatus(m('10:01'), R)).toEqual({ status: 'LATE_50', share: 50 });
    expect(checkInStatus(m('10:15'), R)).toEqual({ status: 'LATE_50', share: 50 });
    expect(checkInStatus(m('10:16'), R)).toEqual({ status: 'LATE_0', share: 0 });
  });

  it('ketish 20:00 dan oldin: arizasiz — Erta ketdi (0%); tasdiqlangan ariza bilan — o\'zgarmaydi', () => {
    const cur = { status: 'ON_TIME', share: 100 };
    expect(checkOutStatus(cur, m('19:59'), false, R)).toEqual({ status: 'EARLY_LEAVE', share: 0 });
    expect(checkOutStatus(cur, m('19:59'), true, R)).toEqual(cur);
    expect(checkOutStatus(cur, m('20:00'), false, R)).toEqual(cur);
    expect(checkOutStatus({ status: 'LATE_50', share: 50 }, m('21:10'), false, R)).toEqual({ status: 'LATE_50', share: 50 });
  });

  it('sozlama o\'zgarsa qoida ham o\'zgaradi (kodga yozilmagan)', () => {
    const r = { ...R, attOnTimeUntil: '09:00', attLate50Until: '09:30' };
    expect(checkInStatus(m('09:10'), r).status).toBe('LATE_50');
    expect(checkInStatus(m('09:31'), r).status).toBe('LATE_0');
  });

  it('kunlik ulush: ruxsatli va dam olish kuni hisobga olinmaydi, sababsiz — 0%', () => {
    expect(shareOfStatus('EXCUSED')).toBeNull();
    expect(shareOfStatus('DAY_OFF')).toBeNull();
    expect(shareOfStatus('UNEXCUSED')).toBe(0);
    expect(shareOfStatus('ON_TIME')).toBe(100);
  });

  it('belgisi yo\'q kun: 12:00 gacha kutiladi, keyin — Kelmadi; dam olish kuni; kelajak va qabuldan oldingi kun', () => {
    const emp = { weeklyDayOff: 7, hireYmd: '2026-12-01' };
    expect(unmarkedDayState('2026-12-02', 3, emp, { ymd: '2026-12-02', minutes: m('11:59') }, R)).toBe('PENDING');
    expect(unmarkedDayState('2026-12-02', 3, emp, { ymd: '2026-12-02', minutes: m('12:00') }, R)).toBe('ABSENT');
    expect(unmarkedDayState('2026-12-01', 2, emp, { ymd: '2026-12-02', minutes: m('09:00') }, R)).toBe('ABSENT');
    expect(unmarkedDayState('2026-12-06', 7, emp, { ymd: '2026-12-08', minutes: 0 }, R)).toBe('DAY_OFF');
    expect(unmarkedDayState('2026-12-09', 3, emp, { ymd: '2026-12-08', minutes: 0 }, R)).toBe('NONE');
    expect(unmarkedDayState('2026-11-30', 1, emp, { ymd: '2026-12-08', minutes: 0 }, R)).toBe('NONE');
  });

  it('joy: ofis IP — "IP"; begona IP + radiusdagi geo — "GEO"; begona IP, geosiz yoki uzoqda — rad', () => {
    const r = { ...R, officeIps: '84.54.1.10, 84.54.1.11', officeLat: '41.311081', officeLng: '69.240562', officeRadiusM: '100' };
    expect(attendancePlace('84.54.1.11', null, r)).toBe('IP');
    expect(attendancePlace('::ffff:84.54.1.10', null, r)).toBe('IP');
    expect(attendancePlace('1.2.3.4', null, r)).toBeNull();
    expect(attendancePlace('1.2.3.4', { lat: 41.3115, lng: 69.2406 }, r)).toBe('GEO'); // ~47 m
    expect(attendancePlace('1.2.3.4', { lat: 41.3131, lng: 69.2406 }, r)).toBeNull(); // ~225 m
    // Koordinata sozlanmagan bo'lsa geo qabul qilinmaydi
    expect(attendancePlace('1.2.3.4', { lat: 41.3115, lng: 69.2406 }, { ...r, officeLat: '', officeLng: '' })).toBeNull();
    expect(attendancePlace('', null, { ...r, officeIps: '' })).toBeNull();
  });

  it('masofa (haversine) taxminan to\'g\'ri', () => {
    expect(distanceMeters(41.311081, 69.240562, 41.311981, 69.240562)).toBeGreaterThan(95);
    expect(distanceMeters(41.311081, 69.240562, 41.311981, 69.240562)).toBeLessThan(105);
  });

  it('Toshkent soati: UTC 19:30 = ertasi kun 00:30, hafta kuni 1 = dushanba', () => {
    expect(tashkentClock(new Date('2026-11-30T19:30:00Z'))).toEqual({ ymd: '2026-12-01', minutes: 30, weekday: 2 });
    expect(tashkentClock(new Date('2026-12-06T05:00:00Z')).weekday).toBe(7);
  });

  it('sozlama qiymati tekshiriladi', () => {
    expect(cleanWorkRule('attOnTimeUntil', '10:00')).toEqual({ value: '10:00' });
    expect('error' in cleanWorkRule('attOnTimeUntil', '25:00')).toBe(true);
    expect('error' in cleanWorkRule('officeRadiusM', '-5')).toBe(true);
    expect(cleanWorkRule('officeIps', '1.1.1.1;  2.2.2.2')).toEqual({ value: '1.1.1.1, 2.2.2.2' });
    expect('error' in cleanWorkRule('officeIps', '1.1.1.1, <script>')).toBe(true);
    expect(cleanWorkRule('officeLat', '41,31')).toEqual({ value: '41.31' });
  });
});

describe('Tuzilma: kim kimni ko\'radi va kimga vazifa beradi (TZ 1 va 3.1)', () => {
  const e = (id: string, managerId: string | null, userId: string | null = `u_${id}`): OrgEmployee => ({
    id, fullName: id, position: id, managerId, userId, status: 'ISHLAYDI', isActive: true, weeklyDayOff: null, hireDate: new Date(),
  });
  // ceo → fin, ops; ops → regboss, ombor; regboss → reg1, reg2
  const org = [e('ceo', null), e('fin', 'ceo'), e('ops', 'ceo'), e('regboss', 'ops'), e('ombor', 'ops'), e('reg1', 'regboss'), e('reg2', 'regboss')];
  const user = (id: string, role: string) => ({ id: `u_${id}`, role });

  it('bo\'ysunuvchilar daraxti: bevosita va ularning bo\'ysunuvchilari', () => {
    expect(subtreeOf(org, 'ops').map((x) => x.id).sort()).toEqual(['ombor', 'reg1', 'reg2', 'regboss']);
    expect(subtreeOf(org, 'reg1')).toEqual([]);
  });

  it('registrator faqat o\'zini, registratorlar boshlig\'i — o\'zi va registratorlarni, admin/ops — hammani ko\'radi', () => {
    expect(visibleEmployeeIds(org, user('reg1', 'REGISTRATURA'))).toEqual(['reg1']);
    expect(visibleEmployeeIds(org, user('regboss', 'MANAGER'))?.sort()).toEqual(['reg1', 'reg2', 'regboss']);
    expect(visibleEmployeeIds(org, user('ceo', 'ADMIN'))).toBeNull();
    expect(visibleEmployeeIds(org, user('ops', 'COO'))).toBeNull();
    expect(visibleUserIds(org, user('reg1', 'REGISTRATURA'))).toEqual(['u_reg1']);
    // Xodimga biriktirilmagan login hech kimni ko'rmaydi (o'z loginidan tashqari)
    expect(visibleEmployeeIds(org, { id: 'u_x', role: 'OPERATOR' })).toEqual([]);
    expect(visibleUserIds(org, { id: 'u_x', role: 'OPERATOR' })).toEqual(['u_x']);
  });

  it('vazifa: yuqoridan pastga; admin — hammaga; ops — admindan boshqa hammaga; registrator ops ga bera olmaydi', () => {
    expect(canAssignTask(org, user('ceo', 'ADMIN'), user('reg1', 'REGISTRATURA'))).toBe(true);
    expect(canAssignTask(org, user('ops', 'COO'), user('fin', 'CFO'))).toBe(true);
    expect(canAssignTask(org, user('ops', 'COO'), user('ceo', 'ADMIN'))).toBe(false);
    expect(canAssignTask(org, user('regboss', 'MANAGER'), user('reg2', 'REGISTRATURA'))).toBe(true);
    expect(canAssignTask(org, user('regboss', 'MANAGER'), user('ombor', 'STOREKEEPER'))).toBe(false);
    expect(canAssignTask(org, user('reg1', 'REGISTRATURA'), user('ops', 'COO'))).toBe(false);
    expect(canAssignTask(org, user('reg1', 'REGISTRATURA'), user('reg2', 'REGISTRATURA'))).toBe(false);
    expect(canAssignTask(org, user('reg1', 'REGISTRATURA'), user('reg1', 'REGISTRATURA'))).toBe(true);
  });

  it('rad etilgan so\'rov yuboruvchining rahbariga o\'tadi', () => {
    expect(managerUserId(org, 'u_reg1')).toBe('u_regboss');
    expect(managerUserId(org, 'u_ceo')).toBeNull();
  });

  it('rahbar tanlashda sikl bo\'lmaydi', () => {
    expect(wouldCycle(org, 'ops', 'reg1')).toBe(true);
    expect(wouldCycle(org, 'ops', 'ops')).toBe(true);
    expect(wouldCycle(org, 'reg1', 'fin')).toBe(false);
  });
});
