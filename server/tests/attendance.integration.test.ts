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
/** Ofis nuqtasidan ~47 m (radius 100 m ichida) */
const G = { lat: 41.3115, lng: 69.2406 };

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

  it('"Keldim": 08:00 dan oldin yo\'q; begona IP rad; selfisiz rad; kech qolish yo\'q — "Keldi"; kuniga bir marta', async () => {
    vi.setSystemTime(at('07:30'));
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, ...G })).status).toBe(400);
    vi.setSystemTime(at('10:01'));
    // 23.12.2026: ofis IP endi yetarli emas — joylashuvsiz rad (NO_GEO), uzoqdan rad (PLACE)
    const noGeo = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE });
    expect(noGeo.status).toBe(403);
    expect((noGeo.data as any).code).toBe('NO_GEO');
    const far = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, lat: 41.3131, lng: 69.2406 });
    expect((far.data as any).code).toBe('PLACE');
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, lat: 41.4, lng: 69.3 }, '5.5.5.5')).status).toBe(403);
    const noSelfie = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { ...G });
    expect((noSelfie.data as any).code).toBe('SELFIE');
    const ok = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, ...G });
    expect(ok.status).toBe(201);
    // Erkin ish vaqti (19.12.2026): kech qolish jarimasi yo'q
    expect(ok.data).toMatchObject({ status: 'PRESENT', share: null, checkIn: '10:01', method: 'GEO' });
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, ...G })).status).toBe(409);
    vi.setSystemTime(at('12:01'));
    const today = await api(userId, 'REGISTRATURA', 'GET', '/api/attendance/today');
    expect((today.data as any).workedMinutes).toBe(120);
  });

  it('ariza: xodim beradi, ops tasdiqlaydi; 16:30 da ketish — "Erta ketdi" yo\'q, soat sanaladi', async () => {
    vi.setSystemTime(at('15:00'));
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/leave', { kind: 'EARLY_LEAVE', ymd: DAY, reason: 'x' })).status).toBe(400);
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/leave', { kind: 'EARLY_LEAVE', ymd: DAY, reason: 'Shifokorga borishim kerak' })).status).toBe(201);
    const list = await api(bossId, 'COO', 'GET', '/api/attendance/leave?status=PENDING');
    const leave = (list.data as any).items.find((l: any) => l.employeeId === employeeId);
    expect(leave).toBeTruthy();
    expect((await api(userId, 'REGISTRATURA', 'POST', `/api/attendance/leave/${leave.id}/decide`, { approve: true })).status).toBe(403);
    expect((await api(bossId, 'COO', 'POST', `/api/attendance/leave/${leave.id}/decide`, { approve: false })).status).toBe(400);
    expect((await api(bossId, 'COO', 'POST', `/api/attendance/leave/${leave.id}/decide`, { approve: true })).status).toBe(200);

    vi.setSystemTime(at('16:30'));
    const out = await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-out', { selfie: SELFIE, lat: 41.3115, lng: 69.2406 }, '5.5.5.5');
    expect(out.status).toBe(200);
    expect(out.data).toMatchObject({ status: 'PRESENT', share: null, checkOut: '16:30', method: 'GEO' });
  });

  it('oy jadvali: soatlar, xodim faqat o\'zini ko\'radi; ops hammani; selfi va Excel; tuzatish (vaqt bilan) faqat ops, sabab bilan', async () => {
    vi.setSystemTime(at('21:30'));
    const mine = await api(userId, 'REGISTRATURA', 'GET', '/api/attendance/month?ym=2032-05');
    expect((mine.data as any).employees.map((e: any) => e.id)).toEqual([employeeId]);
    const row0 = (mine.data as any).employees[0];
    const cell = row0.cells.find((c: any) => c.ymd === DAY);
    expect(cell).toMatchObject({ status: 'PRESENT', checkIn: '10:01', checkOut: '16:30', geo: true, minutes: 389 });
    // 7 soat norma, 6:29 ishladi → −31 daqiqa
    expect(row0).toMatchObject({ workedMinutes: 389, normMinutes: 420, balanceMinutes: -31, avgShare: 93 });
    expect(cell.selfies.map((s: any) => s.kind).sort()).toEqual(['IN', 'OUT']);
    expect(row0.cells.find((c: any) => c.ymd === '2032-05-10').status).toBe('NONE');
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

    const fix = { employeeId, ymd: DAY, status: 'PRESENT', checkOut: '17:01', reason: "Ketdim bosishni unutgan, 17:01 da ketgan" };
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/day', fix)).status).toBe(403);
    expect((await api(bossId, 'COO', 'POST', '/api/attendance/day', { ...fix, reason: '' })).status).toBe(400);
    expect((await api(bossId, 'COO', 'POST', '/api/attendance/day', { ...fix, checkOut: '25:00' })).status).toBe(400);
    expect((await api(bossId, 'COO', 'POST', '/api/attendance/day', fix)).data).toMatchObject({ status: 'PRESENT', share: null });
    const log = await prisma.auditLog.findFirst({ where: { entity: 'WorkDay', userId: bossId }, orderBy: { createdAt: 'desc' } });
    expect(log?.oldValues).toMatchObject({ checkOut: '16:30' });
    expect(log?.newValues).toMatchObject({ checkOut: '17:01', reason: fix.reason });
    const after = await api(bossId, 'COO', 'GET', '/api/attendance/month?ym=2032-05');
    expect((after.data as any).employees.find((e: any) => e.id === employeeId)).toMatchObject({ workedMinutes: 420, balanceMinutes: 0, avgShare: 100 });
  });

  it('"Kelmadi": ertasi kuni belgi yo\'q — 21:00 gacha kutiladi, keyin Kelmadi (norma 7 soat qo\'shiladi)', async () => {
    vi.setSystemTime(new Date('2032-05-12T12:30:00+05:00'));
    let grid = await api(bossId, 'COO', 'GET', '/api/attendance/month?ym=2032-05');
    let row = (grid.data as any).employees.find((e: any) => e.id === employeeId);
    expect(row.cells.find((c: any) => c.ymd === '2032-05-12').status).toBe('PENDING');
    vi.setSystemTime(new Date('2032-05-12T21:10:00+05:00'));
    grid = await api(bossId, 'COO', 'GET', '/api/attendance/month?ym=2032-05');
    row = (grid.data as any).employees.find((e: any) => e.id === employeeId);
    expect(row.cells.find((c: any) => c.ymd === '2032-05-12').status).toBe('ABSENT');
    expect(row).toMatchObject({ workedMinutes: 420, normMinutes: 840, balanceMinutes: -420 });
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, ...G })).status).toBe(400);
  });

  it('erkin oyna 09:00–21:00: 08:30 kelsa 09:00 dan sanaladi; ertasi kun ko\'p ishlasa — oy balansi tenglashadi; dam olish normaga kirmaydi', async () => {
    await prisma.employee.update({ where: { id: employeeId }, data: { workStart: '13:00', workEnd: '20:00', weeklyDayOff: 6 } });
    // 12.05 — Sababsiz (normada qoladi), 13.05 (payshanba): 08:30–19:00 → 10 soat (09:00 dan)
    await api(bossId, 'COO', 'POST', '/api/attendance/day', { employeeId, ymd: '2032-05-12', status: 'UNEXCUSED', reason: 'Ogohlantirmasdan kelmadi' });
    vi.setSystemTime(new Date('2032-05-13T08:30:00+05:00'));
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, ...G })).data).toMatchObject({ status: 'PRESENT' });
    vi.setSystemTime(new Date('2032-05-13T19:00:00+05:00'));
    expect((await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-out', { selfie: SELFIE, ...G })).data).toMatchObject({ status: 'PRESENT' });
    // 14.05 (juma): 18:00 kelib "Ketdim" bosmagan — 21:00 da yopiladi (3 soat)
    vi.setSystemTime(new Date('2032-05-14T18:00:00+05:00'));
    await api(userId, 'REGISTRATURA', 'POST', '/api/attendance/check-in', { selfie: SELFIE, ...G });
    // 15.05 — shanba, dam olish
    vi.setSystemTime(new Date('2032-05-15T22:00:00+05:00'));
    const grid = await api(bossId, 'COO', 'GET', '/api/attendance/month?ym=2032-05');
    const row = (grid.data as any).employees.find((e: any) => e.id === employeeId);
    expect(row.cells.find((c: any) => c.ymd === '2032-05-13').minutes).toBe(600);
    expect(row.cells.find((c: any) => c.ymd === '2032-05-14').minutes).toBe(180);
    expect(row.cells.find((c: any) => c.ymd === '2032-05-15').status).toBe('DAY_OFF');
    // ishladi 7+0+10+3 = 20 soat; norma 4 kun × 7 = 28 soat
    expect(row).toMatchObject({ workedMinutes: 1200, normMinutes: 1680, balanceMinutes: -480 });
  });
});
