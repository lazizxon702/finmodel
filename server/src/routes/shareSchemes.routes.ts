/**
 * TZ «прибыль по чекам» (13.12.2026): provayder sxemalari va agentlik agent foizlari spravochnigi.
 * O'zgartirish — faqat moliyachi (CFO) yoki admin, har o'zgarish AuditLog'ga yoziladi. Eski cheklar qayta hisoblanmaydi.
 */
import { Response, Router } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest, requireRoles } from '../middleware/auth.middleware';
import { SHARE_SCHEME_KINDS } from '../services/calculation.service';

const router = Router();
const READ_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.MANAGER, Role.COO, Role.VIEWER, Role.CASHIER];
const EDIT_ROLES: Role[] = [Role.ADMIN, Role.CFO];

const dayStart = (v: unknown): Date | null => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("Sana noto'g'ri (YYYY-MM-DD)");
  return new Date(`${s}T00:00:00+05:00`);
};
/** 87 yoki 0.87 → 0.87; 1.5 → 0.015 (MINUS uchun ham foizda kiritiladi) */
const pctOf = (v: unknown): number => {
  const n = Number(String(v ?? '').replace(',', '.'));
  if (!isFinite(n) || n < 0 || n > 100) throw new Error("Foiz 0–100 oralig'ida bo'lishi kerak");
  return Math.round((n > 1 ? n / 100 : n) * 1_000_000) / 1_000_000;
};
const audit = (userId: string, entity: string, entityId: string, action: string, oldValues: unknown, newValues: unknown) =>
  prisma.auditLog.create({ data: { userId, entity, entityId, action, oldValues: oldValues as any, newValues: newValues as any } }).catch(() => undefined);

const schemeView = (r: any) => ({
  id: r.id,
  storeId: r.storeId,
  storeName: r.store?.name || null,
  providerId: r.providerId,
  providerName: r.provider?.name || null,
  kind: r.kind,
  value: Number(r.value),
  valuePct: Math.round(Number(r.value) * 10000) / 100,
  counterparty: r.counterparty,
  payDays: r.payDays,
  validFrom: r.validFrom,
  isActive: r.isActive,
  note: r.note,
  updatedAt: r.updatedAt,
});

function parseScheme(body: any, partial = false) {
  const data: Record<string, unknown> = {};
  if (!partial || body.kind !== undefined) {
    const kind = String(body.kind || '').toUpperCase();
    if (!SHARE_SCHEME_KINDS.includes(kind as any)) throw new Error("Sxema: PERCENT, MINUS, GOODS yoki DAFTAR");
    data.kind = kind;
  }
  if (body.storeId !== undefined) data.storeId = body.storeId || null;
  if (body.providerId !== undefined) data.providerId = body.providerId || null;
  if (body.value !== undefined) data.value = body.value === '' || body.value === null ? 0 : pctOf(body.value);
  if (body.counterparty !== undefined) data.counterparty = String(body.counterparty || '').trim() || null;
  if (body.payDays !== undefined) data.payDays = body.payDays === '' || body.payDays === null ? null : Math.max(0, Math.round(Number(body.payDays) || 0));
  if (body.validFrom !== undefined) data.validFrom = dayStart(body.validFrom);
  if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);
  if (body.note !== undefined) data.note = String(body.note || '').trim() || null;
  return data;
}

router.get('/', authenticateToken, requireRoles(READ_ROLES), async (_req, res: Response) => {
  const rows = await prisma.providerScheme.findMany({ include: { store: true, provider: true }, orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }] });
  return res.json(rows.map(schemeView));
});

router.post('/', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const data = parseScheme(req.body || {});
    if (!data.storeId && !data.providerId) return res.status(400).json({ error: "Do'kon yoki provayder tanlang" });
    const row = await prisma.providerScheme.create({ data: data as any, include: { store: true, provider: true } });
    await audit(req.user!.id, 'ProviderScheme', row.id, 'CREATE', null, schemeView(row));
    return res.status(201).json(schemeView(row));
  } catch (e: any) {
    return res.status(400).json({ error: e.message || 'Xatolik' });
  }
});

