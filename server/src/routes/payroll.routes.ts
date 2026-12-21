import { Router, Response } from 'express';
import ExcelJS from 'exceljs';
import { AuthRequest, authenticateToken } from '../middleware/auth.middleware';
import { prisma } from '../lib/prisma';
import { tashkentClock } from '../services/calculation.service';
import { staffPayroll } from '../services/performance.service';
import {
  PayrollError,
  addAdjustment,
  approveMonth,
  endRate,
  loadRates,
  loadSettingsRows,
  markPaid,
  payrollBrief,
  payrollMonth,
  putRate,
  putSettings,
  reopenMonth,
  setRegistratorError,
} from '../services/payroll.service';

/**
 * Registratorlar ish haqi KPI (egasi TZ, 21.12.2026).
 *   GET  /api/payroll/me?month=YYYY-MM          — o'z ish haqi (REGISTRATURA)
 *   GET  /api/payroll?month=  (&format=xlsx)    — hamma registratorlar (CFO, ADMIN)
 *   GET  /api/payroll/person/:userId?month=     — bitta registrator (CFO, ADMIN)
 *   GET  /api/payroll/brief?month=              — bosh dashbord uchun (CFO, ADMIN, VIEWER, COO)
 *   POST /api/payroll/:ym/approve | /:ym/paid | /:ym/reopen (reopen — ADMIN)
 *   POST /api/payroll/adjustments {ym, userId, amount, reason}
 *   GET/PUT /api/payroll/kpi-rates, DELETE /api/payroll/kpi-rates/:id (to'xtatish), GET/PUT /api/payroll/kpi-settings — sozlamalar (o'zgartirish ADMIN)
 *   PATCH /api/deals/:id/registrator-error {on, note} — dealErrorRouter (CFO, ADMIN)
 */
const router = Router();
router.use(authenticateToken);

const FIN_ROLES = ['ADMIN', 'CFO'];
const BRIEF_ROLES = ['ADMIN', 'CFO', 'COO', 'VIEWER'];
const isYm = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const monthOf = (q: any) => (isYm(q.month) ? q.month : isYm(q.ym) ? q.ym : tashkentClock().ymd.slice(0, 7));
const deny = (res: Response) => res.status(403).json({ error: "Ruxsat yo'q" });
const fail = (res: Response, e: any, msg: string) => {
  if (e instanceof PayrollError) return res.status(e.status).json({ error: e.message, code: e.code });
  console.error(msg, e);
  return res.status(500).json({ error: msg });
};

router.get('/me', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'REGISTRATURA') return deny(res);
    const m = await payrollMonth(monthOf(req.query), req.user!.id);
    const me = m.people.find((p) => p.userId === req.user!.id) || null;
    return res.json({ ym: m.ym, status: m.status, approvedAt: m.approvedAt, paidAt: m.paidAt, frozen: m.frozen, person: me });
  } catch (e) {
    return fail(res, e, "Ish haqini olishda xatolik");
  }
});

// Hamma xodimlar ish haqi (ko'rish doirasi — rolga qarab, performance.staffPayroll)
router.get('/staff', async (req: AuthRequest, res: Response) => {
  try {
    return res.json(await staffPayroll(monthOf(req.query), req.user!));
  } catch (e) {
    return fail(res, e, "Xodimlar ish haqini olishda xatolik");
  }
});

router.get('/brief', async (req: AuthRequest, res: Response) => {
  try {
    if (!BRIEF_ROLES.includes(req.user!.role)) return deny(res);
    return res.json(await payrollBrief(monthOf(req.query)));
  } catch (e) {
    return fail(res, e, "Ish haqini olishda xatolik");
  }
});

router.get('/kpi-rates', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIN_ROLES.includes(req.user!.role)) return deny(res);
    const [rates, providers, stores] = await Promise.all([
      loadRates(),
      prisma.provider.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.store.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    return res.json({ rates, providers, stores, today: tashkentClock().ymd });
  } catch (e) {
    return fail(res, e, 'Stavkalarni olishda xatolik');
  }
});

router.put('/kpi-rates', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'ADMIN') return deny(res);
    return res.json(await putRate(req.body || {}, req.user!.id));
  } catch (e) {
    return fail(res, e, 'Stavkani saqlashda xatolik');
  }
});

router.delete('/kpi-rates/:id', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'ADMIN') return deny(res);
    const validTo = String(req.query.validTo || tashkentClock().ymd);
    await endRate(req.params.id, validTo, req.user!.id);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, "Stavkani to'xtatishda xatolik");
  }
});

router.get('/kpi-settings', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIN_ROLES.includes(req.user!.role)) return deny(res);
    return res.json({ rows: await loadSettingsRows(), today: tashkentClock().ymd });
  } catch (e) {
    return fail(res, e, 'Sozlamalarni olishda xatolik');
  }
});

router.put('/kpi-settings', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'ADMIN') return deny(res);
    return res.json(await putSettings(req.body || {}, req.user!.id));
  } catch (e) {
    return fail(res, e, 'Sozlamalarni saqlashda xatolik');
  }
});

router.post('/adjustments', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIN_ROLES.includes(req.user!.role)) return deny(res);
    const b = req.body || {};
    if (!isYm(b.ym)) return res.status(400).json({ error: "Oy noto'g'ri" });
    return res.json(await addAdjustment({ ym: b.ym, userId: String(b.userId || ''), amount: Number(b.amount), reason: String(b.reason || '') }, req.user!.id));
  } catch (e) {
    return fail(res, e, "Tuzatishni saqlashda xatolik");
  }
});

