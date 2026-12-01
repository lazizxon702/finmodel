import { describe, it, expect } from 'vitest';
import {
  TEMPLATE_SEED,
  allowedTaskActions,
  canSeeTask,
  cleanDueTime,
  cleanWhys,
  dueMoveProblem,
  isOverdue,
  lateHours,
  nextDueDate,
  normalizePriority,
  parseDueInput,
  ruleNumber,
  submitProofProblem,
  summarizeTasks,
  taskKindFor,
  taskTransition,
  tashkentDue,
  tashkentYmd,
  templateDueOn,
  templateRepeatProblem,
} from '../src/services/kaizen.service';

// Vazifalar (Kaizen uslubi, egasi 29.11.2026; TZ 1-bosqich 3-bo'lim, 01.12.2026)
const boss = { id: 'boss', role: 'MANAGER' };
const worker = { id: 'w1', role: 'OPERATOR' };
const other = { id: 'w2', role: 'OPERATOR' };
const admin = { id: 'a', role: 'ADMIN' };
const ops = { id: 'ops', role: 'COO' };
const task = (status: string, extra: Partial<{ assigneeId: string | null; createdById: string | null; checkerId: string | null; kind: string }> = {}) => ({
  status,
  assigneeId: 'w1',
  createdById: 'boss',
  ...extra,
});