router.put('/:id', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const old = await prisma.providerScheme.findUnique({ where: { id: req.params.id }, include: { store: true, provider: true } });
    if (!old) return res.status(404).json({ error: 'Sxema topilmadi' });
    const row = await prisma.providerScheme.update({ where: { id: old.id }, data: parseScheme(req.body || {}, true) as any, include: { store: true, provider: true } });
    await audit(req.user!.id, 'ProviderScheme', row.id, 'UPDATE', schemeView(old), schemeView(row));
    return res.json(schemeView(row));
  } catch (e: any) {
    return res.status(400).json({ error: e.message || 'Xatolik' });
  }
});

router.get('/:id/history', authenticateToken, requireRoles(READ_ROLES), async (req, res: Response) => {
  const rows = await prisma.auditLog.findMany({ where: { entity: 'ProviderScheme', entityId: req.params.id }, orderBy: { createdAt: 'desc' }, include: { user: { select: { fullName: true } } } });
  return res.json(rows.map((r: any) => ({ at: r.createdAt, by: r.user?.fullName || null, action: r.action, old: r.oldValues, new: r.newValues })));
});

// ── Agentlik agent foizlari ──
const rateView = (r: any) => ({
  id: r.id,
  agencyId: r.agencyId,
  agencyName: r.agency?.name || null,
  providerId: r.providerId,
  providerName: r.provider?.name || null,
  storeId: r.storeId,
  storeName: r.store?.name || null,
  pct: Number(r.pct),
  pctLabel: Math.round(Number(r.pct) * 10000) / 100,
  validFrom: r.validFrom,
  validTo: r.validTo,
  isActive: r.isActive,
});

router.get('/agent-rates', authenticateToken, requireRoles(READ_ROLES), async (_req, res: Response) => {
  const rows = await prisma.agentRate.findMany({ include: { agency: true, provider: true, store: true }, orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }] });
  return res.json(rows.map(rateView));
});

router.post('/agent-rates', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    if (!b.agencyId) return res.status(400).json({ error: 'Agentlikni tanlang' });
    const row = await prisma.agentRate.create({
      data: {
        agencyId: String(b.agencyId),
        providerId: b.providerId || null,
        storeId: b.storeId || null,
        pct: pctOf(b.pct),
        validFrom: dayStart(b.validFrom),
        validTo: b.validTo ? new Date(`${String(b.validTo).slice(0, 10)}T23:59:59+05:00`) : null,
      },
      include: { agency: true, provider: true, store: true },
    });
    await audit(req.user!.id, 'AgentRate', row.id, 'CREATE', null, rateView(row));
    return res.status(201).json(rateView(row));
  } catch (e: any) {
    return res.status(400).json({ error: e.message || 'Xatolik' });
  }
});

router.put('/agent-rates/:id', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const old = await prisma.agentRate.findUnique({ where: { id: req.params.id }, include: { agency: true, provider: true, store: true } });
    if (!old) return res.status(404).json({ error: 'Topilmadi' });
    const b = req.body || {};
    const data: Record<string, unknown> = {};
    if (b.pct !== undefined) data.pct = pctOf(b.pct);
    if (b.isActive !== undefined) data.isActive = Boolean(b.isActive);
    if (b.validFrom !== undefined) data.validFrom = dayStart(b.validFrom);
    if (b.validTo !== undefined) data.validTo = b.validTo ? new Date(`${String(b.validTo).slice(0, 10)}T23:59:59+05:00`) : null;
    const row = await prisma.agentRate.update({ where: { id: old.id }, data: data as any, include: { agency: true, provider: true, store: true } });
    await audit(req.user!.id, 'AgentRate', row.id, 'UPDATE', rateView(old), rateView(row));
    return res.json(rateView(row));
  } catch (e: any) {
    return res.status(400).json({ error: e.message || 'Xatolik' });
  }
});

export default router;
