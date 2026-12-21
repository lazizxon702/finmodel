import { prisma } from '../lib/prisma';
import {
  calcOperatorShares,
  isAdSuccessDeal,
  isKpiSharedLogin,
  isTieredMonth,
  monthRangeOf,
  operatorShareRuleFor,
  operatorTierPct,
  tashkentClock,
  tashkentYmd,
} from './calculation.service';
import { computeFix, type FixEmployeeRow } from './fix.service';
import { buildAdReport } from './metaReport.service';
import { payrollMonth } from './payroll.service';
import { loadOrg, visibleEmployeeIds } from './staff.service';

/**
 * Samaradorlik dashbordlari (egasi, 16.12.2026):
 *   • shaxsiy — har operator va registrator: natijalar, yo'qotishlar, yutuqlar, fiksa/jarimalar;
 *   • umumiy — cheklar samaradorligi va ishlanishi (top mezonlar).
 * Faqat o'qiydi. Davr — oy (YYYY-MM).
 *   Operator cheklari: Deal.agentId = operator logini bog'langan Agent yozuvi (User.agentId).
 *   Registrator cheklari: Deal.registratorId = login (yoki registrator o'zi kiritgan chek).
 */
export type PersonKind = 'OPERATOR' | 'REGISTRATOR';

const STALE_DAYS = 3;
const round = (n: number) => Math.round(n);
const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? round1((a / b) * 100) : null);

interface DealRow {
  id: string;
  dealNumber: number;
  date: Date;
  createdAt: Date;
  approvedAt: Date | null;
  status: string;
  approvalStatus: string;
  withdrawnLimit: number;
  profit: number;
  agentAmount: number;
  discountPct: number;
  storeName: string;
  providerName: string;
  agentId: string | null;
  registratorId: string | null;
  createdById: string | null;
  rejectReason: string | null;
}

export interface PersonStats {
  userId: string;
  employeeId: string | null;
  fullName: string;
  kind: PersonKind;
  team: string | null;
  deals: number;
  approved: number;
  pending: number;
  rejected: number;
  success: number;
  withdrawn: number;
  successSum: number;
  profit: number;
  agentAmount: number;
  avgDiscount: number | null;
  avgApproveHours: number | null;
  stale: number;
  fixedByAdmin: number;
  approvalRate: number | null;
  successRate: number | null;
  meta: { spendUzs: number; conversations: number; costPerConversation: number | null; conv: number | null; costPerSuccess: number | null } | null;
  fix: FixEmployeeRow['summary'] | null;
  salary: Salary | null;
  /** Registrator KPI ish haqi (TZ 21.12.2026) — butun oy bo'yicha */
  kpi: RegKpiBrief | null;
  bestDay: { ymd: string; deals: number } | null;
  recordDeal: { dealNumber: number; withdrawn: number } | null;
  onTimeStreak: number;
  daily: { ymd: string; deals: number; success: number; withdrawn: number }[];
  rejectedList: { dealNumber: number; reason: string | null; ymd: string }[];
  staleList: { dealNumber: number; ymd: string; status: string }[];
}

/**
 * Oylik ish haqi (egasi, 16.12.2026: "operatorlarga zp ko'rinsin — fiksa + har chekdan"):
 *   fiksa (jarimalardan keyin) + har tasdiqlangan chekdan operator ulushi (OPERATOR_SHARE_RULES).
 *   Jahongir (dekabrdan): oylik tasdiqlangan limitga qarab 0.5 / 0.7 / 1% — butun oy cheklariga bir xil foiz.
 *   Tasdiq kutayotgan cheklar — "kutilmoqda" (jamiga kirmaydi). Registratorga — faqat fiksa.
 */
export interface RegKpiBrief {
  status: string;
  fix: number;
  bonusRaw: number;
  bonusCapped: number;
  bonusCap: number;
  capLeft: number;
  penalties: number;
  adjustments: number;
  total: number;
  pendingBonus: number;
  approved: number;
  pending: number;
  rejected: number;
  errors: number;
  aboveThreshold: number;
  today: { ymd: string; topDeals: number; threshold: number; leftToBoost: number } | null;
  byPriority: { priority: number; label: string; deals: number; rate: number; bonus: number }[];
  byDay: { ymd: string; deals: number; topDeals: number; bonus: number; penalty: number }[];
  fixBreakdown: { legacyFix: number; kpiFix: number; workedDays: number; workingDays: number; startYmd: string } | null;
}

