/**
 * TZ «прибыль по чекам» (13.12.2026): provayder sxemalari va agentlik agent foizlari spravochnigi.
 * O'zgartirish — faqat moliyachi (CFO) yoki admin, har o'zgarish AuditLog'ga yoziladi. Eski cheklar qayta hisoblanmaydi.
 */
import { Response, Router } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticateToken, AuthRequest, requireRoles } from '../middleware/auth.middleware';
import { SHARE_SCHEME_KINDS, tashkentMonthKey } from '../services/calculation.service';
import { assertPeriodWritable } from '../services/period.service';
import { applyRateInTx, planRateApply } from '../services/providerMonths.service';

const router = Router();
const READ_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.MANAGER, Role.COO, Role.VIEWER, Role.CASHIER];
const EDIT_ROLES: Role[] = [Role.ADMIN, Role.CFO];

const dayStart = (v: unknown): Date | null => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("Sana noto'g'ri (YYYY-MM-DD)");
  return new Date(`${s}T00:00:00+05:00`);
};
const dayEnd = (v: unknown): Date | null => {
  const d = dayStart(v);
  return d ? new Date(d.getTime() + 86_400_000 - 1) : null;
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
  validTo: r.validTo,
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
  if (body.validTo !== undefined) data.validTo = dayEnd(body.validTo);
  if (data.validFrom && data.validTo && data.validFrom > data.validTo) throw new Error("Tugash sanasi boshlanishidan oldin");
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

// ── Kontragent foizi sana oralig'i bo'yicha (TZ 24.12.2026: "16.12 dan Rebus — 85%") ──
const cpRateView = (r: any) => ({
  id: r.id, counterpartyId: r.counterpartyId, counterpartyName: r.counterparty?.name || null,
  pct: Math.round(Number(r.pct) * 10000) / 100, validFrom: r.validFrom, validTo: r.validTo, note: r.note, isActive: r.isActive,
});
const RATE_INCLUDE = { counterparty: { select: { name: true } } } as const;

router.get('/counterparty-rates', authenticateToken, requireRoles(READ_ROLES), async (_req, res: Response) => {
  const rows = await prisma.counterpartyRate.findMany({ where: { isActive: true }, include: RATE_INCLUDE, orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }] });
  return res.json(rows.map(cpRateView));
});

router.post('/counterparty-rates', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const b = req.body || {};
    const cp = await prisma.counterparty.findUnique({ where: { id: String(b.counterpartyId || '') } });
    if (!cp) throw new Error('Provayderni tanlang');
    const pct = pctOf(b.pct);
    if (!(pct > 0)) throw new Error('Foizni kiriting');
    const validFrom = dayStart(b.validFrom);
    const validTo = dayEnd(b.validTo);
    if (!validFrom) throw new Error('Boshlanish sanasini kiriting');
    if (validTo && validFrom > validTo) throw new Error('Tugash sanasi boshlanishidan oldin');
    const row = await prisma.counterpartyRate.create({ data: { counterpartyId: cp.id, pct, validFrom, validTo, note: String(b.note || '').trim() || null }, include: RATE_INCLUDE });
    await audit(req.user!.id, 'CounterpartyRate', row.id, 'CREATE', null, cpRateView(row));
    return res.status(201).json(cpRateView(row));
  } catch (e: any) {
    return res.status(400).json({ error: e.message || 'Xatolik' });
  }
});

// Foizni o'chirish: yangi cheklarga ta'sir qilmaydi, oldin hisoblangan cheklar o'zgarmaydi
router.delete('/counterparty-rates/:id', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  const row = await prisma.counterpartyRate.findUnique({ where: { id: req.params.id }, include: RATE_INCLUDE });
  if (!row) return res.status(404).json({ error: 'Topilmadi' });
  await prisma.counterpartyRate.update({ where: { id: row.id }, data: { isActive: false } });
  await audit(req.user!.id, 'CounterpartyRate', row.id, 'DELETE', cpRateView(row), null);
  return res.json({ success: true });
});

// GET .../apply — nechta eski chek o'zgaradi (yozilmaydi); POST .../apply — yozadi va shu oylar to'lovlarini qayta taqsimlaydi
const rateById = (id: string) => prisma.counterpartyRate.findFirst({ where: { id, isActive: true }, include: RATE_INCLUDE });
const applyView = ({ items, ...p }: Awaited<ReturnType<typeof planRateApply>>) => ({ ...p, deals: items.map((i) => i.dealNumber) });

router.get('/counterparty-rates/:id/apply', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  const rate = await rateById(req.params.id);
  if (!rate) return res.status(404).json({ error: 'Topilmadi' });
  return res.json(applyView(await planRateApply(prisma, rate)));
});

router.post('/counterparty-rates/:id/apply', authenticateToken, requireRoles(EDIT_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const rate = await rateById(req.params.id);
    if (!rate) return res.status(404).json({ error: 'Topilmadi' });
    const preview = await planRateApply(prisma, rate);
    if (Number(req.body?.expectedCount) !== preview.count) return res.status(409).json({ error: "Cheklar soni o'zgardi — qayta tekshiring" });
    // Davr: tekshiruvdagi oy — sabab bilan, yopilgan oy — yozilmaydi
    const reason = typeof req.body?.periodReason === 'string' ? req.body.periodReason : null;
    const seen = new Set<string>();
    for (const d of preview.items) {
      const ym = tashkentMonthKey(d.date);
      if (!seen.has(ym)) await assertPeriodWritable(d.date, { role: req.user!.role, reason });
      seen.add(ym);
    }
    const done = await prisma.$transaction((tx) => applyRateInTx(tx, rate), { timeout: 120_000, maxWait: 20_000 });
    await audit(req.user!.id, 'CounterpartyRate', rate.id, 'APPLY', { deals: done.items.map((i) => [i.dealNumber, i.oldShare]) }, { ...cpRateView(rate), ...applyView(done) });
    return res.json(applyView(done));
  } catch (e: any) {
    return res.status(e.status || 400).json({ error: e.message || 'Xatolik', ...(e.code ? { code: e.code } : {}) });
  }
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
