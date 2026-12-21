import { prisma } from '../lib/prisma';
import {
  FIX_ACCRUAL_LEGACY_HIRE_YMD,
  FIX_RULES_START_YMD,
  FIX_RULES_START_YMD_REGISTRATOR,
  KPI_START_YMD,
  attendanceWindow,
  dailyFixAmount,
  fixDayEarned,
  fixDayPenalty,
  fixDayPenaltyStrict,
  rulesForEmployee,
  monthRangeOf,
  summarizeFix,
  tashkentClock,
  workingDaysInMonth,
  type FixDayResult,
} from './calculation.service';
import { getWorkRules } from './settings.service';

/**
 * Fiksa va davomat jarimalari (egasi, 16.12.2026; 15.12.2026 dan): har xodim uchun oy kunlari bo'yicha jarima
 * va to'lanadigan fiksa. Qoidalar — calculation.service `fixDayPenalty`. Fiksa — Employee.baseSalary (0 — hisobga olinmaydi).
 * Bazaga hech narsa yozilmaydi: har safar davomat belgilari va tasdiqlangan arizalardan qayta hisoblanadi.
 */
export interface FixEmployeeRow {
  employeeId: string;
  userId: string | null;
  fullName: string;
  position: string;
  department: string;
  monthlyFix: number;
  workingDays: number;
  dailyFix: number;
  workStart: string | null;
  workEnd: string | null;
  weeklyDayOff: number | null;
  days: (FixDayResult & { earned: boolean; ymd: string; checkIn: string | null; checkOut: string | null })[];
  summary: ReturnType<typeof summarizeFix>;
}

const hmOf = (min: number | null) => (min === null ? null : `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`);
const weekdayOf = (ymd: string) => {
  const wd = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return wd === 0 ? 7 : wd;
};

export async function computeFix(
  ym: string,
  opts: { employeeIds?: string[] | null; onlyWithFix?: boolean; now?: Date; from?: string | null; to?: string | null } = {}
): Promise<FixEmployeeRow[]> {
  const rules = await getWorkRules();
  const employees = await prisma.employee.findMany({
    where: {
      isActive: true,
      ...(opts.employeeIds ? { id: { in: opts.employeeIds } } : {}),
      ...(opts.onlyWithFix !== false ? { baseSalary: { gt: 0 } } : {}),
    },
    select: { id: true, userId: true, fullName: true, position: true, department: true, baseSalary: true, weeklyDayOff: true, workStart: true, workEnd: true, hireDate: true },
    orderBy: { fullName: 'asc' },
  });
  if (!employees.length) return [];
  const { end } = monthRangeOf(ym);
  const lastYmd = tashkentClock(end).ymd;
  const days = Array.from({ length: Number(lastYmd.slice(8)) }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
  const ids = employees.map((e) => e.id);
  const [workDays, leaves] = await Promise.all([
    prisma.workDay.findMany({
      where: { employeeId: { in: ids }, ymd: { gte: days[0], lte: lastYmd } },
      select: { employeeId: true, ymd: true, status: true, checkInAt: true, checkOutAt: true, correctedAt: true },
    }),
    prisma.leaveRequest.findMany({
      where: { employeeId: { in: ids }, ymd: { gte: days[0], lte: lastYmd }, status: 'APPROVED' },
      select: { employeeId: true, ymd: true, kind: true },
    }),
  ]);
  const regUsers = new Set(
    (await prisma.user.findMany({ where: { id: { in: employees.map((e) => e.userId!).filter(Boolean) }, role: 'REGISTRATURA' as any }, select: { id: true } })).map((u) => u.id)
  );
  const dayMap = new Map(workDays.map((d) => [`${d.employeeId}|${d.ymd}`, d]));
  const leaveMap = new Map<string, string[]>();
  for (const l of leaves) {
    const k = `${l.employeeId}|${l.ymd}`;
    leaveMap.set(k, [...(leaveMap.get(k) || []), l.kind]);
  }
  const now = tashkentClock(opts.now || new Date());

  return employees.map((e) => {
    const monthlyFix = Number(e.baseSalary) || 0;
    // Erkin ish vaqti (21.12.2026) — FAQAT registratorlar; qolganlar (operatorlar) — eski qat'iy qoida va shaxsiy grafik
    const isReg = !!e.userId && regUsers.has(e.userId);
    const er = isReg ? rules : rulesForEmployee(rules, e);
    const dayRule = isReg ? fixDayPenalty : fixDayPenaltyStrict;
    const dailyFix = dailyFixAmount(monthlyFix, ym, e.weeklyDayOff);
    const hireYmd = tashkentClock(e.hireDate).ymd;
    const out = days.map((ymd) => {
      const d = dayMap.get(`${e.id}|${ymd}`);
      const checkInMin = d?.checkInAt ? tashkentClock(d.checkInAt).minutes : null;
      const checkOutMin = d?.checkOutAt ? tashkentClock(d.checkOutAt).minutes : null;
      const r = dayRule({
        ymd,
        weekday: weekdayOf(ymd),
        weeklyDayOff: e.weeklyDayOff,
        hireYmd,
        now: { ymd: now.ymd, minutes: now.minutes },
        rules: er,
        day: d ? { status: d.status, checkInMin, checkOutMin, corrected: !!d.correctedAt } : null,
        leaves: leaveMap.get(`${e.id}|${ymd}`) || [],
        dailyFix,
        startYmd: e.userId && regUsers.has(e.userId) ? FIX_RULES_START_YMD_REGISTRATOR : FIX_RULES_START_YMD,
      });
      const offDay = d?.status === 'DAY_OFF' || (!!e.weeklyDayOff && e.weeklyDayOff === weekdayOf(ymd));
      const earned = fixDayEarned({ ymd, kind: r.kind, hireYmd: hireYmd <= FIX_ACCRUAL_LEGACY_HIRE_YMD ? null : hireYmd, nowYmd: now.ymd, offDay });
      return { ...r, earned, ymd, checkIn: hmOf(checkInMin), checkOut: hmOf(checkOutMin) };
    });
    // Tanlangan sanalar (egasi, 17.12.2026): faqat shu kunlar — hisoblangan fiksa ham, jarima ham
    const inRange = opts.from || opts.to ? out.filter((x) => (!opts.from || x.ymd >= opts.from) && (!opts.to || x.ymd <= opts.to)) : out;
    return {
      employeeId: e.id,
      userId: e.userId,
      fullName: e.fullName,
      position: e.position,
      department: e.department,
      monthlyFix,
      workingDays: workingDaysInMonth(ym, e.weeklyDayOff),
      dailyFix,
      workStart: isReg ? er.attWindowFrom : er.attOnTimeUntil,
      workEnd: isReg ? er.attWindowTo : er.attLeaveFrom,
      weeklyDayOff: e.weeklyDayOff,
      days: inRange,
      // Registrator: KPI_START_YMD dan boshlab fiksa KPI bo'yicha (payroll) — bu yerda faqat oldingi kunlar (eski qoida)
      summary: summarizeFix(monthlyFix, isReg ? inRange.filter((x) => x.ymd < KPI_START_YMD) : inRange, { dailyFix, workingDays: workingDaysInMonth(ym, e.weeklyDayOff), normMinutesPerDay: attendanceWindow(rules).normMinutes, strict: !isReg }),
    };
  });
}