describe('vazifa holatlari', () => {
  it('ijrochi: qabul qiladi, boshlaydi va topshiradi; boshqa odam — yo\'q', () => {
    expect(taskTransition(task('YANGI'), worker, 'accept')).toEqual({ status: 'QABUL' });
    expect(taskTransition(task('QABUL'), worker, 'start')).toEqual({ status: 'JARAYONDA' });
    expect(taskTransition(task('YANGI'), worker, 'start')).toEqual({ status: 'JARAYONDA' });
    expect(taskTransition(task('JARAYONDA'), worker, 'submit')).toEqual({ status: 'TEKSHIRUVDA' });
    expect(taskTransition(task('YANGI'), other, 'start')).toHaveProperty('error');
    expect(taskTransition(task('YANGI'), boss, 'accept')).toHaveProperty('error');
    expect(taskTransition(task('QABUL'), worker, 'accept')).toHaveProperty('error');
    expect(taskTransition(task('BAJARILDI'), worker, 'submit')).toHaveProperty('error');
  });
  it('vazifa bergan: qabul qiladi yoki qaytaradi (QAYTARILDI); ijrochi o\'zini yopa olmaydi', () => {
    expect(taskTransition(task('TEKSHIRUVDA'), boss, 'approve')).toEqual({ status: 'BAJARILDI' });
    expect(taskTransition(task('TEKSHIRUVDA'), boss, 'return')).toEqual({ status: 'QAYTARILDI' });
    expect(taskTransition(task('TEKSHIRUVDA'), worker, 'approve')).toHaveProperty('error');
    expect(taskTransition(task('TEKSHIRUVDA'), worker, 'return')).toHaveProperty('error');
    expect(taskTransition(task('JARAYONDA'), boss, 'approve')).toHaveProperty('error');
    expect(taskTransition(task('TEKSHIRUVDA'), other, 'approve')).toHaveProperty('error');
  });
  it('qaytarilgan vazifani ijrochi davom ettiradi: QAYTARILDI → JARAYONDA yoki TEKSHIRUVDA', () => {
    expect(taskTransition(task('QAYTARILDI'), worker, 'start')).toEqual({ status: 'JARAYONDA' });
    expect(taskTransition(task('QAYTARILDI'), worker, 'submit')).toEqual({ status: 'TEKSHIRUVDA' });
  });
  it("admin ijrochi bo'lsa ham boshqa odam bergan vazifani o'zi yopa olmaydi; o'ziga qo'ygan vazifani yopadi", () => {
    expect(taskTransition(task('TEKSHIRUVDA', { assigneeId: 'a', createdById: 'w1' }), admin, 'approve')).toHaveProperty('error');
    expect(taskTransition(task('TEKSHIRUVDA', { assigneeId: 'w1', createdById: 'w1' }), worker, 'approve')).toEqual({ status: 'BAJARILDI' });
  });
  it('eskalatsiyadan keyin tekshiruvchi (checkerId) ham yopadi', () => {
    expect(taskTransition(task('TEKSHIRUVDA', { checkerId: 'ops' }), ops, 'approve')).toEqual({ status: 'BAJARILDI' });
    expect(taskTransition(task('TEKSHIRUVDA', { checkerId: 'w2' }), other, 'return')).toEqual({ status: 'QAYTARILDI' });
    // ops tekshiruvchi qilib belgilanmagan bo'lsa — yopa olmaydi
    expect(taskTransition(task('TEKSHIRUVDA'), ops, 'approve')).toHaveProperty('error');
  });
  it('admin tekshiruvdagi vazifani yopadi; bekor qilish — FAQAT beruvchi; qayta ochish', () => {
    expect(taskTransition(task('TEKSHIRUVDA'), admin, 'approve')).toEqual({ status: 'BAJARILDI' });
    expect(taskTransition(task('JARAYONDA'), boss, 'cancel')).toEqual({ status: 'BEKOR' });
    expect(taskTransition(task('JARAYONDA'), admin, 'cancel')).toHaveProperty('error');
    expect(taskTransition(task('JARAYONDA'), worker, 'cancel')).toHaveProperty('error');
    expect(taskTransition(task('BEKOR'), boss, 'reopen')).toEqual({ status: 'YANGI' });
    expect(taskTransition(task('BAJARILDI'), boss, 'cancel')).toHaveProperty('error');
    expect(taskTransition(task('RAD'), boss, 'cancel')).toHaveProperty('error');
  });
  it("so'rov: faqat So'rov rad etiladi, faqat u yuborilgan odam tomonidan", () => {
    expect(taskTransition(task('YANGI', { kind: 'REQUEST' }), worker, 'reject')).toEqual({ status: 'RAD' });
    expect(taskTransition(task('YANGI', { kind: 'REQUEST' }), worker, 'accept')).toEqual({ status: 'QABUL' });
    expect(taskTransition(task('YANGI', { kind: 'TASK' }), worker, 'reject')).toHaveProperty('error');
    expect(taskTransition(task('YANGI', { kind: 'REQUEST' }), boss, 'reject')).toHaveProperty('error');
    expect(taskTransition(task('QABUL', { kind: 'REQUEST' }), worker, 'reject')).toHaveProperty('error');
  });
  it('egasiz eski (HR) yoki avtomatik vazifani faqat admin va ops yuritadi — rol ro\'yxati endi huquq bermaydi', () => {
    const legacy = task('YANGI', { assigneeId: null, createdById: null });
    expect(taskTransition(legacy, ops, 'start')).toEqual({ status: 'JARAYONDA' });
    expect(taskTransition(legacy, admin, 'start')).toEqual({ status: 'JARAYONDA' });
    expect(taskTransition(legacy, boss, 'start')).toHaveProperty('error');
    expect(taskTransition(legacy, worker, 'start')).toHaveProperty('error');
    // avtomatik vazifa (beruvchi yo'q, ijrochi — ops): ops o'zi yopa olmaydi, admin yopadi
    const auto = task('TEKSHIRUVDA', { assigneeId: 'ops', createdById: null });
    expect(taskTransition(auto, ops, 'approve')).toHaveProperty('error');
    expect(taskTransition(auto, admin, 'approve')).toEqual({ status: 'BAJARILDI' });
  });
  it('ruxsat etilgan amallar ro\'yxati (tugmalar va Kanban uchun)', () => {
    expect(allowedTaskActions(task('YANGI'), worker)).toEqual(['accept', 'start', 'submit']);
    expect(allowedTaskActions(task('YANGI', { kind: 'REQUEST' }), worker)).toEqual(['accept', 'reject', 'start', 'submit']);
    expect(allowedTaskActions(task('TEKSHIRUVDA'), boss)).toEqual(['approve', 'return', 'cancel']);
    expect(allowedTaskActions(task('TEKSHIRUVDA'), worker)).toEqual([]);
    expect(allowedTaskActions(task('BAJARILDI'), other)).toEqual([]);
  });
});

