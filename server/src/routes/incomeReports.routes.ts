/**
 * Kirim hisobotlari (Kirim TZ, 11.12.2026) — faqat o'qiydi. Har bir yo'l `?format=xlsx` bilan Excel fayl qaytaradi.
 *   GET /api/income-reports/by-type?startDate&endDate&account?&status?            — tur va kichik tur bo'yicha
 *   GET /api/income-reports/by-counterparty?counterpartyId?&startDate&endDate    — kontragent (yoki hammasining jadvali)
 *   GET /api/income-reports/cheque-profit?startDate&endDate&providerId?&storeId? — cheklar foydasi: hisoblangan / pul tushgan
 *   GET /api/income-reports/unlinked?startDate&endDate&counterpartyId?           — bog'lanmagan pullar + tasdiq kutayotganlar
 *   GET /api/income-reports/providers?startDate&endDate                          — provayderlar: kutilgan − tushgan
 */
import { Router, Response } from 'express';
import { Role } from '@prisma/client';
import { AuthRequest, authenticateToken, requireRoles } from '../middleware/auth.middleware';
import {
  REPORT_ACCOUNTS,
  REPORT_STATUSES,
  SheetDef,
  buildWorkbook,
  byCounterpartySheets,
  byTypeSheets,
  chequeProfit,
  chequeProfitSheets,
  counterpartySummarySheets,
  incomeByCounterparty,
  incomeByType,
  incomeCounterpartySummary,
  providersReport,
  providersSheets,
  unlinkedIncomes,
  unlinkedSheets,
} from '../services/incomeReport.service';
import {
  dealProfitReport,
  dealProfitSheets,
  expectedExpensesReport,
  expectedExpensesSheets,
  expectedIncomesReport,
  expectedIncomesSheets,
} from '../services/profitReport.service';

const router = Router();
const VIEW_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.MANAGER, Role.COO, Role.VIEWER];
const YMD = /^\d{4}-\d{2}-\d{2}$/;

router.use(authenticateToken, requireRoles(VIEW_ROLES));

type Query = Record<string, string | undefined>;
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Davr: xato bo'lsa 400 yuboradi va null qaytaradi */
function period(req: AuthRequest, res: Response): { startDate?: string; endDate?: string } | null {
  const q = req.query as Query;
  const startDate = str(q.startDate);
  const endDate = str(q.endDate);
  for (const v of [startDate, endDate]) {
    if (v && !YMD.test(v)) {
      res.status(400).json({ error: "Sana YYYY-MM-DD ko'rinishida bo'lishi kerak" });
      return null;
    }
  }
  return { startDate, endDate };
}

async function sendXlsx(res: Response, name: string, p: { startDate?: string; endDate?: string }, sheets: SheetDef[]) {
  const wb = buildWorkbook(sheets);
  const span = [p.startDate, p.endDate].filter(Boolean).join('_') || 'hammasi';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}-${span}.xlsx"`);
  await wb.xlsx.write(res);
  return res.end();
}

const isXlsx = (req: AuthRequest) => String(req.query.format || '').toLowerCase() === 'xlsx';
const fail = (res: Response, e: unknown) => {
  console.error('income-reports:', e);
  return res.status(500).json({ error: 'Hisobotni tayyorlashda xatolik' });
};

router.get('/by-type', async (req: AuthRequest, res: Response) => {
  try {
    const p = period(req, res);
    if (!p) return;
    const account = str(req.query.account)?.toUpperCase();
    const status = str(req.query.status)?.toLowerCase() || 'all';
    if (account && !REPORT_ACCOUNTS.includes(account)) return res.status(400).json({ error: "Hisob noto'g'ri" });
    if (!REPORT_STATUSES.includes(status)) return res.status(400).json({ error: "Holat noto'g'ri (all | review | confirmed)" });
    const data = await incomeByType({ ...p, account, status });
    if (isXlsx(req)) return await sendXlsx(res, 'kirim-turlari', p, byTypeSheets(data));
    return res.json(data);
  } catch (e) {
    return fail(res, e);
  }
});

