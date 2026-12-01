/**
 * Ilovalar qarzdorligi (egasi, 01.12.2026): Payme, Uzum, Birzum, Hamroh, Open orqali urilgan cheklarning yechilgan
 * limiti — har bir ilova bo'yicha ALOHIDA (summalar bir-biriga qo'shilmaydi). Faqat o'qiydi.
 *   GET /api/app-debts?startDate&endDate — tasdiqlangan cheklar; tasdiq kutayotganlari alohida sanaladi
 */
import { Router, Response } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken, requireRoles } from '../middleware/auth.middleware';
import { APP_PROVIDERS, appProviderOf, summarizeAppDebts, tashkentDayRange } from '../services/calculation.service';

const router = Router();
const VIEW_ROLES: Role[] = [Role.ADMIN, Role.CFO, Role.MANAGER, Role.COO, Role.VIEWER];
const YMD = /^\d{4}-\d{2}-\d{2}$/;

router.get('/', authenticateToken, requireRoles(VIEW_ROLES), async (req: AuthRequest, res: Response) => {
  try {
    const { startDate, endDate } = req.query as Record<string, string | undefined>;
    for (const v of [startDate, endDate]) {
      if (v && !YMD.test(v)) return res.status(400).json({ error: "Sana YYYY-MM-DD ko'rinishida bo'lishi kerak" });
    }
    const date: { gte?: Date; lte?: Date } = {};
    const range = tashkentDayRange(startDate, endDate);
    if (range.start) date.gte = range.start;
    if (range.end) date.lte = range.end;

    // Nomi ilovaga o'xshash provayderlar (aniq moslik appProviderOf bilan tekshiriladi)
    const providers = (await prisma.provider.findMany({ select: { id: true, name: true } })).filter((p) => appProviderOf(p.name));
    const deals = providers.length
      ? await prisma.deal.findMany({
          where: {
            providerId: { in: providers.map((p) => p.id) },
            approvalStatus: { in: ['APPROVED', 'PENDING_APPROVAL'] },
            ...(startDate || endDate ? { date } : {}),
          },
          orderBy: [{ date: 'desc' }, { dealNumber: 'desc' }],
          select: {
            id: true, dealNumber: true, date: true, customerName: true, contractNumber: true, approvalStatus: true,
            customerLimit: true, withdrawnLimit: true, calculatedAmount: true, productName: true,
            provider: { select: { name: true } }, store: { select: { name: true } }, agency: { select: { name: true } },
          },
        })
      : [];

    const rows = deals.map((d) => ({
      id: d.id,
      dealNumber: d.dealNumber,
      date: d.date,
      app: appProviderOf(d.provider?.name)!,
      customerName: d.customerName,
      contractNumber: d.contractNumber,
      storeName: d.store?.name || null,
      agencyName: d.agency?.name || null,
      productName: d.productName,
      approved: d.approvalStatus === 'APPROVED',
      customerLimit: Number(d.customerLimit) || 0,
      withdrawnLimit: Number(d.withdrawnLimit) || 0,
      calculatedAmount: Number(d.calculatedAmount) || 0,
    }));
    const approved = rows.filter((r) => r.approved);
    const pending = summarizeAppDebts(rows.filter((r) => !r.approved).map((r) => ({ providerName: r.app, withdrawnLimit: r.withdrawnLimit })));
    const apps = summarizeAppDebts(approved.map((r) => ({ providerName: r.app, withdrawnLimit: r.withdrawnLimit }))).map((a) => {
      const p = pending.find((x) => x.app === a.app)!;
      return { ...a, pendingCount: p.count, pendingLimit: p.withdrawnLimit, inDirectory: providers.some((x) => appProviderOf(x.name) === a.app) };
    });
    return res.json({ apps, deals: rows, appNames: APP_PROVIDERS });
  } catch (error: any) {
    console.error('app-debts xatosi:', error?.message || error);
    return res.status(500).json({ error: "Ilovalar qarzdorligini yuklashda xatolik" });
  }
});

export default router;
