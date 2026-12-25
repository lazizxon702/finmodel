import 'dotenv/config';
import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getJwtSecret } from '../src/lib/security';
import { prisma } from '../src/lib/prisma';
import { authenticateToken, invalidateAuthCache } from '../src/middleware/auth.middleware';
import bcrypt from 'bcryptjs';
import tvRoutes, { clearTvCache } from '../src/routes/tv.routes';
import { buildTvLeaderboard, tvAgentOf, TvDealRow } from '../src/services/tv.service';

const A = { id: 'a', name: 'Iroda', agency: 'Jahongir' };
const B = { id: 'b', name: 'Farida', agency: 'Farida' };
let n = 0;
const d = (at: string, amount: number, agent: TvDealRow['agent'] = A, extra: Partial<TvDealRow> = {}): TvDealRow => ({
  id: String(++n), at: new Date(at), amount, agent, storeName: 'Novza', ...extra,
});
// 24.12.2026 — payshanba, 15:00 Toshkent
const NOW = new Date('2026-12-24T15:00:00+05:00');

describe('TV reyting', () => {
  it("kun, hafta, oy chegaralari Toshkent bo'yicha", () => {
    const r = buildTvLeaderboard(
      [
        d('2026-12-24T00:30:00+05:00', 1), d('2026-12-24T14:10:00+05:00', 2),
        d('2026-12-23T14:00:00+05:00', 4), d('2026-12-23T23:59:00+05:00', 8), // kecha: 15:00 gacha faqat 4
        d('2026-12-21T00:00:00+05:00', 16), d('2026-12-20T23:59:00+05:00', 32), // dushanba / o'tgan hafta
        d('2026-12-01T00:00:00+05:00', 64), d('2026-11-30T23:59:00+05:00', 128), d('2026-11-10T10:00:00+05:00', 256),
      ],
      NOW
    );
    expect(r.today).toEqual({ total: 3, count: 2, prev: 4 });
    expect(r.week.total).toBe(31);
    expect(r.month).toEqual({ total: 127, prev: 256 });
    expect(r.weekStart).toBe('2026-12-21');
    expect([r.hours[0], r.hours[14]]).toEqual([1, 2]);
    expect(r.charts.months[3]).toBe(384);
    expect(r.agents[0]).toMatchObject({ today: 3, todayCount: 2, week: 31, month: 127 });
    expect(r.feed).toHaveLength(4);
  });

  it("operatorsiz chek: kiritgan operatorga; admin kiritgani — faqat jamiga", () => {
    const at = '2026-12-24T10:00:00+05:00';
    const r = buildTvLeaderboard([d(at, 10), d(at, 5, null)], NOW);
    expect(r.today.total).toBe(15);
    expect(r.agents.map((a) => a.name)).toEqual(['Iroda']);
    const u = { id: 'u1', fullName: 'Фарида', role: 'OPERATOR', agency: 'Farida', agent: null };
    expect(tvAgentOf(A, u, [B])).toBe(A);
    expect(tvAgentOf(null, u, [A, B])).toBe(B);
    expect(tvAgentOf(null, { ...u, agency: 'Jahongir' }, [A, B])).toMatchObject({ id: 'user:u1', agency: 'Jahongir' }); // boshqa agentlikdagi adash qo'shilmaydi
    expect(tvAgentOf(null, { ...u, agency: '' }, [A, B])?.id).toBe('user:u1');
    expect(tvAgentOf(null, { ...u, role: 'ADMIN' }, [B])).toBeNull();
    // Agentning o'zi (login "Shax") kiritgani — agentlik nomidagi yozuvga; operatorda bunday qilinmaydi
    const S = { id: 's', name: 'Shaxzod', agency: 'Shaxzod' };
    expect(tvAgentOf(null, { ...u, fullName: 'Shax', role: 'AGENT', agency: 'Shaxzod' }, [A, S])).toBe(S);
    expect(tvAgentOf(null, { ...u, fullName: 'Shax', agency: 'Shaxzod' }, [A, S])?.id).toBe('user:u1');
  });
});