export interface Salary {
  fixMonthly: number;
  fixAccrued: number;
  fixEarnedDays: number;
  fixWorkingDays: number;
  fixPenalty: number;
  fixPayable: number;
  sharePct: number | null;
  shareTotal: number;
  sharePending: number;
  total: number;
  deals: { dealNumber: number; ymd: string; withdrawn: number; share: number; approved: boolean }[];
}

function salaryOf(kind: PersonKind, agencyName: string | null, list: DealRow[], fix: FixEmployeeRow['summary'] | null, ym: string, monthList: DealRow[] = list): Salary | null {
  const rule = kind === 'OPERATOR' ? operatorShareRuleFor(agencyName) : null;
  if (!fix && !rule) return null;
  const live = list.filter((d) => d.approvalStatus !== 'REJECTED');
  const approved = live.filter((d) => d.approvalStatus === 'APPROVED');
  const shares = new Map<string, number>();
  let sharePct: number | null = null;
  if (rule && isTieredMonth(rule, ym)) {
    // Pog'ona foizi butun oy limitidan (qoida), ulush — tanlangan kunlar cheklaridan
    const monthLimit = monthList.filter((d) => d.approvalStatus === 'APPROVED').reduce((s, d) => s + d.withdrawnLimit, 0);
    sharePct = operatorTierPct(rule, monthLimit);
    for (const d of live) shares.set(d.id, (d.withdrawnLimit * sharePct) / 100);
  } else if (rule) {
    sharePct = rule.basePct;
    const m = calcOperatorShares(live.map((d) => ({ id: d.id, date: d.date, withdrawnLimit: d.withdrawnLimit, agentAmount: d.agentAmount })), rule);
    for (const [id, v] of m) shares.set(id, v);
  }
  const deals = live
    .map((d) => ({ dealNumber: d.dealNumber, ymd: tashkentYmd(d.date), withdrawn: round(d.withdrawnLimit), share: round(shares.get(d.id) || 0), approved: d.approvalStatus === 'APPROVED' }))
    .sort((a, b) => a.ymd.localeCompare(b.ymd) || a.dealNumber - b.dealNumber);
  const shareTotal = deals.filter((d) => d.approved).reduce((s, d) => s + d.share, 0);
  const sharePending = deals.filter((d) => !d.approved).reduce((s, d) => s + d.share, 0);
  const fixPayable = fix ? fix.payable : 0;
  return {
    fixMonthly: fix?.monthlyFix || 0,
    fixAccrued: fix?.accrued || 0,
    fixEarnedDays: fix?.earnedDays || 0,
    fixWorkingDays: fix?.workingDays || 0,
    fixPenalty: fix?.penalty || 0,
    fixPayable,
    sharePct,
    shareTotal,
    sharePending,
    total: fixPayable + shareTotal,
    deals: rule ? deals : [],
  };
}

/** Registrator ish haqi = KPI: fiksa + bonus (chegarali) − jarimalar + tuzatishlar */
function kpiSalary(k: RegKpiBrief): Salary {
  return {
    fixMonthly: k.fix, fixAccrued: k.fix, fixEarnedDays: 0, fixWorkingDays: 0, fixPenalty: 0, fixPayable: k.fix,
    sharePct: null, shareTotal: k.bonusCapped - k.penalties + k.adjustments, sharePending: k.pendingBonus, total: k.total, deals: [],
  };
}

async function loadDeals(start: Date, end: Date): Promise<DealRow[]> {
  const rows = await prisma.deal.findMany({
    where: { date: { gte: start, lte: end } },
    select: {
      id: true, dealNumber: true, date: true, createdAt: true, approvedAt: true, status: true, approvalStatus: true,
      withdrawnLimit: true, profit: true, agentAmount: true, purchaseDiscountPct: true, agentId: true, registratorId: true,
      createdById: true, rejectReason: true, store: { select: { name: true } }, provider: { select: { name: true } },
    },
  });
  return rows.map((d) => ({
    id: d.id, dealNumber: d.dealNumber, date: d.date, createdAt: d.createdAt, approvedAt: d.approvedAt, status: d.status,
    approvalStatus: d.approvalStatus, withdrawnLimit: Number(d.withdrawnLimit) || 0, profit: Number(d.profit) || 0,
    agentAmount: Number(d.agentAmount) || 0, discountPct: Number(d.purchaseDiscountPct) || 0, storeName: d.store?.name || '',
    providerName: d.provider?.name || '', agentId: d.agentId, registratorId: d.registratorId, createdById: d.createdById, rejectReason: d.rejectReason,
  }));
}