describe('maydonlar: muhimlik, tur, dalil, ko\'rinish', () => {
  it('muhimlik: uchta qiymat; eski PAST — Oddiy (ORTA); yaroqsiz — null', () => {
    expect(normalizePriority('SHOSHILINCH')).toBe('SHOSHILINCH');
    expect(normalizePriority('yuqori')).toBe('YUQORI');
    expect(normalizePriority('ORTA')).toBe('ORTA');
    expect(normalizePriority('PAST')).toBe('ORTA');
    expect(normalizePriority('')).toBeNull();
    expect(normalizePriority('x')).toBeNull();
  });
  it("tur: bera olsa — vazifa, aks holda — so'rov", () => {
    expect(taskKindFor(true)).toBe('TASK');
    expect(taskKindFor(false)).toBe('REQUEST');
  });
  it('topshirishda izoh yoki fayl majburiy', () => {
    expect(submitProofProblem('', false)).toBeTruthy();
    expect(submitProofProblem('  ', false)).toBeTruthy();
    expect(submitProofProblem('tayyor', false)).toBeNull();
    expect(submitProofProblem(null, true)).toBeNull();
  });
  it("ko'rinish: ijrochi, beruvchi, kuzatuvchi, tekshiruvchi yoki bo'ysunuvchining vazifasi", () => {
    const t = { assigneeId: 'w1', createdById: 'boss', checkerId: 'ops', watcherIds: ['w2'] };
    expect(canSeeTask(t, 'zzz', null)).toBe(true); // admin / ops
    expect(canSeeTask(t, 'w1', ['w1'])).toBe(true);
    expect(canSeeTask(t, 'boss', ['boss'])).toBe(true);
    expect(canSeeTask(t, 'w2', ['w2'])).toBe(true);
    expect(canSeeTask(t, 'ops', ['ops'])).toBe(true);
    expect(canSeeTask(t, 'lead', ['lead', 'w1'])).toBe(true); // ijrochi — bo'ysunuvchi
    expect(canSeeTask(t, 'x', ['x'])).toBe(false);
  });
});

