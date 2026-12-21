import { prisma } from '../lib/prisma';
import { computeFix } from './fix.service';
import {
  KPI_SETTINGS_DEFAULT,
  KPI_START_YMD,
  computeRegistratorKpi,
  kpiFixByFact,
  type KpiFixBreakdown,
  isKpiSharedLogin,
  kpiSettingsFor,
  monthRangeOf,
  tashkentClock,
  tashkentYmd,
  type KpiDealInput,
  type KpiRateRow,
  type KpiResult,
  type KpiSettingsRow,
} from './calculation.service';

/**
 * Registratorlar ish haqi KPI (egasi TZ, 21.12.2026).
 *   Hisob qoidalari — calculation.service `computeRegistratorKpi`. Bu fayl — baza: stavkalar, sozlamalar, vedomost.
 *   DRAFT oyda summa har safar cheklardan qayta hisoblanadi (moliyachi tasdiqlasa — darhol ko'rinadi);
 *   APPROVED/PAID oyda PayrollLine dagi surat ko'rsatiladi (cheklar o'zgarsa ham summa o'zgarmaydi), tuzatishlar — jonli.
 */
export class PayrollError extends Error {
  constructor(message: string, public status = 400, public code?: string) {
    super(message);
  }
}

export type PayrollStatus = 'DRAFT' | 'APPROVED' | 'PAID';

// Boshlang'ich stavkalar (TZ jadvali), 01.12.2026 dan
const SEED_RATES: { provider?: string; store?: string; label: string; priority: number; rate: number }[] = [
  { provider: 'Birzum', label: 'Birzum', priority: 1, rate: 30_000 },
  { provider: 'Hamroh Nasiya', label: 'Hamroh Nasiya', priority: 2, rate: 27_000 },
  { provider: 'Uzum Bank', label: 'Uzum Bank', priority: 3, rate: 24_000 },
  { provider: 'Trust 1', label: 'Trust', priority: 4, rate: 22_000 },
  { provider: 'Payme', label: 'Payme', priority: 5, rate: 20_000 },
  { provider: 'Imanum', label: 'Imanum', priority: 6, rate: 18_000 },
  { store: 'Alif RB', label: 'Alif RB', priority: 7, rate: 16_000 },
  { label: 'Boshqalar', priority: 8, rate: 12_000 },
];
const SEED_FROM = '2026-12-01';

let seeded = false;
async function ensureSeed() {
  if (seeded) return;
  if ((await prisma.kpiRate.count()) === 0) {
    const [providers, stores] = await Promise.all([
      prisma.provider.findMany({ where: { name: { in: SEED_RATES.map((r) => r.provider).filter(Boolean) as string[] } }, select: { id: true, name: true } }),
      prisma.store.findMany({ where: { name: { in: SEED_RATES.map((r) => r.store).filter(Boolean) as string[] } }, select: { id: true, name: true } }),
    ]);
    const pid = new Map(providers.map((p) => [p.name, p.id]));
    const sid = new Map(stores.map((s) => [s.name, s.id]));
    const rows = SEED_RATES.filter((r) => (!r.provider || pid.has(r.provider)) && (!r.store || sid.has(r.store))).map((r) => ({
      providerId: r.provider ? pid.get(r.provider)! : null,
      storeId: r.store ? sid.get(r.store)! : null,
      label: r.label,
      priority: r.priority,
      rate: r.rate,
      validFrom: SEED_FROM,
    }));
    await prisma.kpiRate.createMany({ data: rows });
  }
  if ((await prisma.kpiSettings.count()) === 0) {
    await prisma.kpiSettings.create({ data: { ...KPI_SETTINGS_DEFAULT } });
  }
  seeded = true;
}