const success = (d: DealRow) => isAdSuccessDeal({ approvalStatus: d.approvalStatus, status: d.status, providerName: d.providerName, storeName: d.storeName });
// Tovar 3 kundan ortiq kutilmoqda (pul do'konlari — Rebus/Iman — tasdiq bilan muvaffaqiyatli, ular kirmaydi)
const isStale = (d: DealRow, now: number) =>
  d.approvalStatus !== 'REJECTED' && !success(d) && ['PENDING', 'NEED_TO_BUY'].includes(d.status) && now - d.date.getTime() > STALE_DAYS * 86_400_000;

function statsOf(list: DealRow[], fixedIds: Set<string>) {
  const now = Date.now();
  const live = list.filter((d) => d.approvalStatus !== 'REJECTED');
  const approved = list.filter((d) => d.approvalStatus === 'APPROVED');
  const succ = list.filter(success);
  const appr = approved.filter((d) => d.approvedAt).map((d) => (d.approvedAt!.getTime() - d.createdAt.getTime()) / 3_600_000).filter((h) => h >= 0);
  const byDay = new Map<string, { deals: number; success: number; withdrawn: number }>();
  for (const d of live) {
    const k = tashkentYmd(d.date);
    const b = byDay.get(k) || { deals: 0, success: 0, withdrawn: 0 };
    b.deals++;
    b.withdrawn += d.withdrawnLimit;
    if (success(d)) b.success++;
    byDay.set(k, b);
  }
  const daily = [...byDay.entries()].map(([ymd, v]) => ({ ymd, ...v })).sort((a, b) => a.ymd.localeCompare(b.ymd));
  const best = daily.reduce<{ ymd: string; deals: number } | null>((m, d) => (!m || d.deals > m.deals ? { ymd: d.ymd, deals: d.deals } : m), null);
  const rec = live.reduce<DealRow | null>((m, d) => (!m || d.withdrawnLimit > m.withdrawnLimit ? d : m), null);
  return {
    deals: list.length,
    approved: approved.length,
    pending: list.filter((d) => d.approvalStatus === 'PENDING_APPROVAL').length,
    rejected: list.filter((d) => d.approvalStatus === 'REJECTED').length,
    success: succ.length,
    withdrawn: round(live.reduce((s, d) => s + d.withdrawnLimit, 0)),
    successSum: round(succ.reduce((s, d) => s + d.withdrawnLimit, 0)),
    profit: round(approved.reduce((s, d) => s + d.profit, 0)),
    agentAmount: round(approved.reduce((s, d) => s + d.agentAmount, 0)),
    avgDiscount: live.length ? round1(live.reduce((s, d) => s + d.discountPct, 0) / live.length) : null,
    avgApproveHours: appr.length ? round1(appr.reduce((s, h) => s + h, 0) / appr.length) : null,
    stale: live.filter((d) => isStale(d, now)).length,
    fixedByAdmin: list.filter((d) => fixedIds.has(d.id)).length,
    approvalRate: pct(approved.length, list.length),
    successRate: pct(succ.length, live.length),
    daily,
    bestDay: best,
    recordDeal: rec ? { dealNumber: rec.dealNumber, withdrawn: round(rec.withdrawnLimit) } : null,
    rejectedList: list.filter((d) => d.approvalStatus === 'REJECTED').map((d) => ({ dealNumber: d.dealNumber, reason: d.rejectReason, ymd: tashkentYmd(d.date) })),
    staleList: live.filter((d) => isStale(d, now)).map((d) => ({ dealNumber: d.dealNumber, ymd: tashkentYmd(d.date), status: d.status })),
  };
}

