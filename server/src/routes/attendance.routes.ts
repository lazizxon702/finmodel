import { Router, Response } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken } from '../middleware/auth.middleware';
import { clientIp } from '../lib/clientIp';
import {
  attendanceBalance,
  attendancePlace, officeDistance,
  attendanceWindow,
  dayCountsForNorm,
  formatHours,
  workedMinutes,
  checkInStatus,
  checkOutStatus,
  hmToMinutes,
  monthRangeOf,
  rulesForEmployee,
  shareOfStatus,
  tashkentClock,
  unmarkedDayState,
  type WorkRules,
} from '../services/calculation.service';
import { getWorkRules } from '../services/settings.service';
import { loadOrg, opsUserIds, seesEveryone, visibleEmployeeIds } from '../services/staff.service';
import { notifyUser } from '../services/notification.service';

/**
 * Davomat (TZ 1-bosqich, 4-bo'lim): "Keldim" / "Ketdim" — faqat o'z loginidan, ofis IP (yoki zaxira: ofis
 * atrofidagi geolokatsiya) va old kamera selfisi bilan. Kun holati Sozlamalar bo'yicha hisoblanadi va saqlanadi.
 * Vaqt faqat serverniki (Asia/Tashkent). Belgini faqat ops yoki admin sabab bilan tuzatadi.
 */
const router = Router();
router.use(authenticateToken);

const MANAGE_ROLES = ['ADMIN', 'COO']; // arizalarni tasdiqlash, "Kelmadi"ni aniqlash, belgini tuzatish
const SELFIE_MAX = 1_500_000;
const SELFIE_MIN = 3_000; // bo'sh/buzuq rasm o'tmasin
const SELFIE_MIME = ['image/jpeg', 'image/png', 'image/webp'];

