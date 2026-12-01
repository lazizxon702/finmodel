/**
 * Ilovalar qarzdorligi (egasi, 01.12.2026): Payme, Uzum, Birzum, Hamroh, Open orqali urilgan cheklarning yechilgan
 * limiti — har bir ilova bo'yicha ALOHIDA (summalar bir-biriga qo'shilmaydi).
 *   GET  /api/app-debts?startDate&endDate — davr aylanmasi (limit, to'langan) + qarz qoldig'i (APP_DEBT_START_YMD dan beri jami)
 *   POST /api/app-debts/:app/payment     — ilova bergan pul: kassaga KIRIM ("Ilovadan tushum") va shu ilova qarzidan ayriladi
 * To'lov alohida jadvalda emas — DDS yozuvining o'zi (kategoriya "Ilovadan tushum", manba = ilova nomi); DDS'dan
 * o'chirilsa qarz qaytadi.
 */
import { Router, Response } from 'express';
import { Role, TransactionType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken, requireRoles } from '../middleware/auth.middleware';
import {
  APP_DEBT_START_YMD,
  APP_PAYMENT_CATEGORY,
  APP_PROVIDERS,
  appDebtBalance,
  appProviderOf,
  summarizeAppDebts,
  tashkentDayRange,
} from '../services/calculation.service';
import { LedgerError, createDds, getAccountBalances } from '../services/ledger.service';

const router = Router();
const VIEW_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.MANAGER, Role.COO, Role.VIEWER];
const PAY_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.MANAGER, Role.CASHIER];
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (v: number) => Math.round(v * 100) / 100;

router.get('/', authenticateToken, requireRoles(VIEW_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const { startDate, endDate } = req.query as Record<string, string | undefined>;
    for (const v of [startDate, endDate]) {
      if (v && !YMD.test(v)) return res.status(400).json({ error: "Sana YYYY-MM-DD ko'rinishida bo'lishi kerak" });
    }
    const range = tashkentDayRange(startDate, endDate);
    const inRange = (d: Date) => (!range.start || d >= range.start) && (!range.end || d <= range.end);
    const debtStart = tashkentDayRange(APP_DEBT_START_YMD).start!;

    // Nomi ilovaga mos provayderlar (aniq moslik — appProviderOf)
    const providers = (await prisma.provider.findMany({ select: { id: true, name: true } })).filter((p) => appProviderOf(p.name));
    const [deals, payments] = await Promise.all([
      providers.length
        ? prisma.deal.findMany({
            where: { providerId: { in: providers.map((p) => p.id) }, approvalStatus: { in: ['APPROVED', 'PENDING_APPROVAL'] } },
            orderBy: [{ date: 'desc' }, { dealNumber: 'desc' }],
            select: {
              id: true, dealNumber: true, date: true, customerName: true, contractNumber: true, approvalStatus: true,
              withdrawnLimit: true, calculatedAmount: true,
              provider: { select: { name: true } }, store: { select: { name: true } }, agency: { select: { name: true } },
            },
          })
        : Promise.resolve([]),
      prisma.ddsTransaction.findMany({
        where: { type: TransactionType.INCOME, categoryName: { equals: APP_PAYMENT_CATEGORY, mode: 'insensitive' }, amount: { gt: 0 } },
        orderBy: { dateTime: 'desc' },
        select: { id: true, txNumber: true, dateTime: true, amount: true, account: true, sourcePerson: true, description: true },
      }),
    ]);

    const allDeals = deals.map((d) => ({
      id: d.id,
      dealNumber: d.dealNumber,
      date: d.date,
      app: appProviderOf(d.provider?.name)!,
      customerName: d.customerName,
      contractNumber: d.contractNumber,
      storeName: d.store?.name || null,
      agencyName: d.agency?.name || null,
      approved: d.approvalStatus === 'APPROVED',
      withdrawnLimit: Number(d.withdrawnLimit) || 0,
      calculatedAmount: Number(d.calculatedAmount) || 0,
    }));
    const allPayments = payments
      .map((p) => ({ id: p.id, txNumber: p.txNumber, date: p.dateTime, app: appProviderOf(p.sourcePerson), amount: Number(p.amount) || 0, account: p.account, description: p.description }))
      .filter((p): p is typeof p & { app: string } => !!p.app);

    const periodDeals = allDeals.filter((d) => inRange(d.date));
    const periodPayments = allPayments.filter((p) => inRange(p.date));
    const approved = summarizeAppDebts(periodDeals.filter((d) => d.approved).map((d) => ({ providerName: d.app, withdrawnLimit: d.withdrawnLimit })));
    const pending = summarizeAppDebts(periodDeals.filter((d) => !d.approved).map((d) => ({ providerName: d.app, withdrawnLimit: d.withdrawnLimit })));

    const apps = approved.map((a) => {
      const p = pending.find((x) => x.app === a.app)!;
      // Qarz qoldig'i davr filtriga bog'liq emas: boshlanish sanasidan beri hamma tasdiqlangan limit − hamma to'lov
      const bal = appDebtBalance(
        allDeals.filter((d) => d.app === a.app && d.approved && d.date >= debtStart).map((d) => d.withdrawnLimit),
        allPayments.filter((x) => x.app === a.app && x.date >= debtStart).map((x) => x.amount)
      );
      return {
        ...a,
        paid: r2(periodPayments.filter((x) => x.app === a.app).reduce((s, x) => s + x.amount, 0)),
        pendingCount: p.count,
        pendingLimit: p.withdrawnLimit,
        ...bal,
        inDirectory: providers.some((x) => appProviderOf(x.name) === a.app),
      };
    });
    return res.json({ apps, deals: periodDeals, payments: periodPayments, appNames: APP_PROVIDERS, debtStart: APP_DEBT_START_YMD, canPay: PAY_ROLES.includes(req.user!.role as Role) });
  } catch (error: any) {
    console.error('app-debts xatosi:', error?.message || error);
    return res.status(500).json({ error: 'Ilovalar qarzdorligini yuklashda xatolik' });
  }
});