router.get('/person/:userId', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIN_ROLES.includes(req.user!.role)) return deny(res);
    const m = await payrollMonth(monthOf(req.query), req.params.userId);
    const p = m.people.find((x) => x.userId === req.params.userId);
    if (!p) return res.status(404).json({ error: 'Registrator topilmadi' });
    return res.json({ ym: m.ym, status: m.status, approvedAt: m.approvedAt, paidAt: m.paidAt, frozen: m.frozen, person: p });
  } catch (e) {
    return fail(res, e, "Ish haqini olishda xatolik");
  }
});

router.post('/:ym/approve', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIN_ROLES.includes(req.user!.role)) return deny(res);
    if (!isYm(req.params.ym)) return res.status(400).json({ error: "Oy noto'g'ri" });
    await approveMonth(req.params.ym, req.user!.id);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, 'Oyni tasdiqlashda xatolik');
  }
});

router.post('/:ym/paid', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIN_ROLES.includes(req.user!.role)) return deny(res);
    if (!isYm(req.params.ym)) return res.status(400).json({ error: "Oy noto'g'ri" });
    await markPaid(req.params.ym, req.user!.id);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, "To'lovni belgilashda xatolik");
  }
});

router.post('/:ym/reopen', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'ADMIN') return deny(res);
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) return res.status(400).json({ error: 'Sabab majburiy (kamida 5 belgi)' });
    await reopenMonth(req.params.ym, req.user!.id, reason);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, 'Oyni qayta ochishda xatolik');
  }
});

const STATE_RU: Record<string, string> = { BONUS: 'Подтверждён', PENDING: 'Ожидает', REJECTED: 'Отклонён', ERROR: 'Ошибка' };
const PERIOD_RU: Record<string, string> = { DRAFT: 'Черновик', APPROVED: 'Утверждён', PAID: 'Выплачен' };

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIN_ROLES.includes(req.user!.role)) return deny(res);
    const m = await payrollMonth(monthOf(req.query));
    if (req.query.format !== 'xlsx') return res.json(m);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Зарплата');
    ws.addRow([`Зарплата регистраторов — ${m.ym}`, '', '', `Статус: ${PERIOD_RU[m.status]}`]).font = { bold: true };
    ws.addRow([]);
    const head = ws.addRow(['Регистратор', 'Чеков подтв.', 'Ожидает', 'Отклонено', 'Ошибок', 'Фикс', 'Бонус', 'Бонус с потолком', 'Штрафы', 'Корректировки', 'Итого']);
    head.font = { bold: true };
    for (const p of m.people) {
      const k = p.kpi;
      ws.addRow([p.fullName, k.counts.approved, k.counts.pending, k.counts.rejected, k.counts.errors, k.fix, k.bonusRaw, k.bonusCapped, -k.penalties, k.adjustments, k.total]);
    }
    const t = m.totals;
    ws.addRow(['Итого', t.approved, t.pending, t.rejected, t.errors, t.fix, t.bonusRaw, t.bonusCapped, -t.penalties, t.adjustments, t.total]).font = { bold: true };
    ws.columns.forEach((c, i) => {
      c.width = i === 0 ? 22 : 15;
      if (i >= 5) c.numFmt = '#,##0';
    });
    const wd = wb.addWorksheet('Чеки');
    wd.addRow(['Регистратор', '№', 'Дата', 'Магазин', 'Провайдер', 'Лимит', 'Статус', 'Приоритет', 'Ставка', '№ за день', 'Бонус', 'Штраф', 'Ошибка']).font = { bold: true };
    for (const p of m.people)
      for (const d of p.kpi.deals)
        wd.addRow([p.fullName, d.dealNumber, d.ymd, d.storeName, d.providerName, d.withdrawnLimit, STATE_RU[d.state], d.priority, d.baseRate, d.dayIndex ?? '', d.bonus, d.penalty ? -d.penalty : 0, d.errorNote || '']);
    wd.columns.forEach((c, i) => {
      c.width = [22, 8, 12, 22, 18, 14, 13, 10, 10, 10, 12, 12, 30][i] || 12;
      if ([5, 8, 10, 11].includes(i)) c.numFmt = '#,##0';
    });
    const wa = wb.addWorksheet('Корректировки');
    wa.addRow(['Регистратор', 'Сумма', 'Причина', 'Кто', 'Когда']).font = { bold: true };
    for (const p of m.people) for (const a of p.adjustmentsList) wa.addRow([p.fullName, a.amount, a.reason, a.createdByName || '', a.createdAt.toISOString().slice(0, 10)]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="payroll-${m.ym}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  } catch (e) {
    return fail(res, e, "Ish haqini olishda xatolik");
  }
});

export default router;

/** /api/deals/:id/registrator-error — chekda registrator xatosi belgisi */
export const dealErrorRouter = Router();
dealErrorRouter.use(authenticateToken);
dealErrorRouter.patch('/:id/registrator-error', async (req: AuthRequest, res: Response) => {
  try {
    if (!FIN_ROLES.includes(req.user!.role)) return deny(res);
    const on = req.body?.on !== false;
    await setRegistratorError(req.params.id, on, String(req.body?.note || ''), req.user!.id);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, 'Belgilashda xatolik');
  }
});
