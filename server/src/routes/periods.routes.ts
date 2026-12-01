import { Router, Response } from 'express';
import { Role } from '@prisma/client';
import { AuthRequest, authenticateToken, requireRoles } from '../middleware/auth.middleware';
import { LedgerError } from '../services/ledgerError';
import { closePeriod, isYm, listLateEntries, listPeriods, periodSummary } from '../services/period.service';
import { emitRealtime } from '../lib/realtime';

// Davrlar (oy): ro'yxat — hamma (oy almashtirgich va "tekshiruvda" belgisi uchun);
// xulosa va kechikib kiritilganlar — admin, moliyachi, kuzatuvchi; yopish — faqat admin (CEO).
const router = Router();
router.use(authenticateToken);

const VIEW_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.VIEWER];

function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof LedgerError) {
    return res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
  }
  console.error(fallback + ':', error);
  return res.status(500).json({ error: fallback });
}

router.get('/', async (_req: AuthRequest, res: Response) => {
  try {
    return res.json(await listPeriods());
  } catch (error) {
    return fail(res, error, "Davrlar ro'yxatini olishda xatolik");
  }
});

router.get('/:ym/summary', requireRoles(VIEW_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    if (!isYm(req.params.ym)) return res.status(400).json({ error: "Oy noto'g'ri (YYYY-MM bo'lishi kerak)" });
    return res.json(await periodSummary(req.params.ym));
  } catch (error) {
    return fail(res, error, 'Davr xulosasini olishda xatolik');
  }
});

router.get('/:ym/late', requireRoles(VIEW_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    if (!isYm(req.params.ym)) return res.status(400).json({ error: "Oy noto'g'ri (YYYY-MM bo'lishi kerak)" });
    return res.json(await listLateEntries(req.params.ym));
  } catch (error) {
    return fail(res, error, 'Kechikib kiritilganlar hisobotida xatolik');
  }
});

// "Davrni yopish" — faqat admin (CEO); qaytarib bo'lmaydi
router.post('/:ym/close', requireRoles([Role.ADMIN]), async (req: AuthRequest, res: Response) => {
  try {
    if (!isYm(req.params.ym)) return res.status(400).json({ error: "Oy noto'g'ri (YYYY-MM bo'lishi kerak)" });
    if (req.body?.confirm !== req.params.ym) {
      return res.status(400).json({ error: 'Tasdiqlash uchun oy kodi yuborilishi kerak', code: 'CONFIRM' });
    }
    const result = await closePeriod(req.params.ym, req.user!.id);
    emitRealtime('dds:updated', {});
    return res.json(result);
  } catch (error) {
    return fail(res, error, 'Davrni yopishda xatolik');
  }
});

export default router;