export async function loadRates(): Promise<KpiRateRow[]> {
  await ensureSeed();
  return prisma.kpiRate.findMany({ orderBy: [{ priority: 'asc' }, { validFrom: 'desc' }] });
}
export async function loadSettingsRows(): Promise<(KpiSettingsRow & { id: string; createdAt: Date; createdById: string | null })[]> {
  await ensureSeed();
  return prisma.kpiSettings.findMany({ orderBy: { validFrom: 'desc' } });
}

const lastYmdOf = (ym: string) => tashkentYmd(monthRangeOf(ym).end);

/** Oy registratorlari: REGISTRATURA loginlari (umumiy "registrator" — yo'q); nofaol — faqat shu oy cheki bo'lsa */
async function registratorsFor(userIds?: string[]) {
  const users = await prisma.user.findMany({
    where: { role: 'REGISTRATURA' as any, ...(userIds ? { id: { in: userIds } } : {}) },
    select: { id: true, username: true, fullName: true, isActive: true },
    orderBy: { fullName: 'asc' },
  });
  return users.filter((u) => !isKpiSharedLogin(u.username));
}

async function loadKpiDeals(ym: string, userIds: string[]): Promise<Map<string, KpiDealInput[]>> {
  const { start, end } = monthRangeOf(ym);
  const rows = await prisma.deal.findMany({
    where: { registratorId: { in: userIds }, date: { gte: start, lte: end } },
    select: {
      id: true, dealNumber: true, date: true, createdAt: true, approvedAt: true, approvalStatus: true, registratorId: true,
      providerId: true, storeId: true, withdrawnLimit: true, registratorError: true, registratorErrorNote: true,
      provider: { select: { name: true } }, store: { select: { name: true } },
    },
  });
  const m = new Map<string, KpiDealInput[]>();
  for (const d of rows) {
    const list = m.get(d.registratorId!) || [];
    list.push({
      id: d.id,
      dealNumber: d.dealNumber,
      ymd: tashkentYmd(d.date),
      orderTs: (d.approvedAt || d.createdAt).getTime(),
      approvalStatus: d.approvalStatus,
      providerId: d.providerId,
      providerName: d.provider?.name || '',
      storeId: d.storeId,
      storeName: d.store?.name || '',
      withdrawnLimit: Number(d.withdrawnLimit) || 0,
      registratorError: d.registratorError,
      registratorErrorNote: d.registratorErrorNote,
    });
    m.set(d.registratorId!, list);
  }
  return m;
}

async function adjustmentsFor(ym: string) {
  const rows = await prisma.payrollAdjustment.findMany({ where: { ym }, orderBy: { createdAt: 'asc' } });
  const users = rows.length ? await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdById).filter(Boolean) as string[])] } }, select: { id: true, fullName: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.fullName]));
  return rows.map((r) => ({ ...r, createdByName: r.createdById ? names.get(r.createdById) || null : null }));
}

export interface PayrollPerson {
  userId: string;
  fullName: string;
  kpi: KpiResult;
  adjustmentsList: { id: string; amount: number; reason: string; createdAt: Date; createdByName: string | null }[];
}
export interface PayrollMonth {
  ym: string;
  status: PayrollStatus;
  approvedAt: Date | null;
  paidAt: Date | null;
  frozen: boolean;
  people: PayrollPerson[];
  totals: { fix: number; bonusRaw: number; bonusCapped: number; penalties: number; adjustments: number; total: number; approved: number; pending: number; rejected: number; errors: number; pendingBonus: number };
  byPriority: { priority: number; label: string; deals: number; bonus: number }[];
  daily: { ymd: string; deals: number; bonus: number }[];
}