const bad = (message: string, status = 400, code?: string) => Object.assign(new Error(message), { status, code });
const fail = (res: Response, e: any, fallback: string) => {
  if (e?.status) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  console.error(fallback, e);
  return res.status(500).json({ error: fallback });
};
const isYmd = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isYm = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const hm = (d: Date | null) => {
  if (!d) return null;
  const m = tashkentClock(d).minutes;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const weekdayOf = (ymd: string) => {
  const wd = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return wd === 0 ? 7 : wd;
};

async function myEmployee(userId: string) {
  const emp = await prisma.employee.findUnique({
    where: { userId },
    select: { id: true, fullName: true, position: true, weeklyDayOff: true, workStart: true, workEnd: true, hireDate: true, isActive: true, status: true },
  });
  return emp ? { ...emp, flex: (await flexUserIds([userId])).has(userId) } : null;
}

/**
 * Erkin ish vaqti (09:00–21:00, kunlik norma) — FAQAT registratorlar (egasi 21.12.2026: "operatorlarda hech narsa
 * o'zgarmasligi kerak edi"). Qolganlar (operatorlar va h.k.) — eski qat'iy qoida: shaxsiy grafik, kech/erta ketish.
 */
async function flexUserIds(userIds: (string | null)[]): Promise<Set<string>> {
  const ids = userIds.filter(Boolean) as string[];
  if (!ids.length) return new Set();
  const users = await prisma.user.findMany({ where: { id: { in: ids }, role: 'REGISTRATURA' as any }, select: { id: true } });
  return new Set(users.map((u) => u.id));
}

/** Qat'iy rejimdagi xodimning erkin rejimda saqlangan "Keldi" (PRESENT) belgisi — kelish/ketish vaqtidan qayta baholanadi */
function strictStatusOf(r: { status: string; share: number | null; checkInAt: Date | null; checkOutAt: Date | null; correctedAt: Date | null }, rules: WorkRules) {
  if (r.status !== 'PRESENT' || !r.checkInAt) return { status: r.status, share: r.share };
  let st: { status: string; share: number | null } = checkInStatus(tashkentClock(r.checkInAt).minutes, rules);
  if (r.checkOutAt) st = checkOutStatus(st, tashkentClock(r.checkOutAt).minutes, false, rules) as typeof st;
  return st;
}

function parseSelfie(b: any): { mimeType: string; data: Buffer } {
  const raw = String(b?.selfie || '');
  const m = raw.match(/^data:([a-z/+.-]+);base64,(.+)$/i);
  if (!m) throw bad('Selfi olinmagan — kamerani yoqib, rasmga tushing', 400, 'SELFIE');
  const mimeType = m[1].toLowerCase();
  if (!SELFIE_MIME.includes(mimeType)) throw bad("Selfi formati noto'g'ri", 400, 'SELFIE');
  const data = Buffer.from(m[2], 'base64');
  if (data.length < SELFIE_MIN) throw bad('Selfi olinmagan — qayta rasmga tushing', 400, 'SELFIE');
  if (data.length > SELFIE_MAX) throw bad('Selfi hajmi juda katta', 400, 'SELFIE');
  return { mimeType, data };
}

function parseGeo(b: any): { lat: number; lng: number } | null {
  const lat = Number(b?.lat);
  const lng = Number(b?.lng);
  if (b?.lat === undefined || b?.lat === null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Belgi qo'yish joyi tekshiruvi (23.12.2026 dan): faqat ofis radiusidagi geolokatsiya; ofis IP qabul qilinmaydi */
function requirePlace(ip: string, geo: { lat: number; lng: number } | null, rules: WorkRules): 'IP' | 'GEO' {
  const place = attendancePlace(ip, geo, rules);
  if (place) return place;
  if (!(rules.officeLat && rules.officeLng)) {
    throw bad("Ofis joylashuvi sozlanmagan — admin Sozlamalarda ofis koordinatalarini kiritishi kerak", 403, 'PLACE_SETUP');
  }
  if (!geo) {
    throw bad("Joylashuv aniqlanmadi — telefonda joylashuvni (GPS) yoqing va saytga joylashuvga ruxsat bering", 403, 'NO_GEO');
  }
  const dist = Math.round(officeDistance(geo, rules) ?? 0);
  throw bad(`Belgi faqat ofisdan qo'yiladi: siz ofisdan ${dist} m uzoqdasiz (ruxsat — ${rules.officeRadiusM} m)`, 403, 'PLACE');
}

/**
 * Belgilangan vaqtdan keyin: ops'ga belgi qo'ymaganlar ro'yxati; eski selfilar kuniga bir marta o'chiriladi.
 * Xodimlarning ish boshlanishi har xil (shaxsiy grafik) — xabar har "navbat" vaqti o'tganda faqat yangi navbatdagilar
 * uchun yuboriladi (masalan 10:05 da umumiylar, 13:05 da 13:00 dan ishlaydiganlar). Holat: AppSetting "YYYY-MM-DD|SS:DD".
 */
async function dailyJob(rules: WorkRules) {
  try {
    const now = tashkentClock();
    const employees = await prisma.employee.findMany({
      where: { isActive: true, userId: { not: null } },
      select: { id: true, fullName: true, weeklyDayOff: true, workStart: true, workEnd: true, userId: true },
    });
    // Registratorlar (erkin ish vaqti) — xabar ish oynasi tugagach (21:00); qolganlar — shaxsiy grafik bo'yicha (eski qoida)
    const windowEnd = attendanceWindow(rules).to;
    const flex = await flexUserIds(employees.map((e) => e.userId));
    const notifyAt = (e: (typeof employees)[number]) => (e.userId && flex.has(e.userId) ? windowEnd : hmToMinutes(rulesForEmployee(rules, e).attNotifyAt));
    const due = employees.filter((e) => e.weeklyDayOff !== now.weekday && notifyAt(e) <= now.minutes);
    const slot = Math.max(hmToMinutes(rules.attNotifyAt) <= now.minutes ? hmToMinutes(rules.attNotifyAt) : -1, ...due.map(notifyAt));
    if (slot < 0) return;
    const stamp = `${now.ymd}|${String(Math.floor(slot / 60)).padStart(2, '0')}:${String(slot % 60).padStart(2, '0')}`;
    const key = 'att_notify_ymd';
    const prev = await prisma.appSetting.findUnique({ where: { key } });
    if (prev?.value === stamp) return;
    if (prev) {
      const r = await prisma.appSetting.updateMany({ where: { key, value: prev.value }, data: { value: stamp } });
      if (!r.count) return;
    } else {
      try {
        await prisma.appSetting.create({ data: { key, value: stamp, description: 'Davomat xabari oxirgi navbati' } });
      } catch {
        return;
      }
    }
    const [prevYmd, prevHm] = String(prev?.value || '').split('|');
    const sameDay = prevYmd === now.ymd;
    // eski yozuv (faqat sana) — o'sha kuni umumiy xabar allaqachon ketgan
    const prevSlot = !sameDay ? -1 : prevHm ? hmToMinutes(prevHm) : -1;
    const marked = await prisma.workDay.findMany({ where: { ymd: now.ymd }, select: { employeeId: true } });
    const has = new Set(marked.map((m) => m.employeeId));
    const missing = due.filter((e) => !has.has(e.id) && notifyAt(e) > prevSlot);
    if (missing.length) {
      for (const id of await opsUserIds()) {
        await notifyUser(id, { title: `Belgi qo'ymaganlar: ${missing.length} ta`, lines: missing.slice(0, 30).map((e) => e.fullName), type: 'attendance' });
      }
    }
    if (!sameDay) {
      const keepMs = Number(rules.selfieKeepDays) * 24 * 3600 * 1000;
      await prisma.workSelfie.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - keepMs) } } });
    }
  } catch (e: any) {
    console.warn('attendance dailyJob:', e?.message || e);
  }
}

