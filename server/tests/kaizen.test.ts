import { describe, it, expect } from 'vitest';
import { cleanWhys, isOverdue, nextDueDate, summarizeTasks, taskTransition } from '../src/services/kaizen.service';

// Vazifalar (Kaizen uslubi, egasi 29.11.2026)
const boss = { id: 'boss', role: 'MANAGER' };
const worker = { id: 'w1', role: 'OPERATOR' };
const other = { id: 'w2', role: 'OPERATOR' };
const task = (status: string, extra: Partial<{ assigneeId: string | null; createdById: string | null }> = {}) => ({ status, assigneeId: 'w1', createdById: 'boss', ...extra });

describe('vazifa holatlari', () => {
  it('ijrochi: boshlaydi va topshiradi; boshqa odam — yo\'q', () => {
    expect(taskTransition(task('YANGI'), worker, 'start')).toEqual({ status: 'JARAYONDA' });
    expect(taskTransition(task('JARAYONDA'), worker, 'submit')).toEqual({ status: 'TEKSHIRUVDA' });
    expect(taskTransition(task('YANGI'), other, 'start')).toHaveProperty('error');
    expect(taskTransition(task('BAJARILDI'), worker, 'submit')).toHaveProperty('error');
  });
  it('vazifa bergan: tasdiqlaydi yoki qaytaradi; ijrochi o\'zini tasdiqlay olmaydi', () => {
    expect(taskTransition(task('TEKSHIRUVDA'), boss, 'approve')).toEqual({ status: 'BAJARILDI' });
    expect(taskTransition(task('TEKSHIRUVDA'), boss, 'return')).toEqual({ status: 'JARAYONDA' });
    expect(taskTransition(task('TEKSHIRUVDA'), worker, 'approve')).toHaveProperty('error');
    expect(taskTransition(task('JARAYONDA'), boss, 'approve')).toHaveProperty('error');
  });
  it('admin hammasini qiladi; bekor qilingan vazifa qayta ochiladi', () => {
    expect(taskTransition(task('TEKSHIRUVDA'), { id: 'a', role: 'ADMIN' }, 'approve')).toEqual({ status: 'BAJARILDI' });
    expect(taskTransition(task('JARAYONDA'), boss, 'cancel')).toEqual({ status: 'BEKOR' });
    expect(taskTransition(task('BEKOR'), boss, 'reopen')).toEqual({ status: 'YANGI' });
    expect(taskTransition(task('BAJARILDI'), boss, 'cancel')).toHaveProperty('error');
  });
  it('ijrochisiz eski (HR) vazifani rahbar yuritadi', () => {
    expect(taskTransition(task('YANGI', { assigneeId: null, createdById: null }), boss, 'start')).toEqual({ status: 'JARAYONDA' });
    expect(taskTransition(task('YANGI', { assigneeId: null, createdById: null }), worker, 'start')).toHaveProperty('error');
  });
});

describe('takrorlanish, muddat, nega', () => {
  it('keyingi muddat', () => {
    const d = new Date('2026-11-29T13:00:00Z');
    expect(nextDueDate(d, 'DAILY')!.toISOString()).toBe('2026-11-30T13:00:00.000Z');
    expect(nextDueDate(d, 'WEEKLY')!.toISOString()).toBe('2026-12-06T13:00:00.000Z');
    expect(nextDueDate(d, 'MONTHLY')!.toISOString()).toBe('2026-12-29T13:00:00.000Z');
    expect(nextDueDate(d, 'NONE')).toBeNull();
  });
  it("muddati o'tgan — faqat yopilmagan vazifa", () => {
    const now = new Date('2026-11-29T12:00:00Z');
    expect(isOverdue({ status: 'JARAYONDA', dueDate: '2026-11-28' }, now)).toBe(true);
    expect(isOverdue({ status: 'BAJARILDI', dueDate: '2026-11-28' }, now)).toBe(false);
    expect(isOverdue({ status: 'YANGI', dueDate: null }, now)).toBe(false);
  });
  it('"5 marta nega" — bo\'shlar tashlanadi, ko\'pi bilan 5 ta', () => {
    expect(cleanWhys(['a', ' ', 'b', '', 'c', 'd', 'e', 'f'])).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(cleanWhys('x')).toEqual([]);
  });
  it("natija: o'z vaqtida bajarilganlar ulushi", () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const r = summarizeTasks(
      [
        { assigneeId: 'w1', status: 'BAJARILDI', dueDate: new Date('2026-11-28'), completedAt: new Date('2026-11-27') },
        { assigneeId: 'w1', status: 'BAJARILDI', dueDate: new Date('2026-11-25'), completedAt: new Date('2026-11-26') },
        { assigneeId: 'w1', status: 'JARAYONDA', dueDate: new Date('2026-11-20'), completedAt: null },
      ],
      now
    );
    expect(r[0]).toMatchObject({ total: 3, done: 2, overdue: 1, onTime: 1, onTimePct: 50 });
  });
});