describe('muddat va kechikish', () => {
  it('muddat kiritmasi: sana+vaqt — Toshkent vaqti; faqat sana — 18:00', () => {
    expect(parseDueInput('2026-12-05T09:30')!.toISOString()).toBe('2026-12-05T04:30:00.000Z');
    expect(parseDueInput('2026-12-05')!.toISOString()).toBe('2026-12-05T13:00:00.000Z');
    expect(parseDueInput('2026-12-05T04:30:00.000Z')!.toISOString()).toBe('2026-12-05T04:30:00.000Z');
    expect(parseDueInput('')).toBeNull();
    expect(parseDueInput('ertaga')).toBeNull();
    expect(parseDueInput('2026-13-45T10:00')).toBeNull();
  });
  it('Toshkent kuni va vaqti', () => {
    expect(tashkentYmd(new Date('2026-12-01T19:30:00Z'))).toBe('2026-12-02');
    expect(tashkentYmd(new Date('2026-12-01T18:59:00Z'))).toBe('2026-12-01');
    expect(tashkentDue('2026-12-02', '18:00').toISOString()).toBe('2026-12-02T13:00:00.000Z');
    expect(cleanDueTime('9:05')).toBe('09:05');
    expect(cleanDueTime('24:00')).toBeNull();
    expect(cleanDueTime('abc')).toBeNull();
  });
  it("muddati o'tgan — tekshiruvda ham, yopilgan ham bo'lmagan vazifa", () => {
    const now = new Date('2026-11-29T12:00:00Z');
    expect(isOverdue({ status: 'JARAYONDA', dueDate: '2026-11-28' }, now)).toBe(true);
    expect(isOverdue({ status: 'QAYTARILDI', dueDate: '2026-11-28' }, now)).toBe(true);
    expect(isOverdue({ status: 'TEKSHIRUVDA', dueDate: '2026-11-28' }, now)).toBe(false);
    expect(isOverdue({ status: 'BAJARILDI', dueDate: '2026-11-28' }, now)).toBe(false);
    expect(isOverdue({ status: 'RAD', dueDate: '2026-11-28' }, now)).toBe(false);
    expect(isOverdue({ status: 'YANGI', dueDate: null }, now)).toBe(false);
  });
  it('necha soat kechikdi (0.1 gacha)', () => {
    const due = new Date('2026-12-01T13:00:00Z');
    expect(lateHours(due, new Date('2026-12-01T12:00:00Z'))).toBe(0);
    expect(lateHours(due, new Date('2026-12-01T14:30:00Z'))).toBe(1.5);
    expect(lateHours(due, new Date('2026-12-02T13:07:00Z'))).toBe(24.1);
    expect(lateHours(null, new Date())).toBeNull();
  });
  it('muddat faqat kelmasidan oldin, sabab bilan suriladi', () => {
    const now = new Date('2026-12-01T10:00:00Z');
    const t = { status: 'JARAYONDA', dueDate: new Date('2026-12-01T13:00:00Z') };
    const next = new Date('2026-12-02T13:00:00Z');
    expect(dueMoveProblem(t, next, 'mijoz kutmoqda', now)).toBeNull();
    expect(dueMoveProblem(t, next, '', now)).toBeTruthy(); // sababsiz
    expect(dueMoveProblem(t, null, 'sabab', now)).toBeTruthy();
    expect(dueMoveProblem(t, new Date('2026-12-01T09:00:00Z'), 'sabab', now)).toBeTruthy(); // o'tmishga
    expect(dueMoveProblem({ ...t, dueDate: new Date('2026-12-01T09:00:00Z') }, next, 'sabab', now)).toBeTruthy(); // muddat kelgan
    expect(dueMoveProblem({ ...t, status: 'BAJARILDI' }, next, 'sabab', now)).toBeTruthy();
  });
});

