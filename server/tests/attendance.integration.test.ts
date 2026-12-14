/**
 * Davomat API — INTEGRATSION test (faqat lokal baza). Vaqt qotiriladi (soxta "bugun" — kelajak sana, haqiqiy
 * ma'lumot bilan kesishmaydi); sinov xodimi va logini oxirida o'chiriladi. Bildirishnomalar mock qilingan.
 */
import 'dotenv/config';
import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/middleware/auth.middleware', () => ({
  authenticateToken: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ error: 'token yo\'q' });
    req.user = { id: String(req.headers['x-test-user-id']), username: 'att_test', fullName: 'Att Test', role };
    next();
  },
  requireRoles: () => (_req: any, _res: any, next: any) => next(),
}));
vi.mock('../src/services/notification.service', () => ({ notifyUser: vi.fn(async () => undefined), notifyAdmins: vi.fn(async () => undefined) }));

import { prisma } from '../src/lib/prisma';
import attendanceRoutes from '../src/routes/attendance.routes';
import { saveWorkRules, getWorkRules } from '../src/services/settings.service';

function isLocalDatabase(): boolean {
  const urls = [process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED].filter((u): u is string => !!u && !!u.trim());
  if (!urls.length) return false;
  return urls.every((u) => {
    try {
      return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(u).hostname);
    } catch {
      return false;
    }
  });
}
const LOCAL = isLocalDatabase();
const TAG = `zz_att_${Date.now()}`;
const DAY = '2032-05-11'; // seshanba
const at = (hm: string) => new Date(`${DAY}T${hm}:00+05:00`);
const SELFIE = 'data:image/jpeg;base64,' + Buffer.alloc(6000, 7).toString('base64');

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!LOCAL)('Davomat API (faqat lokal baza)', () => {
  let server: http.Server;
  let base = '';
  let userId = '';
  let bossId = '';
  let employeeId = '';
  let savedIps = '';

  const api = async (uid: string, role: string, method: string, path: string, body?: unknown, ip = '10.9.8.7') => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-test-role': role, 'x-test-user-id': uid, 'x-real-ip': ip },
      body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get('content-type') || '';
    return { status: res.status, type, data: type.includes('json') ? await res.json() : await res.arrayBuffer() };
  };

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/attendance', attendanceRoutes);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const mk = (suffix: string, role: any) =>
      prisma.user.create({ data: { username: `${TAG}_${suffix}`, fullName: `${TAG} ${suffix}`, passwordHash: 'x', role } });
    userId = (await mk('emp', 'REGISTRATURA')).id;
    bossId = (await mk('ops', 'COO')).id;
    employeeId = (await prisma.employee.create({ data: { fullName: `${TAG} xodim`, position: 'Registrator', userId, hireDate: at('00:00') } })).id;
    savedIps = (await getWorkRules(true)).officeIps;
    await saveWorkRules({ officeIps: '10.9.8.7', officeLat: '41.311081', officeLng: '69.240562', officeRadiusM: '100' }, bossId);
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterAll(async () => {
    vi.useRealTimers();
    await prisma.employee.deleteMany({ where: { id: employeeId } }); // WorkDay, selfi, arizalar kaskad bilan
    await prisma.auditLog.deleteMany({ where: { userId: { in: [userId, bossId] } } });
    await saveWorkRules({ officeIps: savedIps, officeLat: '', officeLng: '' }, bossId).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { userId: { in: [userId, bossId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, bossId] } } });
    await new Promise((r) => server.close(r));
  });

  it('"Keldim": 08:00 dan oldin yo\'q; begona IP rad; selfisiz rad; 10:01 → Kech (50%); kuniga bir marta', async () => {
    vi.setSystemTime(at('07:30'));
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE })).status).toBe(400);
    vi.setSystemTime(at('10:01'));
    const foreign = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE }, '5.5.5.5');
    expect(foreign.status).toBe(403);
    expect((foreign.data as any).code).toBe('PLACE');
    // begona IP + ofisdan uzoq geolokatsiya — rad
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, lat: 41.4, lng: 69.3 }, '5.5.5.5')).status).toBe(403);
    const noSelfie = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', {});
    expect((noSelfie.data as any).code).toBe('SELFIE');
    const ok = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE });
    expect(ok.status).toBe(201);
    expect(ok.data).toMatchObject({ status: 'LATE_50', share: 50, checkIn: '10:01', method: 'IP' });
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE })).status).toBe(409);
  });

  it('ariza: xodim beradi, ops tasdiqlaydi; tasdiqlangan "Erta ketish" bilan 20:00 dan oldin ketish jarimasiz', async () => {
    vi.setSystemTime(at('15:00'));
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/leave', { kind: 'EARLY_LEAVE', ymd: DAY, reason: 'x' })).status).toBe(400);
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/leave', { kind: 'EARLY_LEAVE', ymd: DAY, reason: 'Shifokorga borishim kerak' })).status).toBe(201);
    const list = await api(bossId, 'COO', 'GET', '/api/attendance/leave?status=PENDING');
    const leave = (list.data as any).items.find((l: any) => l.employeeId === employeeId);
    expect(leave).toBeTruthy();
    // xodimning o'zi tasdiqlay olmaydi; rad etishda sabab majburiy
    expect((await api(userId, 'REGISTRATURA', 'POST', `/api/attendance/leave/${leave.id}/decide`, { approve: true })).status).toBe(403);
    expect((await api(bossId, 'COO', 'POST', `/api/attendance/leave/${leave.id}/decide`, { approve: false })).status).toBe(400);
    expect((await api(bossId, 'COO', 'POST', `/api/attendance/leave/${leave.id}/decide`, { approve: true })).status).toBe(200);

    vi.setSystemTime(at('16:30'));
    // "Ketdim" — begona IP, lekin ofis radiusidagi geolokatsiya: qabul qilinadi va "geo" deb belgilanadi
    const out = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-out', { selfie: SELFIE, lat: 41.3115, lng: 69.2406 }, '5.5.5.5');
    expect(out.status).toBe(200);
    expect(out.data).toMatchObject({ status: 'LATE_50', share: 50, checkOut: '16:30', method: 'GEO' });
  });

  it('oy jadvali: xodim faqat o\'zini ko\'radi; ops hammani; selfi va Excel; tuzatish faqat ops, sabab bilan', async () => {
    vi.setSystemTime(at('18:00'));
    const mine = await api(userId, 'REGISTRATURA', 'GET', '/api/attendance/month?ym=2032-05');
    expect((mine.data as any).employees.map((e: any) => e.id)).toEqual([employeeId]);
    const cell = (mine.data as any).employees[0].cells.find((c: any) => c.ymd === DAY);
    expect(cell).toMatchObject({ status: 'LATE_50', checkIn: '10:01', checkOut: '16:30', geo: true });
    expect(cell.selfies.map((s: any) => s.kind).sort()).toEqual(['IN', 'OUT']);
    // qabuldan oldingi kun — bo'sh; ertangi kun — bo'sh
    expect((mine.data as any).employees[0].cells.find((c: any) => c.ymd === '2032-05-10').status).toBe('NONE');
    expect((mine.data as any).canManage).toBe(false);

    const all = await api(bossId, 'COO', 'GET', '/api/attendance/month?ym=2032-05');
    expect((all.data as any).employees.some((e: any) => e.id === employeeId)).toBe(true);
    expect((all.data as any).canManage).toBe(true);

    const selfie = await api(userId, 'REGISTRATURA', 'GET', `/api/attendance/selfie/${cell.selfies[0].id}`);
    expect(selfie.status).toBe(200);
    expect(selfie.type).toContain('image/jpeg');

    const xlsx = await api(bossId, 'COO', 'GET', '/api/attendance/export?ym=2032-05');
    expect(xlsx.status).toBe(200);
    expect(xlsx.type).toContain('spreadsheetml');
    expect((xlsx.data as ArrayBuffer).byteLength).toBeGreaterThan(2000);

    const fix = { employeeId, ymd: DAY, status: 'ON_TIME', reason: 'Tizim xatosi: xodim 9:50 da kelgan' };
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/day', fix)).status).toBe(403);
    expect((await api(bossId, 'COO', 'POST', '/api/attendance/day', { ...fix, reason: '' })).status).toBe(400);
    expect((await api(bossId, 'COO', 'POST', '/api/attendance/day', fix)).data).toMatchObject({ status: 'ON_TIME', share: 100 });
    const log = await prisma.auditLog.findFirst({ where: { entity: 'WorkDay', userId: bossId }, orderBy: { createdAt: 'desc' } });
    expect(log?.oldValues).toMatchObject({ status: 'LATE_50' });
    expect(log?.newValues).toMatchObject({ status: 'ON_TIME', reason: fix.reason });
  });

  it('"Kelmadi": ertasi kuni belgi yo\'q — 12:00 dan keyin Kelmadi; ops Sababsiz deb belgilaydi (0%)', async () => {
    vi.setSystemTime(new Date('2032-05-12T12:30:00+05:00'));
    const grid = await api(bossId, 'COO', 'GET', '/api/attendance/month?ym=2032-05');
    const row = (grid.data as any).employees.find((e: any) => e.id === employeeId);
    expect(row.cells.find((c: any) => c.ymd === '2032-05-12').status).toBe('ABSENT');
    const r = await api(bossId, 'COO', 'POST', '/api/attendance/day', { employeeId, ymd: '2032-05-12', status: 'UNEXCUSED', reason: 'Ogohlantirmasdan kelmadi' });
    expect(r.data).toMatchObject({ status: 'UNEXCUSED', share: 0 });
  });

  it('shaxsiy grafik 13:00–20:00 (dam olish — shanba): 13:00 da o\'z vaqtida, 12:30 da Kelmadi emas, 19:00 da erta ketdi, shanba — dam olish', async () => {
    await prisma.employee.update({ where: { id: employeeId }, data: { workStart: '13:00', workEnd: '20:00', weeklyDayOff: 6 } });
    // 13.05.2032 — payshanba
    vi.setSystemTime(new Date('2032-05-13T12:30:00+05:00'));
    let grid = await api(bossId, 'COO', 'GET', '/api/attendance/month?ym=2032-05');
    let row = (grid.data as any).employees.find((e: any) => e.id === employeeId);
    expect(row.cells.find((c: any) => c.ymd === '2032-05-13').status).toBe('PENDING');
    vi.setSystemTime(new Date('2032-05-13T13:00:00+05:00'));
    const inn = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE });
    expect(inn.data).toMatchObject({ status: 'ON_TIME', share: 100 });
    vi.setSystemTime(new Date('2032-05-13T19:00:00+05:00'));
    const out = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-out', { selfie: SELFIE });
    expect(out.data).toMatchObject({ status: 'EARLY_LEAVE', share: 0 });
    // 15.05.2032 — shanba: dam olish kuni, Kelmadi chiqmaydi
    vi.setSystemTime(new Date('2032-05-15T18:00:00+05:00'));
    grid = await api(bossId, 'COO', 'GET', '/api/attendance/month?ym=2032-05');
    row = (grid.data as any).employees.find((e: any) => e.id === employeeId);
    expect(row.cells.find((c: any) => c.ymd === '2032-05-15').status).toBe('DAY_OFF');
    expect(row.cells.find((c: any) => c.ymd === '2032-05-14').status).toBe('ABSENT');
  });
});
