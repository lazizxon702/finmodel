/**
 * TZ «прибыль по чекам» (13.12.2026) — integratsion test (faqat lokal baza): agentga to'lov cheklarga bog'lanadi
 * (qoldiqdan ko'p / ikki marta — blok), xaridor spravochnigi (o'xshash ism, birlashtirish), sxema spravochnigi (faqat CFO/ADMIN).
 */
import 'dotenv/config';
import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/middleware/auth.middleware', () => ({
  authenticateToken: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ error: "token yo'q" });
    req.user = { id: String(req.headers['x-test-user-id'] || ''), username: 'tz_test', fullName: 'TZ Test', role };
    next();
  },
  requireRoles: (roles: string[]) => (req: any, res: any, next: any) =>
    req.user && roles.includes(req.user.role) ? next() : res.status(403).json({ error: "huquq yo'q" }),
}));

import { prisma } from '../src/lib/prisma';
import { deleteDds } from '../src/services/ledger.service';
import ddsRoutes from '../src/routes/dds.routes';
import referencesRoutes from '../src/routes/references.routes';
import shareSchemesRoutes from '../src/routes/shareSchemes.routes';

const LOCAL = [process.env.DATABASE_URL].every((u) => {
  try {
    return !!u && ['localhost', '127.0.0.1', '::1'].includes(new URL(u).hostname);
  } catch {
    return false;
  }
});
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!LOCAL)('TZ прибыль по чекам — yo\'llar (faqat lokal baza)', () => {
  let server: http.Server;
  let base = '';
  let userId = '';
  const TAG = `zz_tz_${Date.now()}`;
  const made: string[] = [];
  const call = async (method: string, url: string, role: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-test-role': role, 'x-test-user-id': userId },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json: any = await res.json().catch(() => ({}));
    if (res.status === 201 && json?.id && url.startsWith('/api/dds')) made.push(json.id);
    return { status: res.status, json };
  };

  beforeAll(async () => {
    userId = (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } }))!.id;
    const app = express();
    app.use(express.json());
    app.use('/api/dds', ddsRoutes);
    app.use('/api/references', referencesRoutes);
    app.use('/api/share-schemes', shareSchemesRoutes);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    for (const id of made) await deleteDds(id).catch(() => undefined);
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("agentga to'lov: cheklar tanlanadi, qoldiqdan ko'p va ikki marta to'lanmaydi", async () => {
    const store = await prisma.store.create({ data: { name: `${TAG}_s` } });
    const provider = await prisma.provider.create({ data: { name: `${TAG}_p` } });
    const agency = await prisma.agency.create({ data: { name: `${TAG}_ag` } });
    const mk = (n: number, A: number) =>
      prisma.deal.create({
        data: {
          dealNumber: 980_000_000 + (Date.now() % 1_000_000) * 10 + n, date: new Date(`2026-12-0${n}T07:00:00Z`), createdById: userId, sellerName: TAG,
          providerId: provider.id, storeId: store.id, agencyId: agency.id, customerName: `${TAG}_${n}`, withdrawnLimit: 10_000_000,
          calculatedAmount: 7_000_000, agentAmount: A, approvalStatus: 'APPROVED',
        },
      });
    const [d1, d2] = [await mk(1, 500_000), await mk(2, 300_000)];
    try {
      const list = await call('GET', `/api/dds/agent-deals?agencyId=${agency.id}`, 'CASHIER');
      expect(list.json.deals.map((d: any) => d.left)).toEqual([500_000, 300_000]);
      const pay = (amount: number, dealIds: string[]) => ({
        type: 'EXPENSE', account: 'CASH', amount, dateTime: '2026-12-05', categoryName: 'x', agentPayout: { agencyId: agency.id, dealIds },
      });
      expect((await call('POST', '/api/dds', 'CASHIER', pay(900_000, [d1.id, d2.id]))).json.code).toBe('OVER_LEFT');
      expect((await call('POST', '/api/dds', 'CASHIER', pay(100_000, []))).json.code).toBe('AGENT_DEALS');
      const p1 = await call('POST', '/api/dds', 'CASHIER', pay(600_000, [d1.id, d2.id]));
      expect(p1.status).toBe(201);
      expect(p1.json.categoryName).toBe("Agentlarga to'lov");
      // eng eski chekdan: d1 500 000 to'liq, d2 100 000
      const after = await call('GET', `/api/dds/agent-deals?agencyId=${agency.id}`, 'CASHIER');
      expect(after.json.deals.map((d: any) => [d.dealId, d.left])).toEqual([[d2.id, 200_000]]);
      expect((await call('POST', '/api/dds', 'CASHIER', pay(100_000, [d1.id]))).json.code).toBe('AGENT_PAID');
      // Umumiy summa (egasi, 25.12.2026): chek tanlanmaydi, qoldiqdan ortig'i — shu oy avansi
      const lump = (amount: number, extra = {}) => ({ ...pay(amount, []), payMonth: '2026-12', agentPayout: { agencyId: agency.id, lump: true }, ...extra });
      const l1 = await call('POST', '/api/dds', 'CASHIER', lump(150_000));
      expect(l1.status).toBe(201);
      expect(l1.json).toMatchObject({ type: 'EXPENSE', expenseType: 'INCOME_TRANSFER', payMonth: '2026-12', linked: { debtLeft: 50_000, advance: 0 } });
      expect((await call('POST', '/api/dds', 'CASHIER', lump(150_000))).json.code).toBe('POSSIBLE_DUPLICATE');
      const l2 = await call('POST', '/api/dds', 'CASHIER', lump(150_000, { confirmDuplicate: true }));
      expect(l2.json.linked).toMatchObject({ debtLeft: 0, advance: 100_000 });
      const months = await call('GET', `/api/dds/agent-months?agencyId=${agency.id}`, 'CASHIER');
      expect(months.json.totals).toMatchObject({ count: 2, expected: 800_000, paid: 800_000, advance: 100_000, debt: 0 });
    } finally {
      for (const id of made.splice(0)) await deleteDds(id).catch(() => undefined);
      await prisma.ddsLink.deleteMany({ where: { dealId: { in: [d1.id, d2.id] } } });
      await prisma.deal.deleteMany({ where: { id: { in: [d1.id, d2.id] } } });
      await prisma.agency.delete({ where: { id: agency.id } });
      await prisma.provider.delete({ where: { id: provider.id } });
      await prisma.store.delete({ where: { id: store.id } });
    }
  });

  it("xaridor: o'xshash ism ogohlantiradi, nofaol ro'yxatda yo'q, birlashtirish", async () => {
    const a = await call('POST', '/api/references/buyers', 'MANAGER', { name: `${TAG} Umirzoq`, type: 'PHONES', debtLimit: '50 000 000', payDays: 7 });
    expect(a.status).toBe(201);
    expect(a.json).toMatchObject({ type: 'PHONES', payDays: 7 });
    const sim = await call('POST', '/api/references/buyers', 'MANAGER', { name: `${TAG} Umarzoq` });
    expect(sim.status).toBe(409);
    expect(sim.json.code).toBe('BUYER_SIMILAR');
    const b = await call('POST', '/api/references/buyers', 'MANAGER', { name: `${TAG} Umarzoq`, confirmSimilar: true });
    expect(b.status).toBe(201);
    expect((await call('PUT', `/api/references/buyers/${b.json.id}`, 'MANAGER', { isActive: false })).json.isActive).toBe(false);
    expect((await call('GET', '/api/references/buyers', 'MANAGER')).json.some((x: any) => x.id === b.json.id)).toBe(false);
    expect((await call('POST', `/api/references/buyers/${b.json.id}/merge`, 'MANAGER', { intoId: a.json.id })).status).toBe(403);
    const m = await call('POST', `/api/references/buyers/${b.json.id}/merge`, 'ADMIN', { intoId: a.json.id });
    expect(m.json.success).toBe(true);
    expect(await prisma.buyer.findUnique({ where: { id: b.json.id } })).toBeNull();
    await prisma.buyer.delete({ where: { id: a.json.id } });
  });

  it("sxema spravochnigi: faqat CFO/ADMIN o'zgartiradi, tarix yoziladi", async () => {
    const provider = await prisma.provider.create({ data: { name: `${TAG}_rebus` } });
    try {
      const body = { providerId: provider.id, kind: 'PERCENT', value: 87, counterparty: 'Rebus', payDays: 3, validFrom: '2026-11-01' };
      expect((await call('POST', '/api/share-schemes', 'MANAGER', body)).status).toBe(403);
      const s = await call('POST', '/api/share-schemes', 'CFO', body);
      expect(s.status).toBe(201);
      expect(s.json).toMatchObject({ kind: 'PERCENT', value: 0.87, valuePct: 87, counterparty: 'Rebus' });
      const u = await call('PUT', `/api/share-schemes/${s.json.id}`, 'CFO', { value: 85 });
      expect(u.json.value).toBe(0.85);
      const h = await call('GET', `/api/share-schemes/${s.json.id}/history`, 'VIEWER');
      expect(h.json.map((x: any) => x.action)).toEqual(['UPDATE', 'CREATE']);
    } finally {
      await prisma.auditLog.deleteMany({ where: { entity: 'ProviderScheme', entityId: { in: (await prisma.providerScheme.findMany({ where: { providerId: provider.id } })).map((x) => x.id) } } });
      await prisma.providerScheme.deleteMany({ where: { providerId: provider.id } });
      await prisma.provider.delete({ where: { id: provider.id } });
    }
  });
});
