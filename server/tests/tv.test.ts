import 'dotenv/config';
import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getJwtSecret } from '../src/lib/security';
import { prisma } from '../src/lib/prisma';
import { authenticateToken, invalidateAuthCache } from '../src/middleware/auth.middleware';
import tvRoutes from '../src/routes/tv.routes';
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
  });
});

describe('TV roli', () => {
  afterEach(() => { vi.restoreAllMocks(); invalidateAuthCache(); });
  it("TV faqat /api/tv va /api/auth/me ga kiradi; operator reytingni ko'rmaydi", async () => {
    let role = 'TV';
    vi.spyOn(prisma.user, 'findUnique').mockImplementation((async () => ({ id: 'tv1', username: 'tv', fullName: 'TV', role, isActive: true, agencyId: null, parentAgentId: null })) as any);
    const find = vi.spyOn(prisma.deal, 'findMany').mockResolvedValue([] as any);
    vi.spyOn(prisma.agent, 'findMany').mockResolvedValue([] as any);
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
    expect(await st('/api/auth/me')).toBe(200);
    for (const u of ['/api/deals', '/api/tvx', '/api/auth/users', '/api/auth/me/../users', '/api/dds?x=/api/tv/']) expect(await st(u)).toBe(403);
    role = 'OPERATOR';
    invalidateAuthCache();
    expect(await st('/api/tv/leaderboard')).toBe(403);
    expect(await st('/api/deals')).toBe(200);
    await new Promise<void>((r) => srv.close(() => r()));
  });
});
