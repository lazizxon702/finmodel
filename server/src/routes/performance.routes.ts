import { Router, Response } from 'express';
import { AuthRequest, authenticateToken } from '../middleware/auth.middleware';
import { tashkentClock } from '../services/calculation.service';
import { computeFix } from '../services/fix.service';
import { overviewDashboard, personalDashboard } from '../services/performance.service';
import { loadOrg, visibleUserIds } from '../services/staff.service';

/**
 * Samaradorlik dashbordlari va fiksa (egasi, 16.12.2026).
 *   GET /api/performance/overview?ym=   — umumiy dashbord (rahbarlar)
 *   GET /api/performance/me?ym=         — o'z dashbordi (operator / registrator)
 *   GET /api/performance/person/:userId — xodim dashbordi (rahbarlar; bo'lim rahbari — o'z bo'ysunuvchilari)
 *   GET /api/performance/fix?ym=        — fiksa va jarimalar jadvali (ADMIN, COO, CFO)
 */
const router = Router();
router.use(authenticateToken);

const LEAD_ROLES = ['ADMIN', 'COO', 'CFO', 'MANAGER', 'VIEWER'];
const FIX_ROLES = ['ADMIN', 'COO', 'CFO'];
const isYm = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const ymOf = (q: unknown) => (isYm(q) ? q : tashkentClock().ymd.slice(0, 7));
const fail = (res: Response, e: any, msg: string) => {
  console.error(msg, e);
  return res.status(500).json({ error: msg });
};

router.get('/overview', async (req: AuthRequest, res: Response) => {
  try {
    if (!LEAD_ROLES.includes(req.user!.role)) return res.status(403).json({ error: "Ruxsat yo'q" });
    return res.json(await overviewDashboard(ymOf(req.query.ym)));
  } catch (e) {
    return fail(res, e, "Dashbordni olishda xatolik");
  }
});

router.get('/me', async (req: AuthRequest, res: Response) => {
  try {
    const data = await personalDashboard(ymOf(req.query.ym), req.user!.id);
    if (!data) return res.status(404).json({ error: "Siz uchun dashbord yo'q (operator yoki registrator emassiz)" });
    // Registratorga foyda va agent summalari ko'rinmaydi (16.11 qoidasi)
    if (req.user!.role === 'REGISTRATURA') Object.assign(data.person, { profit: null, agentAmount: null });
    return res.json(data);
  } catch (e) {
    return fail(res, e, "Dashbordni olishda xatolik");
  }
});

router.get('/person/:userId', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    if (me.id !== req.params.userId && !LEAD_ROLES.includes(me.role)) {
      const visible = visibleUserIds(await loadOrg(), me);
      if (visible && !visible.includes(req.params.userId)) return res.status(403).json({ error: "Ruxsat yo'q" });
    }
    const data = await personalDashboard(ymOf(req.query.ym), req.params.userId);
    if (!data) return res.status(404).json({ error: 'Xodim topilmadi' });
    return res.json(data);
  } catch (e) {
    return fail(res, e, "Dashbordni olishda xatolik");
  }
});

router.get('/fix', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIX_ROLES.includes(req.user!.role)) return res.status(403).json({ error: "Ruxsat yo'q" });
    const ym = ymOf(req.query.ym);
    const rows = await computeFix(ym);
    return res.json({
      ym,
      rows,
      total: {
        monthlyFix: rows.reduce((s, r) => s + r.monthlyFix, 0),
        accrued: rows.reduce((s, r) => s + r.summary.accrued, 0),
        penalty: rows.reduce((s, r) => s + r.summary.penalty, 0),
        payable: rows.reduce((s, r) => s + r.summary.payable, 0),
      },
    });
  } catch (e) {
    return fail(res, e, "Fiksa jadvalini olishda xatolik");
  }
});

export default router;