/** Ketma-ket "o'z vaqtida" kunlar (bugundan orqaga; dam olish/ruxsat kunlari zanjirni uzmaydi) */
function onTimeStreak(fix: FixEmployeeRow | undefined): number {
  if (!fix) return 0;
  let n = 0;
  for (const d of [...fix.days].reverse()) {
    if (['FUTURE', 'PENDING', 'OFF', 'EXCUSED'].includes(d.kind)) continue;
    if (d.kind === 'OK' || d.kind === 'NO_CHECKOUT') n++;
    else break;
  }
  return n;
}

/** Hamma operator va registratorlarning oy natijalari (dashbordlar shundan quriladi) */
/** Davr: oy (ym) va ixtiyoriy sanalar shu oy ichida (YYYY-MM-DD) */
export interface PerfPeriod {
  ym: string;
  from: string;
  to: string;
}
export function wholeMonth(ym: string): PerfPeriod {
  const { end } = monthRangeOf(ym);
  return { ym, from: `${ym}-01`, to: tashkentYmd(end) };
}
const asPeriod = (p: string | PerfPeriod): PerfPeriod => (typeof p === 'string' ? wholeMonth(p) : p);

export async function buildPeople(period: string | PerfPeriod): Promise<{ people: PersonStats[]; deals: DealRow[]; fixedIds: Set<string>; fixRows: FixEmployeeRow[] }> {
  const P = asPeriod(period);
  const ym = P.ym;
  const { start, end } = monthRangeOf(ym);
  const inP = (d: DealRow) => { const k = tashkentYmd(d.date); return k >= P.from && k <= P.to; };
  const [monthDeals, users, employees, fixRows] = await Promise.all([
    loadDeals(start, end),
    prisma.user.findMany({
      where: { role: { in: ['OPERATOR', 'REGISTRATURA'] as any } },
      select: { id: true, fullName: true, role: true, isActive: true, agentId: true, agentRecord: { select: { agency: { select: { name: true } } } } },
    }),
    prisma.employee.findMany({ where: { userId: { not: null } }, select: { id: true, userId: true, fullName: true, department: true, isActive: true } }),
    computeFix(ym, { onlyWithFix: false, from: P.from, to: P.to }),
  ]);
  const deals = monthDeals.filter(inP);
  const ids = deals.map((d) => d.id);
  const logs = ids.length
    ? await prisma.auditLog.findMany({ where: { entity: 'Deal', entityId: { in: ids }, action: 'UPDATE' }, select: { entityId: true, newValues: true } })
    : [];
  const fixedIds = new Set(logs.filter((l) => (l.newValues as any)?._inputError === true).map((l) => l.entityId));

  // Meta (faqat reklama ulangan operatorlar)
  let metaRows = new Map<string, any>();
  try {
    const today = tashkentClock().ymd;
    const rep: any = await buildAdReport({ from: P.from, to: P.to > today ? today : P.to } as any, { all: true, pii: false, manage: false } as any, { skipSync: true });
    metaRows = new Map((rep.rows || []).filter((r: any) => r.agentId).map((r: any) => [r.agentId, r]));
  } catch {
    /* Meta ma'lumoti bo'lmasa dashbord baribir ishlaydi */
  }

  // Registratorlar KPI ish haqi (oy bo'yicha)
  const kpiByUser = new Map<string, RegKpiBrief>();
  if (users.some((u) => u.role === 'REGISTRATURA')) {
    try {
      const pm = await payrollMonth(ym);
      for (const p of pm.people) {
        const k = p.kpi;
        kpiByUser.set(p.userId, {
          status: pm.status, fix: k.fix, bonusRaw: k.bonusRaw, bonusCapped: k.bonusCapped, bonusCap: k.settings.bonusCap, capLeft: k.capLeft,
          penalties: k.penalties, adjustments: k.adjustments, total: k.total, pendingBonus: k.pendingBonus, ...k.counts,
          today: k.today, byPriority: k.byPriority, byDay: k.byDay, fixBreakdown: k.fixBreakdown || null,
        });
      }
    } catch (e) {
      console.error('KPI (performance)', e);
    }
  }

  const empByUser = new Map(employees.map((e) => [e.userId!, e]));
  const fixByEmp = new Map(fixRows.map((f) => [f.employeeId, f]));
  const people: PersonStats[] = [];
  for (const u of users) {
    const kind: PersonKind = u.role === 'REGISTRATURA' ? 'REGISTRATOR' : 'OPERATOR';
    const emp = empByUser.get(u.id);
    const mine = (all: DealRow[]) =>
      kind === 'REGISTRATOR'
        ? all.filter((d) => d.registratorId === u.id || (!d.registratorId && d.createdById === u.id))
        : u.agentId
          ? all.filter((d) => d.agentId === u.agentId)
          : [];
    const list = mine(deals);
    if (!u.isActive && !list.length) continue;
    if (kind === 'OPERATOR' && !emp && !list.length) continue;
    const s = statsOf(list, fixedIds);
    const fix = emp ? fixByEmp.get(emp.id) : undefined;
    const m = u.agentId ? metaRows.get(u.agentId) : null;
    const spend = m ? Number(m.counts?.spend) || 0 : 0;
    const conversations = m ? Number(m.counts?.metaLeads) || 0 : 0;
    people.push({
      userId: u.id,
      employeeId: emp?.id || null,
      fullName: emp?.fullName || u.fullName,
      kind,
      team: kind === 'REGISTRATOR' ? 'Registratura' : emp?.department || u.agentRecord?.agency?.name || null,
      ...s,
      meta: m && (spend > 0 || conversations > 0)
        ? {
            spendUzs: round(spend),
            conversations,
            costPerConversation: conversations ? round(spend / conversations) : null,
            conv: pct(s.deals - s.rejected, conversations),
            costPerSuccess: s.success ? round(spend / s.success) : null,
          }
        : null,
      fix: fix && fix.monthlyFix > 0 ? fix.summary : null,
      kpi: kind === 'REGISTRATOR' ? kpiByUser.get(u.id) || null : null,
      salary: kind === 'REGISTRATOR' && kpiByUser.has(u.id)
        ? kpiSalary(kpiByUser.get(u.id)!)
        : salaryOf(kind, u.agentRecord?.agency?.name || null, list, fix && fix.monthlyFix > 0 ? fix.summary : null, ym, mine(monthDeals)),
      onTimeStreak: onTimeStreak(fix),
    });
  }
  return { people, deals, fixedIds, fixRows };
}

