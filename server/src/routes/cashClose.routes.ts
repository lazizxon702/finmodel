import { Router, Response } from 'express';
import { Prisma, Role } from '@prisma/client';
import { AuthRequest, authenticateToken, requireRoles } from '../middleware/auth.middleware';
import { emitRealtime } from '../lib/realtime';
import { LedgerError } from '../services/ledgerError';
import { CASH_CLOSE_ACCOUNTS, cleanCashCloseFacts, isCashCloseYmd, tashkentClock } from '../services/calculation.service';
import { closeDay, getDayClose, listDayCloses, reopenDay, systemBalancesAt, withCloserNames } from '../services/cashClose.service';
import { notifyAdmins } from '../services/notification.service';
import { parseAmountInput } from './dds.routes';

/**
 * Kunlik kassa yopish.
 *
 *   GET    /api/cash-close?date=YYYY-MM-DD — kun holati: { ymd, system, close: yozuv|null, canClose }
 *   GET    /api/cash-close/list?from=&to=  — yopilgan kunlar
 *   POST   /api/cash-close                 — { date, facts: {CASH, BANK_CARD, SETTLEMENT_ACCOUNT} }
 *                                            farq bor → 409 { code: 'CASH_DIFF', system, facts, diff }; farq 0 → 201 yozuv
 *   DELETE /api/cash-close/:ymd            — { reason } qayta ochish (faqat ADMIN, jurnalga yoziladi)
 */
const router = Router();

const VIEW_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.CASHIER, Role.MANAGER];
const CLOSE_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.CASHIER];
const ACCOUNT_LABELS: Record<string, string> = { CASH: 'Naqd', BANK_CARD: 'Karta', SETTLEMENT_ACCOUNT: 'Hisob raqam' };

const todayYmd = () => tashkentClock().ymd;
const dmy = (ymd: string) => ymd.split('-').reverse().join('.');
const money = (n: number) => `${Math.round(n).toLocaleString('ru-RU').replace(/ | /g, ' ')} so'm`;

function sendError(res: Response, error: any, fallback: string) {
  if (error instanceof LedgerError) {
    return res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return res.status(409).json({ error: 'Bu kun allaqachon yopilgan', code: 'DAY_ALREADY_CLOSED' });
  }
  console.error(fallback, error?.message || error);
  return res.status(500).json({ error: fallback });
}

/** So'rovdagi sana: bo'sh bo'lsa bugun (Toshkent); noto'g'ri bo'lsa LedgerError */
function ymdParam(value: unknown, fallbackToday = true): string {
  const s = value === undefined || value === null ? '' : String(value).trim();
  if (!s && fallbackToday) return todayYmd();
  if (!isCashCloseYmd(s)) throw new LedgerError("Sana noto'g'ri — YYYY-MM-DD ko'rinishida bo'lishi kerak", 400, 'DAY_INVALID');
  return s;
}

// GET /api/cash-close/list?from=&to= — yopilgan kunlar
router.get('/list', authenticateToken, requireRoles(VIEW_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const from = req.query.from ? ymdParam(req.query.from, false) : null;
    const to = req.query.to ? ymdParam(req.query.to, false) : null;
    return res.json(await listDayCloses(from, to));
  } catch (error: any) {
    return sendError(res, error, "Yopilgan kunlar ro'yxatini olishda xatolik");
  }
});

// GET /api/cash-close?date=YYYY-MM-DD — kun oxiridagi tizim qoldiqlari va yopilgan-yopilmagani
router.get('/', authenticateToken, requireRoles(VIEW_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const ymd = ymdParam(req.query.date);
    const [system, row] = await Promise.all([systemBalancesAt(ymd), getDayClose(ymd)]);
    const close = row ? (await withCloserNames([row]))[0] : null;
    const canClose = !row && ymd <= todayYmd() && CLOSE_ROLES.includes(req.user!.role as Role);
    return res.json({ ymd, system, close, canClose });
  } catch (error: any) {
    return sendError(res, error, 'Kun holatini olishda xatolik');
  }
});

// POST /api/cash-close — kunni yopish
router.post('/', authenticateToken, requireRoles(CLOSE_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const ymd = ymdParam(req.body?.date, false);
    const rawFacts = req.body?.facts;
    if (!rawFacts || typeof rawFacts !== 'object' || Array.isArray(rawFacts)) {
      return res.status(400).json({ error: 'Haqiqiy qoldiqlar kiritilmagan' });
    }
    // "1 200 000" ko'rinishidagi matn ham qabul qilinadi; tushunarsiz qiymat → NaN → xato
    const parsed: Record<string, unknown> = {};
    for (const a of CASH_CLOSE_ACCOUNTS) {
      const v = (rawFacts as Record<string, unknown>)[a];
      parsed[a] = v === undefined || v === null || v === '' ? v : parseAmountInput(v);
    }
    const cleaned = cleanCashCloseFacts(parsed);
    if ('error' in cleaned) return res.status(400).json({ error: cleaned.error });

    const result = await closeDay(ymd, cleaned.facts, req.user!.id);
    if (!result.closed) {
      const lines = [
        `Kun: ${dmy(ymd)}`,
        `Kiritdi: ${req.user!.fullName || req.user!.username}`,
        ...CASH_CLOSE_ACCOUNTS.filter((a) => Math.abs(result.diff[a]) >= 1).map(
          (a) => `${ACCOUNT_LABELS[a]}: tizimda ${money(result.system[a])}, haqiqatda ${money(result.facts[a])}, farq ${result.diff[a] > 0 ? '+' : ''}${money(result.diff[a])}`
        ),
      ];
      notifyAdmins({ title: 'Kassa yopilmadi — farq bor', lines, url: '/dds' }).catch(() => undefined);
      return res.status(409).json({
        error: "Kassa mos kelmadi — kun yopilmadi. Farqni toping yoki moliyachiga murojaat qiling",
        code: 'CASH_DIFF',
        ymd,
        system: result.system,
        facts: result.facts,
        diff: result.diff,
      });
    }
    emitRealtime('dds:updated', { dayClosed: ymd });
    const [close] = await withCloserNames([result.row]);
    return res.status(201).json(close);
  } catch (error: any) {
    return sendError(res, error, 'Kunni yopishda xatolik');
  }
});

// DELETE /api/cash-close/:ymd — qayta ochish (faqat ADMIN, sabab bilan)
router.delete('/:ymd', authenticateToken, requireRoles([Role.ADMIN]), async (req: AuthRequest, res: Response) => {
  try {
    const ymd = ymdParam(req.params.ymd, false);
    const reason = String(req.body?.reason ?? '').trim();
    if (reason.length < 5) return res.status(400).json({ error: 'Sabab yozilishi shart (kamida 5 belgi)', code: 'REASON_REQUIRED' });
    await reopenDay(ymd, req.user!.id, reason);
    emitRealtime('dds:updated', { dayReopened: ymd });
    return res.json({ success: true, ymd });
  } catch (error: any) {
    return sendError(res, error, 'Kunni qayta ochishda xatolik');
  }
});

export default router;