// GET /api/attendance/today — bosh sahifadagi "Keldim / Ketdim" kartasi uchun
router.get('/today', async (req: AuthRequest, res: Response) => {
  try {
    const common = await getWorkRules();
    await dailyJob(common);
    const now = tashkentClock();
    const emp = await myEmployee(req.user!.id);
    if (!emp || !emp.isActive) return res.json({ employee: null, ymd: now.ymd });
    const rules = emp.flex ? common : rulesForEmployee(common, emp); // erkin ish vaqti — faqat registratorlar
    const win = attendanceWindow(rules);
    const [day, leaves] = await Promise.all([
      prisma.workDay.findUnique({ where: { employeeId_ymd: { employeeId: emp.id, ymd: now.ymd } } }),
      prisma.leaveRequest.findMany({ where: { employeeId: emp.id, ymd: { gte: now.ymd } }, orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);
    return res.json({
      employee: { id: emp.id, fullName: emp.fullName, position: emp.position },
      ymd: now.ymd,
      isDayOff: emp.weeklyDayOff === now.weekday,
      day: day ? { status: day.status, share: day.share, checkIn: hm(day.checkInAt), checkOut: hm(day.checkOutAt), inMethod: day.inMethod } : null,
      canCheckIn: !day?.checkInAt && now.minutes >= hmToMinutes(rules.attOpenFrom) && (!emp.flex || now.minutes < win.to),
      canCheckOut: !!day?.checkInAt && !day.checkOutAt,
      flex: emp.flex,
      times: {
        openFrom: rules.attOpenFrom, windowFrom: rules.attWindowFrom, windowTo: rules.attWindowTo, dailyHours: Number(rules.attDailyHours) || 7,
        onTimeUntil: rules.attOnTimeUntil, late50Until: rules.attLate50Until, leaveFrom: rules.attLeaveFrom,
      },
      // Bugun ishlagan daqiqa (Ketdim bosilmagan bo'lsa — hozirgacha)
      workedMinutes: day?.checkInAt
        ? workedMinutes(tashkentClock(day.checkInAt).minutes, day.checkOutAt ? tashkentClock(day.checkOutAt).minutes : null, rules, { isToday: true, nowMinutes: now.minutes })
        : 0,
      leaves: leaves.map((l) => ({ id: l.id, ymd: l.ymd, kind: l.kind, reason: l.reason, status: l.status, decideNote: l.decideNote })),
    });
  } catch (e) {
    return fail(res, e, 'Davomatni olishda xatolik');
  }
});

// POST /api/attendance/check-in — "Keldim": kuniga bir marta, o'z loginidan, ofisdan, selfi bilan
router.post('/check-in', async (req: AuthRequest, res: Response) => {
  try {
    const emp = await myEmployee(req.user!.id);
    if (!emp || !emp.isActive) throw bad("Loginingiz xodimga biriktirilmagan — admin \"Xodimlar\" sahifasida biriktirsin", 403, 'NO_EMPLOYEE');
    const common = await getWorkRules();
    const rules = emp.flex ? common : rulesForEmployee(common, emp);
    const nowDate = new Date();
    const now = tashkentClock(nowDate);
    if (now.minutes < hmToMinutes(rules.attOpenFrom)) throw bad(`"Keldim" ${rules.attOpenFrom} dan ishlaydi`);
    if (emp.flex && now.minutes >= attendanceWindow(rules).to) throw bad(`Bugungi ish vaqti tugagan (${rules.attWindowTo}) — "Keldim" belgilanmaydi`);
    const existing = await prisma.workDay.findUnique({ where: { employeeId_ymd: { employeeId: emp.id, ymd: now.ymd } } });
    if (existing?.checkInAt) throw bad('Bugun "Keldim" allaqachon belgilangan', 409);
    if (existing && !existing.checkInAt) throw bad("Bu kun rahbar tomonidan belgilangan — o'zgartirish uchun operatsion menejerga murojaat qiling", 409);

    const ip = clientIp(req);
    const geo = parseGeo(req.body);
    const method = requirePlace(ip, geo, rules);
    const selfie = parseSelfie(req.body);
    // Registrator (erkin ish vaqti): kech qolish yo'q — faqat ishlagan soat; qolganlar — o'z vaqtida / kech (eski qoida)
    const st = emp.flex ? { status: 'PRESENT', share: null as number | null } : checkInStatus(now.minutes, rules);

    const day = await prisma.workDay.create({
      data: {
        employeeId: emp.id, ymd: now.ymd, checkInAt: nowDate, inMethod: method, inIp: ip, inLat: geo?.lat ?? null, inLng: geo?.lng ?? null,
        status: st.status, share: st.share,
        selfies: { create: { kind: 'IN', mimeType: selfie.mimeType, size: selfie.data.length, data: selfie.data } },
      },
    });
    return res.status(201).json({ status: day.status, share: day.share, checkIn: hm(day.checkInAt), method });
  } catch (e: any) {
    if (e?.code === 'P2002') return res.status(409).json({ error: 'Bugun "Keldim" allaqachon belgilangan' });
    return fail(res, e, '"Keldim" belgisini saqlashda xatolik');
  }
});

// POST /api/attendance/check-out — "Ketdim"
router.post('/check-out', async (req: AuthRequest, res: Response) => {
  try {
    const emp = await myEmployee(req.user!.id);
    if (!emp || !emp.isActive) throw bad('Loginingiz xodimga biriktirilmagan', 403, 'NO_EMPLOYEE');
    const common = await getWorkRules();
    const rules = emp.flex ? common : rulesForEmployee(common, emp);
    const nowDate = new Date();
    const now = tashkentClock(nowDate);
    const day = await prisma.workDay.findUnique({ where: { employeeId_ymd: { employeeId: emp.id, ymd: now.ymd } } });
    if (!day?.checkInAt) throw bad('Avval "Keldim" belgilanishi kerak');
    if (day.checkOutAt) throw bad('Bugun "Ketdim" allaqachon belgilangan', 409);

    const ip = clientIp(req);
    const geo = parseGeo(req.body);
    const method = requirePlace(ip, geo, rules);
    const selfie = parseSelfie(req.body);
    // Registrator (erkin ish vaqti): "Erta ketdi" yo'q; qolganlar — eski qoida (tasdiqlangan arizasiz erta ketish)
    let st = { status: day.status, share: day.share };
    if (!emp.flex) {
      const approved = await prisma.leaveRequest.count({ where: { employeeId: emp.id, ymd: now.ymd, status: 'APPROVED' } });
      st = checkOutStatus(strictStatusOf({ ...day, correctedAt: day.correctedAt }, rules), now.minutes, approved > 0, rules);
    }

    const updated = await prisma.workDay.update({
      where: { id: day.id },
      data: {
        checkOutAt: nowDate, outMethod: method, outIp: ip, outLat: geo?.lat ?? null, outLng: geo?.lng ?? null, status: st.status, share: st.share,
        selfies: { create: { kind: 'OUT', mimeType: selfie.mimeType, size: selfie.data.length, data: selfie.data } },
      },
    });
    return res.json({ status: updated.status, share: updated.share, checkOut: hm(updated.checkOutAt), method });
  } catch (e) {
    return fail(res, e, '"Ketdim" belgisini saqlashda xatolik');
  }
});

/** Oy jadvali: ko'rinadigan xodimlar × kunlar (belgisi yo'q kunlar holati hisoblab beriladi) */
async function monthGrid(me: { id: string; role: string }, ym: string, onlyEmployeeId?: string) {
  const rules = await getWorkRules();
  const org = await loadOrg();
  const visible = visibleEmployeeIds(org, me);
  let employees = org.filter((e) => e.userId && (e.isActive || true) && (!visible || visible.includes(e.id)));
  if (onlyEmployeeId) employees = employees.filter((e) => e.id === onlyEmployeeId);
  const { end } = monthRangeOf(ym);
  const lastDay = tashkentClock(end).ymd;
  const daysInMonth = Number(lastDay.slice(8));
  const days = Array.from({ length: daysInMonth }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
  const rows = await prisma.workDay.findMany({
    where: { ymd: { gte: days[0], lte: lastDay }, employeeId: { in: employees.map((e) => e.id) } },
    include: { selfies: { select: { id: true, kind: true } } },
  });
  const byKey = new Map(rows.map((r) => [`${r.employeeId}|${r.ymd}`, r]));
  const now = tashkentClock();
  const flex = await flexUserIds(employees.map((e) => e.userId));
  return {
    ym,
    days,
    canManage: MANAGE_ROLES.includes(me.role),
    dailyHours: attendanceWindow(rules).normMinutes / 60,
    employees: employees.map((e) => {
      const isFlex = !!e.userId && flex.has(e.userId);
      const er = isFlex ? rules : rulesForEmployee(rules, e);
      let workedSum = 0;
      let normSum = 0;
      let shareSum = 0;
      let shareN = 0;
      const norm = attendanceWindow(rules).normMinutes;
      const cells = days.map((ymd) => {
        const r = byKey.get(`${e.id}|${ymd}`);
        if (r && !isFlex) {
          // Eski qat'iy qoida (operatorlar): holat va ulush, o'rtacha ulush
          const st = r.correctedAt ? { status: r.status, share: r.share } : strictStatusOf(r, er);
          if (st.share !== null) {
            shareSum += st.share;
            shareN++;
          }
          return {
            ymd, id: r.id, status: st.status, share: st.share, checkIn: hm(r.checkInAt), checkOut: hm(r.checkOutAt),
            geo: r.inMethod === 'GEO' || r.outMethod === 'GEO', corrected: !!r.correctedAt, correctReason: r.correctReason,
            selfies: r.selfies,
          };
        }
        if (!r && !isFlex) {
          return { ymd, id: null, status: unmarkedDayState(ymd, weekdayOf(ymd), { weeklyDayOff: e.weeklyDayOff, hireYmd: tashkentClock(e.hireDate).ymd }, now, er), share: null };
        }
        if (r) {
          const minutes = r.checkInAt
            ? workedMinutes(tashkentClock(r.checkInAt).minutes, r.checkOutAt ? tashkentClock(r.checkOutAt).minutes : null, rules, { isToday: ymd === now.ymd, nowMinutes: now.minutes })
            : 0;
          workedSum += minutes;
          if (dayCountsForNorm(r.status, ymd, now, rules)) normSum += norm;
          return {
            ymd, id: r.id, status: r.status, share: r.share, checkIn: hm(r.checkInAt), checkOut: hm(r.checkOutAt), minutes,
            geo: r.inMethod === 'GEO' || r.outMethod === 'GEO', corrected: !!r.correctedAt, correctReason: r.correctReason,
            selfies: r.selfies,
          };
        }
        // Erkin rejim: bugun ish oynasi tugaguncha "Kelmadi" chiqmaydi
        const flexRules = { ...rules, attAbsentAfter: rules.attWindowTo };
        const state = unmarkedDayState(ymd, weekdayOf(ymd), { weeklyDayOff: e.weeklyDayOff, hireYmd: tashkentClock(e.hireDate).ymd }, now, flexRules);
        if (dayCountsForNorm(state, ymd, now, rules)) normSum += norm;
        return { ymd, id: null, status: state, share: null, minutes: 0 };
      });
      if (!isFlex) {
        return {
          id: e.id, fullName: e.fullName, position: e.position, cells, flex: false,
          avgShare: shareN ? Math.round(shareSum / shareN) : null,
          absent: cells.filter((c) => c.status === 'ABSENT').length,
        };
      }
      const bal = attendanceBalance(workedSum, normSum);
      return {
        id: e.id, fullName: e.fullName, position: e.position, cells, flex: true,
        // Oy bo'yicha: ishlagan, norma, farq (daqiqa) va foiz = ishlagan / norma (KPI ulushi)
        workedMinutes: workedSum,
        normMinutes: normSum,
        balanceMinutes: bal.balanceMinutes,
        avgShare: bal.percent,
        absent: cells.filter((c) => c.status === 'ABSENT').length,
      };
    }),
  };
}

// GET /api/attendance/month?ym=YYYY-MM[&employeeId=] — ops/admin: hamma; rahbar: bo'ysunuvchilari; xodim: o'zi
router.get('/month', async (req: AuthRequest, res: Response) => {
  try {
    const ym = isYm(req.query.ym) ? req.query.ym : tashkentClock().ymd.slice(0, 7);
    return res.json(await monthGrid(req.user!, ym, typeof req.query.employeeId === 'string' ? req.query.employeeId : undefined));
  } catch (e) {
    return fail(res, e, 'Davomat jadvalini olishda xatolik');
  }
});

const STATUS_UZ: Record<string, string> = {
  PRESENT: 'Keldi', ON_TIME: "O'z vaqtida", LATE_50: 'Kech (50%)', LATE_0: 'Kech (0%)', EARLY_LEAVE: 'Erta ketdi', EXCUSED: 'Ruxsatli',
  UNEXCUSED: 'Sababsiz', DAY_OFF: 'Dam olish', ABSENT: 'Kelmadi', PENDING: '', NONE: '',
};

// GET /api/attendance/export?ym= — Excel
router.get('/export', async (req: AuthRequest, res: Response) => {
  try {
    const ym = isYm(req.query.ym) ? req.query.ym : tashkentClock().ymd.slice(0, 7);
    const grid = await monthGrid(req.user!, ym);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Davomat ${ym}`);
    ws.addRow(['Xodim', 'Lavozim', ...grid.days.map((d) => d.slice(8)), 'Ishladi (soat)', 'Norma (soat)', 'Farq', 'Foiz %', 'Kelmadi']);
    for (const e of grid.employees) {
      ws.addRow([
        e.fullName, e.position,
        ...e.cells.map((c: any) => (c.checkIn ? `${c.checkIn}${c.checkOut ? '–' + c.checkOut : ''} (${formatHours(c.minutes || 0)})` : STATUS_UZ[c.status] || '')),
        formatHours(e.workedMinutes), formatHours(e.normMinutes), formatHours(e.balanceMinutes), e.avgShare ?? '', e.absent,
      ]);
    }
    ws.getRow(1).font = { bold: true };
    ws.getColumn(1).width = 28;
    ws.getColumn(2).width = 24;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="davomat-${ym}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  } catch (e) {
    return fail(res, e, 'Excel faylini tayyorlashda xatolik');
  }
});

/** Xodim shu foydalanuvchiga ko'rinadimi */
async function canSee(me: { id: string; role: string }, employeeId: string) {
  if (seesEveryone(me.role)) return true;
  const visible = visibleEmployeeIds(await loadOrg(), me);
  return !!visible && visible.includes(employeeId);
}

// GET /api/attendance/selfie/:id — belgi rasmi (o'zi, rahbari, ops, admin)
router.get('/selfie/:id', async (req: AuthRequest, res: Response) => {
  try {
    const s = await prisma.workSelfie.findUnique({ where: { id: req.params.id }, include: { workDay: { select: { employeeId: true } } } });
    if (!s || !(await canSee(req.user!, s.workDay.employeeId))) return res.status(404).json({ error: 'Rasm topilmadi' });
    res.setHeader('Content-Type', s.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.send(Buffer.from(s.data));
  } catch (e) {
    return fail(res, e, 'Rasmni olishda xatolik');
  }
});

// ─────────────── Arizalar: "Erta ketish" / "Ruxsat" ───────────────
router.post('/leave', async (req: AuthRequest, res: Response) => {
  try {
    const emp = await myEmployee(req.user!.id);
    if (!emp || !emp.isActive) throw bad('Loginingiz xodimga biriktirilmagan', 403, 'NO_EMPLOYEE');
    const b = req.body || {};
    // Turlari (16.12.2026): PERMIT — kun bo'yi ruxsat, SICK — kasal, LATE — kech kelishga ruxsat, EARLY_LEAVE — erta ketish.
    // Tasdiqlangan ariza fiksadan jarimani olib tashlaydi (calculation.service fixDayPenalty).
    const kind = ['EARLY_LEAVE', 'PERMIT', 'SICK', 'LATE'].includes(b.kind) ? (b.kind as string) : null;
    if (!kind) throw bad("Ariza turi noto'g'ri");
    if (!isYmd(b.ymd)) throw bad("Sana noto'g'ri");
    // Kasal bo'lgan/kechikkan kun uchun keyin ham yozish mumkin — 7 kungacha orqaga
    const today = tashkentClock().ymd;
    const minYmd = new Date(new Date(`${today}T00:00:00Z`).getTime() - 7 * 86_400_000).toISOString().slice(0, 10);
    if (b.ymd < minYmd) throw bad('Ariza faqat oxirgi 7 kun ichidagi kunga beriladi');
    const reason = String(b.reason || '').trim().slice(0, 500);
    if (reason.length < 5) throw bad('Sababini yozing (kamida 5 belgi)');
    const dup = await prisma.leaveRequest.count({ where: { employeeId: emp.id, ymd: b.ymd, kind, status: { in: ['PENDING', 'APPROVED'] } } });
    if (dup) throw bad('Bu kunga shunday ariza allaqachon bor', 409);
    const leave = await prisma.leaveRequest.create({ data: { employeeId: emp.id, ymd: b.ymd, kind, reason } });
    for (const id of await opsUserIds()) {
      await notifyUser(id, {
        title: ({ PERMIT: 'Ruxsat arizasi', SICK: 'Kasallik arizasi', LATE: 'Kech kelish arizasi', EARLY_LEAVE: 'Erta ketish arizasi' } as Record<string, string>)[kind],
        lines: [emp.fullName, `Kun: ${b.ymd}`, `Sabab: ${reason}`],
        type: 'attendance',
      });
    }
    return res.status(201).json({ id: leave.id });
  } catch (e) {
    return fail(res, e, 'Arizani saqlashda xatolik');
  }
});

// GET /api/attendance/leave?status=PENDING — ops/admin: hamma; qolganlar: o'zi va bo'ysunuvchilari
router.get('/leave', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const visible = visibleEmployeeIds(await loadOrg(), me);
    const status = typeof req.query.status === 'string' && ['PENDING', 'APPROVED', 'REJECTED'].includes(req.query.status) ? req.query.status : undefined;
    const rows = await prisma.leaveRequest.findMany({
      where: { ...(visible ? { employeeId: { in: visible } } : {}), ...(status ? { status } : {}) },
      include: { employee: { select: { fullName: true, position: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return res.json({
      canDecide: MANAGE_ROLES.includes(me.role),
      items: rows.map((l) => ({
        id: l.id, ymd: l.ymd, kind: l.kind, reason: l.reason, status: l.status, decideNote: l.decideNote, createdAt: l.createdAt,
        employeeId: l.employeeId, fullName: l.employee.fullName, position: l.employee.position,
      })),
    });
  } catch (e) {
    return fail(res, e, 'Arizalarni olishda xatolik');
  }
});

// POST /api/attendance/leave/:id/decide { approve, note } — ops yoki admin
router.post('/leave/:id/decide', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    if (!MANAGE_ROLES.includes(me.role)) throw bad('Arizani faqat operatsion menejer yoki admin tasdiqlaydi', 403);
    const leave = await prisma.leaveRequest.findUnique({ where: { id: req.params.id }, include: { employee: { select: { userId: true, fullName: true, workStart: true, workEnd: true } } } });
    const leaveFlex = !!leave?.employee.userId && (await flexUserIds([leave.employee.userId])).has(leave.employee.userId);
    const leaveRules = leave ? rulesForEmployee(await getWorkRules(), leave.employee) : null;
    if (!leave) throw bad('Ariza topilmadi', 404);
    if (leave.status !== 'PENDING') throw bad("Bu ariza allaqachon ko'rib chiqilgan", 409);
    const approve = req.body?.approve === true;
    const note = String(req.body?.note || '').trim().slice(0, 500) || null;
    if (!approve && !note) throw bad('Rad etish sababini yozing');

    await prisma.$transaction(async (tx) => {
      await tx.leaveRequest.update({ where: { id: leave.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: me.id, decidedAt: new Date(), decideNote: note } });
      if (!approve) return;
      // Tasdiqlangan kun jarimaga tushmaydi
      const day = await tx.workDay.findUnique({ where: { employeeId_ymd: { employeeId: leave.employeeId, ymd: leave.ymd } } });
      if (leave.kind === 'PERMIT' || leave.kind === 'SICK') {
        if (!day) await tx.workDay.create({ data: { employeeId: leave.employeeId, ymd: leave.ymd, status: 'EXCUSED', share: null } });
        else if (!day.checkInAt) await tx.workDay.update({ where: { id: day.id }, data: { status: 'EXCUSED', share: null } });
      } else if (day?.status === 'EARLY_LEAVE' && day.checkInAt) {
        // Erta ketib bo'lgan: registrator (erkin) — oddiy kelgan kun; qolganlar — holat kelish vaqti bo'yicha qayta tiklanadi
        const st = leaveFlex || !leaveRules ? { status: 'PRESENT', share: null as number | null } : checkInStatus(tashkentClock(day.checkInAt).minutes, leaveRules);
        await tx.workDay.update({ where: { id: day.id }, data: { status: st.status, share: st.share } });
      }
    });
    await prisma.auditLog.create({
      data: { userId: me.id, entity: 'LeaveRequest', entityId: leave.id, action: approve ? 'APPROVE' : 'REJECT', newValues: { note, ymd: leave.ymd, kind: leave.kind } },
    });
    await notifyUser(leave.employee.userId, {
      title: approve ? 'Arizangiz tasdiqlandi' : 'Arizangiz rad etildi',
      lines: [`Kun: ${leave.ymd}`, ...(note ? [`Izoh: ${note}`] : [])],
      type: 'attendance',
    });
    return res.json({ success: true });
  } catch (e) {
    return fail(res, e, "Arizani ko'rib chiqishda xatolik");
  }
});

/**
 * POST /api/attendance/day — belgini tuzatish yoki "Kelmadi" kunini aniqlash (faqat ops/admin, SABAB bilan).
 *   { employeeId, ymd, status, reason } — status: ON_TIME | LATE_50 | LATE_0 | EARLY_LEAVE | EXCUSED | UNEXCUSED | DAY_OFF
 * Asl kelish/ketish vaqti va selfi o'zgarmaydi; tuzatish jurnalda qoladi (nima edi, nima bo'ldi, kim, sabab).
 */
router.post('/day', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    if (!MANAGE_ROLES.includes(me.role)) throw bad('Belgini faqat operatsion menejer yoki admin tuzatadi', 403);
    const b = req.body || {};
    const allowed = ['PRESENT', 'ON_TIME', 'LATE_50', 'LATE_0', 'EARLY_LEAVE', 'EXCUSED', 'UNEXCUSED', 'DAY_OFF'];
    if (!allowed.includes(b.status)) throw bad("Holat noto'g'ri");
    if (!isYmd(b.ymd) || b.ymd > tashkentClock().ymd) throw bad("Sana noto'g'ri");
    const reason = String(b.reason || '').trim().slice(0, 500);
    if (reason.length < 5) throw bad('Sababini yozing (kamida 5 belgi)');
    const emp = await prisma.employee.findUnique({ where: { id: String(b.employeeId || '') }, select: { id: true } });
    if (!emp) throw bad('Xodim topilmadi', 404);

    const before = await prisma.workDay.findUnique({ where: { employeeId_ymd: { employeeId: emp.id, ymd: b.ymd } } });
    // Erkin ish vaqti: ops kelish/ketish vaqtini ham tuzatadi ("Ketdim" unutilgan kun) — "SS:DD", bo'sh = o'zgarmaydi
    const at = (v: unknown) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? new Date(`${b.ymd}T${v}:00+05:00`) : undefined);
    const inAt = at(b.checkIn);
    const outAt = at(b.checkOut);
    if ((b.checkIn && !inAt) || (b.checkOut && !outAt)) throw bad("Vaqt SS:DD ko'rinishida bo'lishi kerak");
    if (inAt && outAt && outAt <= inAt) throw bad('Ketish vaqti kelish vaqtidan keyin bo\'lishi kerak');
    const data = {
      status: b.status as string, share: b.status === 'PRESENT' ? null : shareOfStatus(b.status), correctedById: me.id, correctedAt: new Date(), correctReason: reason,
      ...(inAt ? { checkInAt: inAt } : {}),
      ...(outAt ? { checkOutAt: outAt } : {}),
    };
    const day = before
      ? await prisma.workDay.update({ where: { id: before.id }, data })
      : await prisma.workDay.create({ data: { employeeId: emp.id, ymd: b.ymd, ...data } });
    await prisma.auditLog.create({
      data: {
        userId: me.id, entity: 'WorkDay', entityId: day.id, action: before ? 'CORRECT' : 'RESOLVE',
        oldValues: before ? { status: before.status, share: before.share, checkIn: hm(before.checkInAt), checkOut: hm(before.checkOutAt) } : undefined,
        newValues: { status: day.status, share: day.share, checkIn: hm(day.checkInAt), checkOut: hm(day.checkOutAt), reason, ymd: b.ymd, employeeId: emp.id },
        ipAddress: clientIp(req),
      },
    });
    return res.json({ id: day.id, status: day.status, share: day.share });
  } catch (e) {
    return fail(res, e, 'Belgini tuzatishda xatolik');
  }
});

export default router;