/** Peers ichidagi o'rin (1 — eng yaxshi) */
function rankOf(people: PersonStats[], me: PersonStats, key: (p: PersonStats) => number) {
  const peers = people.filter((p) => p.kind === me.kind && (p.kind === 'REGISTRATOR' || p.team === me.team) && (p.deals > 0 || p.userId === me.userId));
  const sorted = [...peers].sort((a, b) => key(b) - key(a));
  return { place: sorted.findIndex((p) => p.userId === me.userId) + 1, of: sorted.length };
}

/** Shaxsiy dashbord */
export async function personalDashboard(period: string | PerfPeriod, userId: string) {
  const P = asPeriod(period);
  const ym = P.ym;
  const { people, fixRows } = await buildPeople(P);
  const me = people.find((p) => p.userId === userId);
  if (!me) return null;
  const fixRow = me.employeeId ? fixRows.find((f) => f.employeeId === me.employeeId) : undefined;
  const achievements: { key: string; title: string; detail: string }[] = [];
  const rankSum = rankOf(people, me, (p) => p.withdrawn);
  const rankDeals = rankOf(people, me, (p) => p.deals - p.rejected);
  if (rankSum.place === 1 && me.withdrawn > 0) achievements.push({ key: 'top_sum', title: 'Lider: yechilgan limit', detail: `${rankSum.of} kishi ichida 1-o'rin` });
  if (rankDeals.place === 1 && me.deals > 0) achievements.push({ key: 'top_deals', title: 'Lider: cheklar soni', detail: `${rankDeals.of} kishi ichida 1-o'rin` });
  if (me.onTimeStreak >= 5) achievements.push({ key: 'streak', title: `${me.onTimeStreak} kun ketma-ket o'z vaqtida`, detail: 'Kechikishsiz' });
  if (me.fix && me.fix.penalty === 0 && (me.fix.okDays > 0 || me.fix.lateDays > 0)) achievements.push({ key: 'no_penalty', title: 'Jarimasiz oy', detail: 'Fiksa to\'liq' });
  if (me.bestDay && me.bestDay.deals >= 3) achievements.push({ key: 'best_day', title: `Eng yaxshi kun: ${me.bestDay.deals} ta chek`, detail: me.bestDay.ymd });
  if (me.recordDeal && me.recordDeal.withdrawn > 0) achievements.push({ key: 'record', title: `Rekord chek №${me.recordDeal.dealNumber}`, detail: `${me.recordDeal.withdrawn.toLocaleString('ru-RU')} so'm` });
  if (me.rejected === 0 && me.deals >= 5) achievements.push({ key: 'no_reject', title: 'Rad etilgan chek yo\'q', detail: `${me.deals} ta chek` });

  const losses = {
    rejected: me.rejected,
    rejectedList: me.rejectedList,
    stale: me.stale,
    staleList: me.staleList,
    fixedByAdmin: me.fixedByAdmin,
    penalty: me.fix?.penalty || 0,
    absentDays: me.fix?.absentDays || 0,
    lateDays: me.fix?.lateDays || 0,
    earlyDays: me.fix?.earlyDays || 0,
  };
  return {
    ym,
    from: P.from,
    to: P.to,
    person: me,
    rank: { byWithdrawn: rankSum, byDeals: rankDeals },
    achievements,
    losses,
    fixDays: fixRow ? fixRow.days.filter((d) => !['BEFORE', 'FUTURE'].includes(d.kind)) : [],
    fixInfo: fixRow ? { monthlyFix: fixRow.monthlyFix, dailyFix: fixRow.dailyFix, workingDays: fixRow.workingDays, workStart: fixRow.workStart, workEnd: fixRow.workEnd } : null,
  };
}