/** Jonli hisob (DRAFT) — vedomostsiz */
async function liveKpi(ym: string, userIds?: string[]): Promise<{ user: { id: string; fullName: string }; kpi: KpiResult }[]> {
  const [rates, settingsRows, users] = await Promise.all([loadRates(), loadSettingsRows(), registratorsFor(userIds)]);
  const settings = kpiSettingsFor(settingsRows, lastYmdOf(ym));
  const deals = await loadKpiDeals(ym, users.map((u) => u.id));
  const today = tashkentClock().ymd;
  // Fiksa: KPI dan oldingi kunlar — eski qoida (fix.service), KPI kunlari — fakt ishlagan kunlar ("Keldim" bosilgan)
  const fixRows = await computeFix(ym, { onlyWithFix: false });
  const fixByUser = new Map(fixRows.filter((r) => r.userId).map((r) => [r.userId!, r]));
  const fixOf = (uid: string): KpiFixBreakdown => {
    const r = fixByUser.get(uid);
    const workingDays = r?.workingDays || 0;
    const workedDays = r ? r.days.filter((d) => d.ymd >= KPI_START_YMD && !!d.checkIn).length : 0;
    return { legacyFix: r ? r.summary.payable : 0, kpiFix: kpiFixByFact(settings.fixAmount, workingDays, workedDays), workedDays, workingDays, startYmd: KPI_START_YMD };
  };
  return users
    .filter((u) => u.isActive || (deals.get(u.id) || []).length > 0)
    .map((u) => ({
      user: { id: u.id, fullName: u.fullName },
      kpi: computeRegistratorKpi({ deals: deals.get(u.id) || [], rates, settings, todayYmd: today.startsWith(ym) ? today : null, startYmd: KPI_START_YMD, fixBreakdown: fixOf(u.id) }),
    }));
}

export async function payrollMonth(ym: string, onlyUserId?: string): Promise<PayrollMonth> {
  const period = await prisma.payrollPeriod.findUnique({ where: { ym }, include: { lines: true } });
  const status = (period?.status || 'DRAFT') as PayrollStatus;
  const frozen = status !== 'DRAFT' && !!period;
  const adj = await adjustmentsFor(ym);
  const adjOf = (uid: string) => adj.filter((a) => a.userId === uid);
  const sumAdj = (uid: string) => adjOf(uid).reduce((s, a) => s + a.amount, 0);

  let people: PayrollPerson[];
  if (frozen) {
    people = period!.lines
      .filter((l) => !onlyUserId || l.userId === onlyUserId)
      .map((l) => {
        const kpi = l.details as unknown as KpiResult;
        const adjustments = sumAdj(l.userId);
        return {
          userId: l.userId,
          fullName: l.fullName,
          kpi: { ...kpi, adjustments, total: l.fix + l.bonusCapped - l.penalties + adjustments, today: null },
          adjustmentsList: adjOf(l.userId),
        };
      });
  } else {
    const live = await liveKpi(ym, onlyUserId ? [onlyUserId] : undefined);
    people = live.map(({ user, kpi }) => {
      const adjustments = sumAdj(user.id);
      return { userId: user.id, fullName: user.fullName, kpi: { ...kpi, adjustments, total: kpi.total + adjustments }, adjustmentsList: adjOf(user.id) };
    });
  }
  people.sort((a, b) => b.kpi.total - a.kpi.total);

  const sum = (f: (p: PayrollPerson) => number) => people.reduce((s, p) => s + f(p), 0);
  const pMap = new Map<number, { priority: number; label: string; deals: number; bonus: number }>();
  const dMap = new Map<string, { ymd: string; deals: number; bonus: number }>();
  for (const p of people) {
    for (const r of p.kpi.byPriority) {
      const x = pMap.get(r.priority) || { priority: r.priority, label: r.label, deals: 0, bonus: 0 };
      x.deals += r.deals;
      x.bonus += r.bonus;
      pMap.set(r.priority, x);
    }
    for (const r of p.kpi.byDay) {
      const x = dMap.get(r.ymd) || { ymd: r.ymd, deals: 0, bonus: 0 };
      x.deals += r.deals;
      x.bonus += r.bonus;
      dMap.set(r.ymd, x);
    }
  }
  return {
    ym,
    status,
    approvedAt: period?.approvedAt || null,
    paidAt: period?.paidAt || null,
    frozen,
    people,
    totals: {
      fix: sum((p) => p.kpi.fix),
      bonusRaw: sum((p) => p.kpi.bonusRaw),
      bonusCapped: sum((p) => p.kpi.bonusCapped),
      penalties: sum((p) => p.kpi.penalties),
      adjustments: sum((p) => p.kpi.adjustments),
      total: sum((p) => p.kpi.total),
      approved: sum((p) => p.kpi.counts.approved),
      pending: sum((p) => p.kpi.counts.pending),
      rejected: sum((p) => p.kpi.counts.rejected),
      errors: sum((p) => p.kpi.counts.errors),
      pendingBonus: sum((p) => p.kpi.pendingBonus),
    },
    byPriority: [...pMap.values()].sort((a, b) => a.priority - b.priority),
    daily: [...dMap.values()].sort((a, b) => a.ymd.localeCompare(b.ymd)),
  };
}

