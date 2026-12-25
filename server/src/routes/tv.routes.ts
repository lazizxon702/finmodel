/**
 * TV dashboard: GET /api/tv/leaderboard — agentlar reytingi (/tv sahifasi har 10 soniyada so'raydi).
 * Mijoz ismi, foyda va boshqa moliyaviy raqamlar yuborilmaydi.
 * POST /lock — qurilmani bloklash, POST /unlock — faqat ADMIN login/paroli bilan ochish.
 */
import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Prisma, Role } from '@prisma/client';
import { getJwtSecret } from '../lib/security';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken, requireRoles } from '../middleware/auth.middleware';
import { buildTvLeaderboard, tvAgentOf, tvPeriods, TvDealRow } from '../services/tv.service';
import { dealDisplayDate } from './deals.routes';

const router = Router();
const TV_ROLES: Role[] = [Role.TV, Role.ADMIN, Role.COO, Role.CFO, Role.MANAGER];

/**
 * Cheklar o'zgarmagan bo'lsa qayta yuklanmaydi: avval bitta yengil so'rov (soni, jami limit, oxirgi o'zgarish) solishtiriladi.
 * Shu sabab ekran tez-tez so'rasa ham bazadan kam ma'lumot olinadi, yangi/tasdiqlangan/rad etilgan chek esa darhol chiqadi.
 */
const ROWS_TTL_MS = 5 * 60_000;
let cache: { key: string; at: number; rows: TvDealRow[] } | null = null;
export const clearTvCache = () => { cache = null; };

async function loadRows(now: Date): Promise<TvDealRow[]> {
  const from = tvPeriods(now).from;
  const where: Prisma.DealWhereInput = { approvalStatus: { not: 'REJECTED' }, date: { gte: from } };
  const sig = await prisma.deal.aggregate({ where, _count: { _all: true }, _sum: { withdrawnLimit: true }, _max: { updatedAt: true } });
  const key = [from.getTime(), sig._count._all, String(sig._sum.withdrawnLimit), sig._max.updatedAt?.getTime()].join('|');
  if (cache && cache.key === key && now.getTime() - cache.at < ROWS_TTL_MS) return cache.rows;

  const [deals, agents] = await Promise.all([
    prisma.deal.findMany({
      where,
      select: {
        id: true, date: true, createdAt: true, withdrawnLimit: true, store: { select: { name: true } }, agency: { select: { name: true } },
        agent: { select: { id: true, name: true, agency: { select: { name: true } } } },
        createdBy: { select: { id: true, fullName: true, role: true, agency: { select: { name: true } }, agentRecord: { select: { id: true, name: true, agency: { select: { name: true } } } } } },
      },
    }),
    prisma.agent.findMany({ select: { id: true, name: true, agency: { select: { name: true } } } }),
  ]);
  const ref = (a: { id: string; name: string; agency?: { name: string } | null } | null | undefined, fallback = '') =>
    a ? { id: a.id, name: a.name, agency: a.agency?.name || fallback } : null;
  const known = agents.map((a) => ref(a)!);
  const rows = deals.map((d) => ({
    id: d.id,
    at: dealDisplayDate(d),
    amount: Number(d.withdrawnLimit) || 0,
    storeName: d.store.name,
    agent: tvAgentOf(ref(d.agent, d.agency?.name), d.createdBy && { ...d.createdBy, agency: d.createdBy.agency?.name || '', agent: ref(d.createdBy.agentRecord) }, known),
  }));
  cache = { key, at: now.getTime(), rows };
  return rows;
}

router.get('/leaderboard', authenticateToken, requireRoles(TV_ROLES), async (_req: AuthRequest, res: Response) => {
  try {
    const now = new Date();
    const rows = await loadRows(now);
    res.set('Cache-Control', 'no-store');
    return res.json(buildTvLeaderboard(rows, now));
  } catch (error) {
    console.error('TV reyting xatosi:', error);
    return res.status(500).json({ error: "Reytingni yuklab bo'lmadi" });
  }
});

// ─────────────────────────── Qurilmani bloklash ───────────────────────────
// Blokda qurilmada kirish tokeni QOLMAYDI: o'rniga "muhr" beriladi. U boshqa kalit bilan imzolangan — hech bir API uni qabul qilmaydi,
// faqat /unlock admin paroli bilan birga uni avvalgi foydalanuvchining yangi tokeniga almashtiradi.
const sealSecret = () => `${getJwtSecret()}:device-lock`;

router.post('/lock', authenticateToken, requireRoles(TV_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const id = req.user!.id;
    await prisma.auditLog.create({ data: { userId: id, entity: 'Device', entityId: id, action: 'DEVICE_LOCK', ipAddress: req.ip || '' } });
    return res.json({ seal: jwt.sign({ lockFor: id }, sealSecret()) });
  } catch (error) {
    console.error('Bloklash xatosi:', error);
    return res.status(500).json({ error: "Bloklab bo'lmadi" });
  }
});

router.post('/unlock', async (req, res: Response) => {
  try {
    const { username, password, seal } = req.body || {};
    if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Admin login va parolini kiriting' });
    }
    const admin = await prisma.user.findUnique({ where: { username: username.trim() }, select: { id: true, role: true, isActive: true, passwordHash: true } });
    // Bitta xabar: login bor-yo'qligi yoki roli tashqaridan bilinmasin
    if (!admin || !(await bcrypt.compare(password, admin.passwordHash)) || !admin.isActive || admin.role !== Role.ADMIN) {
      return res.status(401).json({ error: "Faqat admin ocha oladi: login yoki parol noto'g'ri" });
    }
    let userId = '';
    try {
      userId = String((jwt.verify(String(seal || ''), sealSecret()) as any).lockFor || '');
    } catch { /* muhr yaroqsiz — pastda token: null */ }
    const user = userId
      ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, fullName: true, role: true, isActive: true } })
      : null;
    await prisma.auditLog.create({ data: { userId: admin.id, entity: 'Device', entityId: userId || admin.id, action: 'DEVICE_UNLOCK', ipAddress: req.ip || '' } });
    // Avvalgi foydalanuvchi o'chirilgan/bloklangan bo'lsa — blok ochiladi, lekin kirish sahifasiga o'tiladi
    if (!user || !user.isActive) return res.json({ token: null });
    const token = jwt.sign({ id: user.id, username: user.username, fullName: user.fullName, role: user.role }, getJwtSecret(), { expiresIn: '30d' });
    return res.json({ token });
  } catch (error) {
    console.error('Blokdan chiqarish xatosi:', error);
    return res.status(500).json({ error: 'Server xatoligi' });
  }
});

export default router;