/** Umumiy samaradorlik dashbordi */
export async function overviewDashboard(period: string | PerfPeriod) {
  const P = asPeriod(period);
  const ym = P.ym;
  const { people, deals, fixedIds, fixRows } = await buildPeople(P);
  const total = statsOf(deals, fixedIds);
  const group = (key: (d: DealRow) => string) => {
    const m = new Map<string, DealRow[]>();
    for (const d of deals) {
      const k = key(d) || '—';
      m.set(k, [...(m.get(k) || []), d]);
    }
    return [...m.entries()]
      .map(([name, list]) => {
        const s = statsOf(list, fixedIds);
        return { name, deals: s.deals, approved: s.approved, rejected: s.rejected, success: s.success, withdrawn: s.withdrawn, profit: s.profit, approvalRate: s.approvalRate, avgDiscount: s.avgDiscount };
      })
      .sort((a, b) => b.withdrawn - a.withdrawn);
  };
  const ops = people.filter((p) => p.kind === 'OPERATOR' && p.deals > 0);
  const regs = people.filter((p) => p.kind === 'REGISTRATOR');
  const brief = (p: PersonStats) => ({
    userId: p.userId, fullName: p.fullName, team: p.team, deals: p.deals, rejected: p.rejected, success: p.success, successSum: p.successSum, withdrawn: p.withdrawn,
    profit: p.profit, successRate: p.successRate, approvalRate: p.approvalRate, stale: p.stale, fixedByAdmin: p.fixedByAdmin,
    penalty: p.fix?.penalty || 0, meta: p.meta,
    salary: p.salary ? { fixPayable: p.salary.fixPayable, shareTotal: p.salary.shareTotal, total: p.salary.total } : null,
    kpi: p.kpi ? { bonusCapped: p.kpi.bonusCapped, bonusCap: p.kpi.bonusCap, penalties: p.kpi.penalties, errors: p.kpi.errors, total: p.kpi.total } : null,
  });
  const top = (list: PersonStats[], key: (p: PersonStats) => number | null, n = 10) =>
    [...list].filter((p) => key(p) !== null).sort((a, b) => (key(b) as number) - (key(a) as number)).slice(0, n).map(brief);
  const fixWith = fixRows.filter((f) => f.monthlyFix > 0);
  return {
    ym,
    from: P.from,
    to: P.to,
    total: {
      deals: total.deals, approved: total.approved, pending: total.pending, rejected: total.rejected, success: total.success,
      withdrawn: total.withdrawn, successSum: total.successSum, profit: total.profit, agentAmount: total.agentAmount,
      avgDiscount: total.avgDiscount, avgApproveHours: total.avgApproveHours, stale: total.stale, fixedByAdmin: total.fixedByAdmin,
      approvalRate: total.approvalRate, successRate: total.successRate,
      profitPerDeal: total.approved ? round(total.profit / total.approved) : null,
      avgWithdrawn: total.deals - total.rejected ? round(total.withdrawn / (total.deals - total.rejected)) : null,
    },
    daily: total.daily,
    staleList: total.staleList.slice(0, 50),
    top: {
      byWithdrawn: top(ops, (p) => p.withdrawn),
      byProfit: top(ops, (p) => p.profit),
      bySuccessRate: top(ops.filter((p) => p.deals - p.rejected >= 5), (p) => p.successRate),
      byDeals: top(ops, (p) => p.deals - p.rejected),
      worstRejected: top(ops.filter((p) => p.rejected > 0), (p) => p.rejected, 5),
    },
    operators: ops.map(brief).sort((a, b) => b.withdrawn - a.withdrawn),
    registrators: regs.map(brief).sort((a, b) => b.deals - a.deals),
    registratorPay: regs.some((p) => p.kpi)
      ? {
          status: regs.find((p) => p.kpi)?.kpi?.status || 'DRAFT',
          fix: regs.reduce((a, p) => a + (p.kpi?.fix || 0), 0),
          bonusCapped: regs.reduce((a, p) => a + (p.kpi?.bonusCapped || 0), 0),
          penalties: regs.reduce((a, p) => a + (p.kpi?.penalties || 0), 0),
          adjustments: regs.reduce((a, p) => a + (p.kpi?.adjustments || 0), 0),
          total: regs.reduce((a, p) => a + (p.kpi?.total || 0), 0),
          pendingBonus: regs.reduce((a, p) => a + (p.kpi?.pendingBonus || 0), 0),
        }
      : null,
    stores: group((d) => d.storeName).slice(0, 15),
    providers: group((d) => d.providerName).slice(0, 15),
    fix: {
      employees: fixWith.length,
      monthlyFix: fixWith.reduce((s, f) => s + f.monthlyFix, 0),
      accrued: fixWith.reduce((s, f) => s + f.summary.accrued, 0),
      penalty: fixWith.reduce((s, f) => s + f.summary.penalty, 0),
      payable: fixWith.reduce((s, f) => s + f.summary.payable, 0),
      absentDays: fixWith.reduce((s, f) => s + f.summary.absentDays, 0),
      lateDays: fixWith.reduce((s, f) => s + f.summary.lateDays, 0),
      earlyDays: fixWith.reduce((s, f) => s + f.summary.earlyDays, 0),
    },
  };
}