async function audit(userId: string, entity: string, entityId: string, action: string, oldValues: unknown, newValues: unknown) {
  await prisma.auditLog.create({ data: { userId, entity, entityId, action, oldValues: oldValues as any, newValues: newValues as any } });
}

/** Oyni tasdiqlash: jonli hisob suratga olinadi */
export async function approveMonth(ym: string, userId: string) {
  const existing = await prisma.payrollPeriod.findUnique({ where: { ym } });
  if (existing && existing.status !== 'DRAFT') throw new PayrollError('Oy allaqachon tasdiqlangan', 409, 'ALREADY');
  const live = await liveKpi(ym);
  await prisma.$transaction(async (tx) => {
    const p = await tx.payrollPeriod.upsert({
      where: { ym },
      create: { ym, status: 'APPROVED', approvedById: userId, approvedAt: new Date() },
      update: { status: 'APPROVED', approvedById: userId, approvedAt: new Date() },
    });
    await tx.payrollLine.deleteMany({ where: { periodId: p.id } });
    if (live.length) {
      await tx.payrollLine.createMany({
        data: live.map(({ user, kpi }) => ({
          periodId: p.id,
          userId: user.id,
          fullName: user.fullName,
          fix: kpi.fix,
          dealsCount: kpi.counts.approved,
          bonusRaw: kpi.bonusRaw,
          bonusCapped: kpi.bonusCapped,
          penalties: kpi.penalties,
          details: { ...kpi, today: null } as any,
        })),
      });
    }
  });
  await audit(userId, 'PayrollPeriod', ym, 'APPROVE', { status: existing?.status || 'DRAFT' }, { status: 'APPROVED', lines: live.length, total: live.reduce((s, x) => s + x.kpi.total, 0) });
}

export async function markPaid(ym: string, userId: string) {
  const p = await prisma.payrollPeriod.findUnique({ where: { ym } });
  if (!p || p.status === 'DRAFT') throw new PayrollError('Avval oyni tasdiqlang', 409, 'NOT_APPROVED');
  if (p.status === 'PAID') throw new PayrollError("Allaqachon to'langan", 409, 'ALREADY');
  await prisma.payrollPeriod.update({ where: { ym }, data: { status: 'PAID', paidById: userId, paidAt: new Date() } });
  await audit(userId, 'PayrollPeriod', ym, 'PAID', { status: p.status }, { status: 'PAID' });
}

/** Tasdiqni bekor qilish (faqat ADMIN; to'lanmagan oy) — qayta jonli hisobga qaytadi */
export async function reopenMonth(ym: string, userId: string, reason: string) {
  const p = await prisma.payrollPeriod.findUnique({ where: { ym } });
  if (!p || p.status !== 'APPROVED') throw new PayrollError("Faqat tasdiqlangan (to'lanmagan) oy qayta ochiladi", 409);
  await prisma.$transaction([prisma.payrollLine.deleteMany({ where: { periodId: p.id } }), prisma.payrollPeriod.update({ where: { ym }, data: { status: 'DRAFT', approvedAt: null, approvedById: null } })]);
  await audit(userId, 'PayrollPeriod', ym, 'REOPEN', { status: 'APPROVED' }, { status: 'DRAFT', _reason: reason });
}