router.get('/by-counterparty', async (req: AuthRequest, res: Response) => {
  try {
    const p = period(req, res);
    if (!p) return;
    const counterpartyId = str(req.query.counterpartyId);
    if (!counterpartyId) {
      const data = await incomeCounterpartySummary(p);
      if (isXlsx(req)) return await sendXlsx(res, 'kirim-kontragentlar', p, counterpartySummarySheets(data));
      return res.json(data);
    }
    const data = await incomeByCounterparty({ ...p, counterpartyId });
    if (!data) return res.status(404).json({ error: 'Kontragent topilmadi' });
    if (isXlsx(req)) return await sendXlsx(res, 'kirim-kontragent', p, byCounterpartySheets(data));
    return res.json(data);
  } catch (e) {
    return fail(res, e);
  }
});

router.get('/cheque-profit', async (req: AuthRequest, res: Response) => {
  try {
    const p = period(req, res);
    if (!p) return;
    const data = await chequeProfit({ ...p, providerId: str(req.query.providerId), storeId: str(req.query.storeId) });
    if (isXlsx(req)) return await sendXlsx(res, 'cheklar-foydasi', p, chequeProfitSheets(data));
    return res.json(data);
  } catch (e) {
    return fail(res, e);
  }
});

router.get('/unlinked', async (req: AuthRequest, res: Response) => {
  try {
    const p = period(req, res);
    if (!p) return;
    const data = await unlinkedIncomes({ ...p, counterpartyId: str(req.query.counterpartyId) });
    if (isXlsx(req)) return await sendXlsx(res, 'boglanmagan-pullar', p, unlinkedSheets(data));
    return res.json(data);
  } catch (e) {
    return fail(res, e);
  }
});

router.get('/providers', async (req: AuthRequest, res: Response) => {
  try {
    const p = period(req, res);
    if (!p) return;
    const data = await providersReport(p);
    if (isXlsx(req)) return await sendXlsx(res, 'provayderlar', p, providersSheets(data));
    return res.json(data);
  } catch (e) {
    return fail(res, e);
  }
});

// ── TZ «прибыль по чекам» (13.12.2026) ──
// GET /deal-profit?startDate&endDate&providerId?&storeId? — provayder → do'kon → chek: L, K, A, D, kutilgan / yalpi / sof, marja
router.get('/deal-profit', async (req: AuthRequest, res: Response) => {
  try {
    const p = period(req, res);
    if (!p) return;
    const data = await dealProfitReport({ ...p, providerId: str(req.query.providerId), storeId: str(req.query.storeId) });
    if (isXlsx(req)) return await sendXlsx(res, 'cheklar-foydasi-sxema', p, dealProfitSheets(data));
    return res.json(data);
  } catch (e) {
    return fail(res, e);
  }
});

// GET /expected-incomes?startDate&endDate&counterparty?&all=1 — bizga qarz: kontragent → chek (qoldiq, kutish kuni, muddati o'tgan) + avans
router.get('/expected-incomes', async (req: AuthRequest, res: Response) => {
  try {
    const p = period(req, res);
    if (!p) return;
    const data = await expectedIncomesReport({ ...p, counterparty: str(req.query.counterparty), onlyOpen: req.query.all !== '1' });
    if (isXlsx(req)) return await sendXlsx(res, 'kutilgan-kirimlar', p, expectedIncomesSheets(data));
    return res.json(data);
  } catch (e) {
    return fail(res, e);
  }
});

// GET /expected-expenses?startDate&endDate&agencyId?&all=1 — biz agentlarga qarz: agentlik → agent → chek
router.get('/expected-expenses', async (req: AuthRequest, res: Response) => {
  try {
    const p = period(req, res);
    if (!p) return;
    const data = await expectedExpensesReport({ ...p, agencyId: str(req.query.agencyId), onlyOpen: req.query.all !== '1' });
    if (isXlsx(req)) return await sendXlsx(res, 'kutilgan-chiqimlar', p, expectedExpensesSheets(data));
    return res.json(data);
  } catch (e) {
    return fail(res, e);
  }
});

export default router;