router.post('/:app/payment', authenticateToken, requireRoles(PAY_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const app = appProviderOf(req.params.app);
    if (!app) return res.status(400).json({ error: "Bunday ilova yo'q" });
    const amount = Number(String(req.body?.amount ?? '').replace(/\s/g, '').replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: "Summa 0 dan katta son bo'lishi kerak" });
    const ymd = String(req.body?.date ?? '').trim();
    if (ymd && !YMD.test(ymd)) return res.status(400).json({ error: "Sana YYYY-MM-DD ko'rinishida bo'lishi kerak" });
    const note = String(req.body?.description ?? '').trim();
    const tx = await createDds({
      // Bugungi kun — hozirgi vaqt bilan; orqa sana — kun o'rtasi (Toshkent)
      dateTime: ymd ? new Date(`${ymd}T12:00:00+05:00`) : new Date(),
      type: 'INCOME',
      account: String(req.body?.account ?? 'CASH'),
      categoryName: APP_PAYMENT_CATEGORY,
      sourcePerson: app,
      amount,
      description: note ? `${app} to'lovi — ${note}` : `${app} to'lovi (ilova qarzi qaytarilishi)`,
      createdById: req.user!.id,
      actor: { role: req.user!.role, reason: String(req.body?.periodReason ?? req.body?.lateReason ?? '').trim() || undefined },
    });
    return res.status(201).json({ id: tx.id, txNumber: tx.txNumber, app, amount, balances: await getAccountBalances() });
  } catch (error: any) {
    if (error instanceof LedgerError) return res.status(error.status || 400).json({ error: error.message, code: (error as any).code });
    console.error('app-debts to\'lov xatosi:', error?.message || error);
    return res.status(500).json({ error: "Ilova to'lovini yozishda xatolik" });
  }
});

export default router;