export async function addAdjustment(input: { ym: string; userId: string; amount: number; reason: string }, actorId: string) {
  const reason = String(input.reason || '').trim();
  if (reason.length < 5) throw new PayrollError("Sabab majburiy (kamida 5 belgi)", 400, 'REASON');
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount === 0) throw new PayrollError("Summa 0 bo'lmasligi kerak", 400);
  const p = await prisma.payrollPeriod.findUnique({ where: { ym: input.ym } });
  if (p?.status === 'PAID') throw new PayrollError("Oy to'langan — tuzatish qo'shib bo'lmaydi", 409, 'PAID');
  const u = await prisma.user.findFirst({ where: { id: input.userId, role: 'REGISTRATURA' as any }, select: { id: true } });
  if (!u) throw new PayrollError('Registrator topilmadi', 404);
  const row = await prisma.payrollAdjustment.create({ data: { ym: input.ym, userId: input.userId, amount, reason, createdById: actorId } });
  await audit(actorId, 'PayrollAdjustment', row.id, 'CREATE', null, { ym: input.ym, userId: input.userId, amount, reason });
  return row;
}

/** Chekni "registrator xatosi" deb belgilash / olib tashlash (moliyachi, admin) */
export async function setRegistratorError(dealId: string, on: boolean, note: string, actorId: string) {
  const d = await prisma.deal.findUnique({ where: { id: dealId }, select: { id: true, date: true, registratorError: true, registratorErrorNote: true, registratorId: true } });
  if (!d) throw new PayrollError('Chek topilmadi', 404);
  if (on && String(note || '').trim().length < 3) throw new PayrollError('Xato izohi majburiy', 400, 'NOTE');
  const ym = tashkentYmd(d.date).slice(0, 7);
  const p = await prisma.payrollPeriod.findUnique({ where: { ym } });
  if (p && p.status !== 'DRAFT') throw new PayrollError("Oy ish haqi tasdiqlangan — tuzatish orqali o'zgartiring", 409, 'FROZEN');
  const data = on
    ? { registratorError: true, registratorErrorNote: String(note).trim(), registratorErrorAt: new Date(), registratorErrorById: actorId }
    : { registratorError: false, registratorErrorNote: null, registratorErrorAt: null, registratorErrorById: null };
  await prisma.deal.update({ where: { id: dealId }, data });
  await audit(actorId, 'Deal', dealId, 'REGISTRATOR_ERROR', { registratorError: d.registratorError, note: d.registratorErrorNote }, { registratorError: on, note: on ? data.registratorErrorNote : null });
}