describe('TV roli', () => {
  afterEach(() => { vi.restoreAllMocks(); invalidateAuthCache(); });
  it("TV faqat /api/tv va /api/auth/me ga kiradi; operator reytingni ko'rmaydi", async () => {
    let role = 'TV';
    vi.spyOn(prisma.user, 'findUnique').mockImplementation((async () => ({ id: 'tv1', username: 'tv', fullName: 'TV', role, isActive: true, agencyId: null, parentAgentId: null })) as any);
    const find = vi.spyOn(prisma.deal, 'findMany').mockResolvedValue([] as any);
    vi.spyOn(prisma.agent, 'findMany').mockResolvedValue([] as any);
    clearTvCache();
    let count = 0;
    vi.spyOn(prisma.deal, 'aggregate').mockImplementation((async () => ({ _count: { _all: count }, _sum: { withdrawnLimit: 0 }, _max: { updatedAt: null } })) as any);
    const app = express();
    app.use('/api/tv', tvRoutes);
    app.use('/api', authenticateToken as any, (_q, s) => { s.json({ ok: true }); });
    const srv = http.createServer(app).listen(0, '127.0.0.1');
    await new Promise<void>((r) => srv.once('listening', () => r()));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const headers = { Authorization: `Bearer ${jwt.sign({ id: 'tv1' }, getJwtSecret())}` };
    const st = async (u: string, h: any = headers) => (await fetch(base + u, { headers: h })).status;
    expect(await st('/api/tv/leaderboard', {})).toBe(401);
    expect(await st('/api/tv/leaderboard')).toBe(200);
    // Tasdiq kutayotgani ham kiradi, faqat rad etilgani chiqariladi
    expect(find.mock.calls[0][0]!.where!.approvalStatus).toEqual({ not: 'REJECTED' });
    // O'zgarish bo'lmasa cheklar qayta yuklanmaydi; yangi chek tushsa darhol yuklanadi
    await st('/api/tv/leaderboard');
    expect(find).toHaveBeenCalledTimes(1);
    count = 1;
    await st('/api/tv/leaderboard');
    expect(find).toHaveBeenCalledTimes(2);
    expect(await st('/api/auth/me')).toBe(200);
    for (const u of ['/api/deals', '/api/tvx', '/api/auth/users', '/api/auth/me/../users', '/api/dds?x=/api/tv/']) expect(await st(u)).toBe(403);
    role = 'OPERATOR';
    invalidateAuthCache();
    expect(await st('/api/tv/leaderboard')).toBe(403);
    expect(await st('/api/deals')).toBe(200);
    await new Promise<void>((r) => srv.close(() => r()));
  });
});

describe('Qurilmani bloklash', () => {
  afterEach(() => { vi.restoreAllMocks(); invalidateAuthCache(); });
  it("muhr token o'rnini bosmaydi; faqat admin ochadi va avvalgi foydalanuvchi qaytadi", async () => {
    const hash = await bcrypt.hash('sinov-parol', 4);
    const users: any[] = [
      { id: 'tv1', username: 'tv', fullName: 'TV', role: 'TV', isActive: true, passwordHash: hash },
      { id: 'ad', username: 'boshliq', fullName: 'Admin', role: 'ADMIN', isActive: true, passwordHash: hash },
    ];
    vi.spyOn(prisma.user, 'findUnique').mockImplementation((async ({ where }: any) => users.find((u) => u.id === where.id || u.username === where.username) || null) as any);
    vi.spyOn(prisma.auditLog, 'create').mockResolvedValue({} as any);
    const app = express();
    app.use(express.json());
    app.use('/api/tv', tvRoutes);
    app.use('/api', authenticateToken as any, (_q, s) => { s.json({ ok: true }); });
    const srv = http.createServer(app).listen(0, '127.0.0.1');
    await new Promise<void>((r) => srv.once('listening', () => r()));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const post = async (u: string, body: any, token = '') => {
      const r = await fetch(base + u, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
      return { status: r.status, body: (await r.json()) as any };
    };
    expect((await post('/api/tv/lock', {})).status).toBe(401);
    const seal = (await post('/api/tv/lock', {}, jwt.sign({ id: 'tv1' }, getJwtSecret()))).body.seal;
    expect((await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${seal}` } })).status).toBe(401);
    const good = { username: 'boshliq', password: 'sinov-parol' };
    expect((await post('/api/tv/unlock', { ...good, password: 'xato', seal })).status).toBe(401);
    expect((await post('/api/tv/unlock', { ...good, username: 'tv', seal })).status).toBe(401); // admin emas
    expect((await post('/api/tv/unlock', { username: 'boshliq', seal })).status).toBe(400);
    const ok = await post('/api/tv/unlock', { ...good, seal });
    expect((jwt.verify(ok.body.token, getJwtSecret()) as any)).toMatchObject({ id: 'tv1', role: 'TV' }); // admin huquqi berilmaydi
    expect((await post('/api/tv/unlock', { ...good, seal: jwt.sign({ lockFor: 'ad' }, 'boshqa-kalit') })).body.token).toBeNull();
    await new Promise<void>((r) => srv.close(() => r()));
  });
});
