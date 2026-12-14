/**
 * TZ Meta Ads: /api/meta yo'llari — webhook tasdig'i va imzosi, kirish huquqi (faqat lokal baza).
 */
import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/middleware/auth.middleware', () => ({
  authenticateToken: (req: any, res: any, next: any) => {
    const role = req.headers['x-test-role'];
    if (!role) return res.status(401).json({ error: "token yo'q" });
    req.user = { id: String(req.headers['x-test-user-id'] || ''), username: 'm', fullName: 'M', role };
    next();
  },
  requireRoles: () => (_req: any, _res: any, next: any) => next(),
}));

import { prisma } from '../src/lib/prisma';
import metaRoutes from '../src/routes/meta.routes';
import { decryptSecret, encryptSecret, loadMetaSecrets, metaToken, setMetaFetch } from '../src/services/metaApi';

const LOCAL = [process.env.DATABASE_URL].every((u) => {
  try {
    return !!u && ['localhost', '127.0.0.1', '::1'].includes(new URL(u).hostname);
  } catch {
    return false;
  }
});
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe.skipIf(!LOCAL)("Meta yo'llari", () => {
  let server: http.Server;
  let base = '';
  let adminId = '';
  const prev = { secret: process.env.META_APP_SECRET, verify: process.env.META_VERIFY_TOKEN, token: process.env.META_ACCESS_TOKEN };

  beforeAll(async () => {
    process.env.META_APP_SECRET = 'test_secret';
    process.env.META_VERIFY_TOKEN = 'verify_me';
    delete process.env.META_ACCESS_TOKEN;
    adminId = (await prisma.user.findFirst({ where: { role: 'ADMIN' } }))!.id;
    const app = express();
    app.use(express.json({ verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
    app.use('/api/meta', metaRoutes);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    process.env.META_APP_SECRET = prev.secret;
    process.env.META_VERIFY_TOKEN = prev.verify;
    if (prev.token) process.env.META_ACCESS_TOKEN = prev.token;
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('webhook tasdig\'i (hub.challenge)', async () => {
    const ok = await fetch(`${base}/api/meta/webhook?hub.mode=subscribe&hub.verify_token=verify_me&hub.challenge=12345`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('12345');
    const bad = await fetch(`${base}/api/meta/webhook?hub.mode=subscribe&hub.verify_token=xato&hub.challenge=1`);
    expect(bad.status).toBe(403);
  });

  it('webhook imzosiz yoki xato imzo bilan — 401; to\'g\'ri imzo — 200', async () => {
    const body = JSON.stringify({ object: 'page', entry: [] });
    const r1 = await fetch(`${base}/api/meta/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    expect(r1.status).toBe(401);
    const sig = `sha256=${crypto.createHmac('sha256', 'test_secret').update(body).digest('hex')}`;
    const r2 = await fetch(`${base}/api/meta/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': sig }, body });
    expect(r2.status).toBe(200);
  });

  it("cron CRON_SECRET siz — 401", async () => {
    const r = await fetch(`${base}/api/meta/cron`);
    expect(r.status).toBe(401);
  });

  it("kassir — 403; admin — hisobot va sozlamalar (token yo'q)", async () => {
    const h = (role: string) => ({ 'x-test-role': role, 'x-test-user-id': adminId });
    expect((await fetch(`${base}/api/meta/summary`, { headers: h('CASHIER') })).status).toBe(403);
    const s = await fetch(`${base}/api/meta/summary?from=2001-01-01&to=2001-01-02`, { headers: h('ADMIN') });
    expect(s.status).toBe(200);
    const j: any = await s.json();
    expect(j.tokenConfigured).toBe(false);
    const st: any = await (await fetch(`${base}/api/meta/settings`, { headers: h('ADMIN') })).json();
    expect(st.token.configured).toBe(false);
    expect((await fetch(`${base}/api/meta/settings`, { headers: h('VIEWER') })).status).toBe(403);
    const x = await fetch(`${base}/api/meta/summary?from=2001-01-01&to=2001-01-02&format=xlsx`, { headers: h('ADMIN') });
    expect(x.headers.get('content-type')).toContain('spreadsheetml');
  });

  it("kalitlar saytdan: shifrlangan saqlanadi, faqat oxirgi 4 belgi, env ustun", async () => {
    const enc = encryptSecret('abc12345xyz');
    expect(enc).not.toContain('abc12345xyz');
    expect(decryptSecret(enc)).toBe('abc12345xyz');
    expect(decryptSecret(enc.slice(0, -4) + 'AAAA')).toBeNull();

    const h = (role: string) => ({ 'x-test-role': role, 'x-test-user-id': adminId, 'Content-Type': 'application/json' });
    const put = (role: string, body: any) => fetch(`${base}/api/meta/secrets`, { method: 'PUT', headers: h(role), body: JSON.stringify(body) });
    expect((await put('MANAGER', { kind: 'verify_token', value: 'site_verify_1' })).status).toBe(403);
    expect((await put('ADMIN', { kind: 'nimadir', value: 'xxxxxxxxxx' })).status).toBe(400);
    expect((await put('ADMIN', { kind: 'verify_token', value: 'bo sh joy bor' })).status).toBe(400);

    const savedEnv = process.env.META_VERIFY_TOKEN;
    delete process.env.META_VERIFY_TOKEN;
    setMetaFetch(async () => ({ ok: true, status: 200, json: async () => ({ data: { is_valid: true, expires_at: 0 } }) }));
    try {
      const r: any = await (await put('ADMIN', { kind: 'verify_token', value: 'site_verify_1' })).json();
      expect(r).toEqual({ kind: 'verify_token', source: 'SITE', masked: '••••fy_1', check: null });
      const row = await prisma.appSetting.findUnique({ where: { key: 'meta_secret.verify_token' } });
      expect(row!.value).not.toContain('site_verify_1');
      const ok = await fetch(`${base}/api/meta/webhook?hub.mode=subscribe&hub.verify_token=site_verify_1&hub.challenge=7`);
      expect(ok.status).toBe(200);
      // env bo'lsa — env ustun
      process.env.META_VERIFY_TOKEN = 'verify_me';
      expect((await fetch(`${base}/api/meta/webhook?hub.mode=subscribe&hub.verify_token=site_verify_1&hub.challenge=7`)).status).toBe(403);
      delete process.env.META_VERIFY_TOKEN;

      const t: any = await (await put('ADMIN', { kind: 'access_token', value: 'EAATESTTOKEN_9876' })).json();
      expect(t.masked).toBe('••••9876');
      expect(t.check).toEqual({ isValid: true, expiresAt: null });
      expect(JSON.stringify(t)).not.toContain('EAATESTTOKEN');
      const st: any = await (await fetch(`${base}/api/meta/settings`, { headers: h('ADMIN') })).json();
      expect(st.token.configured).toBe(true);
      expect(st.token.source).toBe('SITE');
      expect(JSON.stringify(st)).not.toContain('EAATESTTOKEN');
      expect(metaToken()).toBe('EAATESTTOKEN_9876');
      // o'chirish
      await put('ADMIN', { kind: 'access_token', value: '' });
      await put('ADMIN', { kind: 'verify_token', value: '' });
      await loadMetaSecrets(true);
      expect(metaToken()).toBeNull();
    } finally {
      setMetaFetch(null);
      await prisma.appSetting.deleteMany({ where: { key: { in: ['meta_secret.access_token', 'meta_secret.verify_token', 'meta.token_valid', 'meta.token_expires_at'] } } });
      await prisma.auditLog.deleteMany({ where: { entity: 'MetaSecret' } });
      await loadMetaSecrets(true);
      process.env.META_VERIFY_TOKEN = savedEnv;
    }
  });
});