/** Stavka: yangi versiya (validFrom). Shu kalitning ochiq versiyasi validFrom − 1 kun bilan yopiladi */
export async function putRate(input: { providerId?: string | null; storeId?: string | null; priority: number; rate: number; validFrom: string; label?: string }, actorId: string) {
  const providerId = input.providerId || null;
  const storeId = providerId ? null : input.storeId || null;
  const priority = Math.round(Number(input.priority));
  const rate = Math.round(Number(input.rate));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.validFrom))) throw new PayrollError('Sana noto\'g\'ri', 400);
  if (!(priority >= 1 && priority <= 20)) throw new PayrollError("Ustuvorlik 1–20", 400);
  if (!(rate >= 0 && rate <= 10_000_000)) throw new PayrollError("Stavka noto'g'ri", 400);
  let label = String(input.label || '').trim();
  if (!label) {
    if (providerId) label = (await prisma.provider.findUnique({ where: { id: providerId }, select: { name: true } }))?.name || '';
    else if (storeId) label = (await prisma.store.findUnique({ where: { id: storeId }, select: { name: true } }))?.name || '';
    else label = 'Boshqalar';
  }
  if (!label) throw new PayrollError('Provayder yoki do\'kon topilmadi', 404);
  await ensureSeed();
  const same = await prisma.kpiRate.findMany({ where: { providerId, storeId, OR: [{ validTo: null }, { validTo: { gte: input.validFrom } }] } });
  const dayBefore = tashkentYmd(new Date(new Date(`${input.validFrom}T12:00:00+05:00`).getTime() - 86_400_000));
  const row = await prisma.$transaction(async (tx) => {
    for (const r of same) {
      if (r.validFrom >= input.validFrom) await tx.kpiRate.delete({ where: { id: r.id } }); // shu sanadan keyingi versiya — almashtiriladi
      else await tx.kpiRate.update({ where: { id: r.id }, data: { validTo: dayBefore } });
    }
    return tx.kpiRate.create({ data: { providerId, storeId, label, priority, rate, validFrom: input.validFrom, createdById: actorId } });
  });
  await audit(actorId, 'KpiRate', row.id, 'UPDATE', same.map((r) => ({ label: r.label, priority: r.priority, rate: r.rate, validFrom: r.validFrom, validTo: r.validTo })), { label, priority, rate, validFrom: input.validFrom });
  return row;
}

/** Stavkani to'xtatish (shu sanadan keyin "boshqalar" stavkasi qo'llanadi) */
export async function endRate(id: string, validTo: string, actorId: string) {
  const r = await prisma.kpiRate.findUnique({ where: { id } });
  if (!r) throw new PayrollError('Stavka topilmadi', 404);
  if (!r.providerId && !r.storeId) throw new PayrollError("Standart stavkani to'xtatib bo'lmaydi — yangi qiymat kiriting", 400);
  await prisma.kpiRate.update({ where: { id }, data: { validTo } });
  await audit(actorId, 'KpiRate', id, 'END', { validTo: r.validTo }, { validTo });
}

export async function putSettings(input: Partial<KpiSettingsRow> & { validFrom: string }, actorId: string) {
  const prev = (await loadSettingsRows())[0] || KPI_SETTINGS_DEFAULT;
  const n = (v: unknown, d: number) => (v === undefined || v === null || v === '' ? d : Math.round(Number(v)));
  const next: KpiSettingsRow = {
    fixAmount: n(input.fixAmount, prev.fixAmount),
    bonusCap: n(input.bonusCap, prev.bonusCap),
    dailyThreshold: n(input.dailyThreshold, prev.dailyThreshold),
    dailyMaxPriority: n(input.dailyMaxPriority, prev.dailyMaxPriority),
    dailyMinus: n(input.dailyMinus, prev.dailyMinus),
    dailyPlus: n(input.dailyPlus, prev.dailyPlus),
    validFrom: String(input.validFrom || ''),
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.validFrom)) throw new PayrollError("Sana noto'g'ri", 400);
  if (Object.entries(next).some(([k, v]) => k !== 'validFrom' && (!Number.isFinite(v as number) || (v as number) < 0))) throw new PayrollError("Qiymatlar noto'g'ri", 400);
  await prisma.kpiSettings.deleteMany({ where: { validFrom: next.validFrom } });
  const row = await prisma.kpiSettings.create({ data: { ...next, createdById: actorId } });
  await audit(actorId, 'KpiSettings', row.id, 'UPDATE', prev, next);
  return row;
}

/** Bosh dashbord uchun qisqa ko'rsatkichlar */
export async function payrollBrief(ym: string) {
  const m = await payrollMonth(ym);
  return { ym, status: m.status, totals: m.totals, people: m.people.map((p) => ({ userId: p.userId, fullName: p.fullName, total: p.kpi.total, bonusCapped: p.kpi.bonusCapped, bonusCap: p.kpi.settings.bonusCap, approved: p.kpi.counts.approved, errors: p.kpi.counts.errors })) };
}
