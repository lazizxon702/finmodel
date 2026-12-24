/**
 * TV dashboard: GET /api/tv/leaderboard — agentlar reytingi (/tv sahifasi har 30 soniyada so'raydi).
 * Mijoz ismi, foyda va boshqa moliyaviy raqamlar yuborilmaydi.
 */
import { Router, Response } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken, requireRoles } from '../middleware/auth.middleware';
import { buildTvLeaderboard, tvAgentOf, tvPeriods } from '../services/tv.service';
import { dealDisplayDate } from './deals.routes';

const router = Router();
const TV_ROLES: Role[] = [Role.TV, Role.ADMIN, Role.COO, Role.CFO, Role.MANAGER];

router.get('/leaderboard', authenticateToken, requireRoles(TV_ROLES), async (_req: AuthRequest, res: Response) => {
  try {
    const now = new Date();
    const rows = await prisma.deal.findMany({
      where: { approvalStatus: { not: 'REJECTED' }, date: { gte: tvPeriods(now).from } },
      select: {
        id: true, date: true, createdAt: true, withdrawnLimit: true, store: { select: { name: true } }, agency: { select: { name: true } },
        agent: { select: { id: true, name: true, agency: { select: { name: true } } } },
        createdBy: { select: { id: true, fullName: true, role: true, agency: { select: { name: true } }, agentRecord: { select: { id: true, name: true, agency: { select: { name: true } } } } } },
      },
    });
    const ref = (a: { id: string; name: string; agency?: { name: string } | null } | null | undefined, fallback = '') =>
      a ? { id: a.id, name: a.name, agency: a.agency?.name || fallback } : null;
    const known = (await prisma.agent.findMany({ select: { id: true, name: true, agency: { select: { name: true } } } })).map((a) => ref(a)!);
    res.set('Cache-Control', 'no-store');
    return res.json(
      buildTvLeaderboard(
        rows.map((d) => ({
          id: d.id,
          at: dealDisplayDate(d),
          amount: Number(d.withdrawnLimit) || 0,
          storeName: d.store.name,
          agent: tvAgentOf(ref(d.agent, d.agency?.name), d.createdBy && { ...d.createdBy, agency: d.createdBy.agency?.name || '', agent: ref(d.createdBy.agentRecord) }, known),
        })),
        now
      )
    );
  } catch (error) {
    console.error('TV reyting xatosi:', error);
    return res.status(500).json({ error: "Reytingni yuklab bo'lmadi" });
  }
});

export default router;