describe('takrorlanish, shablonlar, nega', () => {
  it('keyingi muddat (eski uslub)', () => {
    const d = new Date('2026-11-29T13:00:00Z');
    expect(nextDueDate(d, 'DAILY')!.toISOString()).toBe('2026-11-30T13:00:00.000Z');
    expect(nextDueDate(d, 'WEEKLY')!.toISOString()).toBe('2026-12-06T13:00:00.000Z');
    expect(nextDueDate(d, 'MONTHLY')!.toISOString()).toBe('2026-12-29T13:00:00.000Z');
    expect(nextDueDate(d, 'NONE')).toBeNull();
  });
  it('shablon bugun vazifa yaratadimi', () => {
    expect(templateDueOn({ repeat: 'DAILY', repeatValue: null }, '2026-12-01')).toBe(true);
    // 2026-12-01 — seshanba (2)
    expect(templateDueOn({ repeat: 'WEEKDAY', repeatValue: 2 }, '2026-12-01')).toBe(true);
    expect(templateDueOn({ repeat: 'WEEKDAY', repeatValue: 1 }, '2026-12-01')).toBe(false);
    expect(templateDueOn({ repeat: 'WEEKDAY', repeatValue: 7 }, '2026-12-06')).toBe(true); // yakshanba
    expect(templateDueOn({ repeat: 'MONTHDAY', repeatValue: 15 }, '2026-12-15')).toBe(true);
    expect(templateDueOn({ repeat: 'MONTHDAY', repeatValue: 15 }, '2026-12-16')).toBe(false);
    expect(templateDueOn({ repeat: 'MONTHDAY', repeatValue: 31 }, '2027-02-28')).toBe(true); // qisqa oy — oxirgi kun
    expect(templateDueOn({ repeat: 'MONTH_LAST', repeatValue: null }, '2026-12-31')).toBe(true);
    expect(templateDueOn({ repeat: 'MONTH_LAST', repeatValue: null }, '2026-12-30')).toBe(false);
    expect(templateDueOn({ repeat: 'MONTH_LAST', repeatValue: null }, '2028-02-29')).toBe(true);
    expect(templateDueOn({ repeat: 'XXX', repeatValue: null }, '2026-12-01')).toBe(false);
  });
  it('shablon takrorlanish qiymati tekshiruvi', () => {
    expect(templateRepeatProblem('DAILY', null)).toBeNull();
    expect(templateRepeatProblem('WEEKDAY', 3)).toBeNull();
    expect(templateRepeatProblem('WEEKDAY', null)).toBeTruthy();
    expect(templateRepeatProblem('WEEKDAY', 8)).toBeTruthy();
    expect(templateRepeatProblem('MONTHDAY', 31)).toBeNull();
    expect(templateRepeatProblem('MONTHDAY', 0)).toBeTruthy();
    expect(templateRepeatProblem('HAR_DOIM', null)).toBeTruthy();
  });
  it("boshlang'ich to'plam: 7 ta shablon, har birida lavozim va natija mezoni", () => {
    expect(TEMPLATE_SEED).toHaveLength(7);
    expect(new Set(TEMPLATE_SEED.map((s) => s.title)).size).toBe(7);
    for (const s of TEMPLATE_SEED) {
      expect(s.title.length).toBeLessThanOrEqual(100);
      expect(s.position).toBeTruthy();
      expect(s.criterion.length).toBeGreaterThan(10);
    }
  });
  it('sozlamadagi son', () => {
    expect(ruleNumber('24', 1)).toBe(24);
    expect(ruleNumber('0,5', 1)).toBe(0.5);
    expect(ruleNumber('', 2)).toBe(2);
    expect(ruleNumber('abc', 2)).toBe(2);
    expect(ruleNumber('-3', 2)).toBe(2);
  });
  it('"5 marta nega" — bo\'shlar tashlanadi, ko\'pi bilan 5 ta', () => {
    expect(cleanWhys(['a', ' ', 'b', '', 'c', 'd', 'e', 'f'])).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(cleanWhys('x')).toEqual([]);
  });
  it("natija: ochiq, muddati o'tgan, o'z vaqtida bajarilganlar ulushi (topshirilgan vaqt bo'yicha)", () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const r = summarizeTasks(
      [
        { assigneeId: 'w1', status: 'BAJARILDI', dueDate: new Date('2026-11-28'), completedAt: new Date('2026-11-27') },
        { assigneeId: 'w1', status: 'BAJARILDI', dueDate: new Date('2026-11-25'), completedAt: new Date('2026-11-26') },
        { assigneeId: 'w1', status: 'JARAYONDA', dueDate: new Date('2026-11-20'), completedAt: null },
        // o'z vaqtida topshirilgan, beruvchi kech qabul qilgan — o'z vaqtida hisoblanadi
        { assigneeId: 'w1', status: 'BAJARILDI', dueDate: new Date('2026-11-25'), submittedAt: new Date('2026-11-24'), completedAt: new Date('2026-11-27') },
        { assigneeId: 'w1', status: 'TEKSHIRUVDA', dueDate: new Date('2026-11-20'), completedAt: null },
        { assigneeId: 'w1', status: 'RAD', dueDate: new Date('2026-11-20'), completedAt: null },
      ],
      now
    );
    expect(r[0]).toMatchObject({ total: 6, open: 2, done: 3, review: 1, overdue: 1, onTime: 2, onTimePct: 66.7 });
  });
});