// ---------------------------------------------------------------------------
// Ish haqi — hamma xodimlar (egasi, 21.12.2026: "hamma xodimlar — operatorlar, registratorlar va h.k.;
// hammasini faqat ma'muriyat ko'radi, qolganlar — o'z jamoasini, masalan operatorlarga operatorlar")
//   ADMIN, CFO — hammasi; REGISTRATURA — registratorlar; OPERATOR — o'z agentligi operatorlari; AGENT — o'z agentligi;
//   boshqalar — xodimlar daraxtidagi o'zi va bo'ysunuvchilari (COO — hammasi).
// ---------------------------------------------------------------------------
export type StaffPayKind = PersonKind | 'STAFF';
export interface StaffPayRow {
  userId: string | null;
  employeeId: string | null;
  fullName: string;
  kind: StaffPayKind;
  team: string | null;
  position: string | null;
  deals: number;
  withdrawn: number;
  fixMonthly: number;
  fixPayable: number;
  /** Operator — chekdan ulush; registrator — KPI bonus (jarima va tuzatish bilan) */
  variable: number;
  variablePending: number;
  total: number;
  fixNote: string | null;
}

export async function staffPayroll(ym: string, viewer: { id: string; role: string }) {
  const { people, fixRows } = await buildPeople(wholeMonth(ym));
  const users = await prisma.user.findMany({
    where: { id: { in: [viewer.id, ...people.map((p) => p.userId)] } },
    select: { id: true, role: true, agencyId: true, agency: { select: { name: true } }, agentRecord: { select: { agency: { select: { id: true, name: true } } } } } as any,
  });
  const agencyOf = new Map<string, { id: string; name: string } | null>(
    (users as any[]).map((u) => [u.id, u.agentRecord?.agency || (u.agencyId ? { id: u.agencyId, name: u.agency?.name || '' } : null)])
  );
  const rows: StaffPayRow[] = [];
  const covered = new Set<string>();
  for (const p of people) {
    if (p.employeeId) covered.add(p.employeeId);
    const s = p.salary;
    const k = p.kpi;
    rows.push({
      userId: p.userId,
      employeeId: p.employeeId,
      fullName: p.fullName,
      kind: p.kind,
      team: p.kind === 'OPERATOR' ? agencyOf.get(p.userId)?.name || p.team : p.team,
      position: null,
      deals: p.approved,
      withdrawn: p.withdrawn,
      fixMonthly: s?.fixMonthly || 0,
      fixPayable: s?.fixPayable || 0,
      variable: s?.shareTotal || 0,
      variablePending: s?.sharePending || 0,
      total: s?.total || 0,
      fixNote: k?.fixBreakdown ? `${k.fixBreakdown.workedDays}/${k.fixBreakdown.workingDays}` : null,
    });
  }
  for (const f of fixRows) {
    if (covered.has(f.employeeId) || !(f.monthlyFix > 0)) continue;
    rows.push({
      userId: f.userId,
      employeeId: f.employeeId,
      fullName: f.fullName,
      kind: 'STAFF',
      team: f.department || null,
      position: f.position || null,
      deals: 0,
      withdrawn: 0,
      fixMonthly: f.monthlyFix,
      fixPayable: f.summary.payable,
      variable: 0,
      variablePending: 0,
      total: f.summary.payable,
      fixNote: null,
    });
  }

  // Bo'sh qatorlar (fiksa yo'q, chek yo'q, summa 0) va umumiy "registrator" logini ko'rsatilmaydi
  const shared = new Set(
    (await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId).filter(Boolean) as string[] } }, select: { id: true, username: true } }))
      .filter((u) => isKpiSharedLogin(u.username))
      .map((u) => u.id)
  );
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const empty = !r.fixMonthly && !r.total && !r.deals && !r.variablePending && r.kind !== 'REGISTRATOR';
    if (empty || (r.userId && shared.has(r.userId))) rows.splice(i, 1);
  }

  // Kim nimani ko'radi
  let visible: StaffPayRow[];
  let scope: 'ALL' | 'REGISTRATORS' | 'AGENCY' | 'TREE';
  if (['ADMIN', 'CFO'].includes(viewer.role)) {
    visible = rows;
    scope = 'ALL';
  } else if (viewer.role === 'REGISTRATURA') {
    visible = rows.filter((r) => r.kind === 'REGISTRATOR');
    scope = 'REGISTRATORS';
  } else if (viewer.role === 'OPERATOR' || viewer.role === 'AGENT') {
    const my = agencyOf.get(viewer.id);
    visible = my ? rows.filter((r) => r.kind === 'OPERATOR' && r.userId && agencyOf.get(r.userId)?.id === my.id) : rows.filter((r) => r.userId === viewer.id);
    scope = 'AGENCY';
  } else {
    const ids = visibleEmployeeIds(await loadOrg(), viewer);
    visible = ids === null ? rows : rows.filter((r) => (r.employeeId && ids.includes(r.employeeId)) || r.userId === viewer.id);
    scope = ids === null ? 'ALL' : 'TREE';
  }
  const KIND_ORDER: Record<string, number> = { REGISTRATOR: 0, OPERATOR: 1, STAFF: 2 };
  visible.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.team || '').localeCompare(b.team || '') || b.total - a.total);
  const sum = (f: (r: StaffPayRow) => number) => visible.reduce((s, r) => s + f(r), 0);
  return {
    ym,
    scope,
    rows: visible,
    totals: { people: visible.length, fixPayable: sum((r) => r.fixPayable), variable: sum((r) => r.variable), variablePending: sum((r) => r.variablePending), total: sum((r) => r.total) },
  };
}
