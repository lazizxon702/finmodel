import { Router, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken } from '../middleware/auth.middleware';
import { loadOrg, visibleEmployeeIds, wouldCycle } from '../services/staff.service';
import { getWorkRules, saveWorkRules } from '../services/settings.service';
import { WORK_RULE_DEFAULTS, cleanWorkTime, workHoursProblem } from '../services/calculation.service';
import { clientIp } from '../lib/clientIp';

/**
 * Tuzilma (TZ 1-bo'lim): "Xodimlar" ma'lumotnomasi va daraxti; "Sozlamalar" ma'lumotnomasi (TZ 0-bo'lim).
 *   Ko'rish: admin va ops — hammani; qolganlar — o'zi va bo'ysunuvchilari. Oklad va daraja — faqat admin.
 *   Tahrirlash: admin va HR menejer. Har o'zgarish jurnalga yoziladi (kim, nima edi, nima bo'ldi).
 */
const router = Router();
router.use(authenticateToken);

const EDIT_ROLES = ['ADMIN', 'HR_MANAGER'];
const STATUSES = ['SINOVDA', 'ISHLAYDI', 'BOSHAGAN'];
const LEVELS = ['STAJYOR', 'ASOSIY', 'KUCHLI'];

const str = (v: unknown, max = 200) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const fail = (res: Response, e: any, fallback: string) => {
  if (e?.status) return res.status(e.status).json({ error: e.message });
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    return res.status(409).json({ error: 'Bu login boshqa xodimga biriktirilgan' });
  }
  console.error(fallback, e);
  return res.status(500).json({ error: fallback });
};
const bad = (message: string, status = 400) => Object.assign(new Error(message), { status });

const SELECT = {
  id: true, fullName: true, phone: true, telegram: true, position: true, department: true, managerId: true, userId: true,
  weeklyDayOff: true, workStart: true, workEnd: true, hireDate: true, status: true, isActive: true, level: true, baseSalary: true,
} as const;

function view(e: Prisma.EmployeeGetPayload<{ select: typeof SELECT }>, admin: boolean, users: Map<string, { username: string; role: string }>) {
  const u = e.userId ? users.get(e.userId) : undefined;
  return {
    id: e.id,
    fullName: e.fullName,
    phone: e.phone,
    telegram: e.telegram,
    position: e.position,
    department: e.department,
    managerId: e.managerId,
    userId: e.userId,
    username: u?.username || null,
    role: u?.role || null,
    weeklyDayOff: e.weeklyDayOff,
    workStart: e.workStart,
    workEnd: e.workEnd,
    hireDate: e.hireDate,
    status: e.status,
    isActive: e.isActive,
    // Daraja va oklad — faqat admin (CEO) ko'radi
    ...(admin ? { level: e.level, baseSalary: Number(e.baseSalary) } : {}),
  };
}

// GET /api/staff — xodimlar (daraxt klientda managerId bo'yicha yig'iladi)
router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const org = await loadOrg();
    const visible = visibleEmployeeIds(org, me);
    const rows = await prisma.employee.findMany({
      where: visible ? { id: { in: visible } } : {},
      select: SELECT,
      orderBy: { fullName: 'asc' },
    });
    const users = await prisma.user.findMany({ select: { id: true, username: true, role: true } });
    const map = new Map(users.map((u) => [u.id, u]));
    return res.json({
      canEdit: EDIT_ROLES.includes(me.role),
      isAdmin: me.role === 'ADMIN',
      myEmployeeId: org.find((e) => e.userId === me.id)?.id || null,
      employees: rows.map((e) => view(e, me.role === 'ADMIN', map)),
    });
  } catch (e) {
    return fail(res, e, 'Xodimlarni olishda xatolik');
  }
});

// GET /api/staff/users — login biriktirish uchun foydalanuvchilar (tahrirlovchilar)
router.get('/users', async (req: AuthRequest, res: Response) => {
  if (!EDIT_ROLES.includes(req.user!.role)) return res.status(403).json({ error: "Huquqingiz yetarli emas" });
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, username: true, fullName: true, role: true },
    orderBy: { fullName: 'asc' },
  });
  return res.json(users);
});

// ("/rules" yo'llari "/:id" dan OLDIN turishi shart — aks holda PUT /rules xodim ID deb olinadi)
// ─────────────── Sozlamalar ma'lumotnomasi ───────────────
router.get('/rules', async (req: AuthRequest, res: Response) => {
  try {
    if (!['ADMIN', 'COO'].includes(req.user!.role)) return res.status(403).json({ error: 'Huquqingiz yetarli emas' });
    return res.json({ rules: await getWorkRules(true), defaults: WORK_RULE_DEFAULTS, myIp: clientIp(req), canEdit: req.user!.role === 'ADMIN' });
  } catch (e) {
    return fail(res, e, 'Sozlamalarni olishda xatolik');
  }
});

router.put('/rules', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'ADMIN') return res.status(403).json({ error: 'Sozlamalarni faqat admin o\'zgartiradi' });
    return res.json({ rules: await saveWorkRules(req.body || {}, req.user!.id) });
  } catch (e) {
    return fail(res, e, 'Sozlamalarni saqlashda xatolik');
  }
});

async function readBody(b: any, me: { role: string }, existingId: string | null) {
  const data: Prisma.EmployeeUncheckedUpdateInput = {};
  const has = (k: string) => b[k] !== undefined;
  if (!existingId || has('fullName')) {
    const v = str(b.fullName);
    if (!v) throw bad('F.I.Sh. yozilishi shart');
    data.fullName = v;
  }
  if (!existingId || has('position')) {
    const v = str(b.position, 100);
    if (!v) throw bad('Lavozim yozilishi shart');
    data.position = v;
  }
  if (has('phone')) data.phone = str(b.phone, 40);
  if (has('telegram')) data.telegram = str(b.telegram, 60);
  if (has('department')) data.department = str(b.department, 100) || 'Asosiy';
  if (has('weeklyDayOff')) {
    const n = Number(b.weeklyDayOff);
    data.weeklyDayOff = Number.isInteger(n) && n >= 1 && n <= 7 ? n : null;
  }
  // Shaxsiy ish vaqti (bo'sh — umumiy Sozlamalar vaqti)
  for (const k of ['workStart', 'workEnd'] as const) {
    if (!has(k)) continue;
    const r = cleanWorkTime(b[k]);
    if ('error' in r) throw bad(r.error);
    data[k] = r.value;
  }
  if (has('workStart') || has('workEnd')) {
    const cur = existingId && (!has('workStart') || !has('workEnd'))
      ? await prisma.employee.findUnique({ where: { id: existingId }, select: { workStart: true, workEnd: true } })
      : null;
    const start = has('workStart') ? (data.workStart as string | null) : cur?.workStart ?? null;
    const end = has('workEnd') ? (data.workEnd as string | null) : cur?.workEnd ?? null;
    const problem = workHoursProblem(start, end);
    if (problem) throw bad(problem);
  }
  if (has('hireDate') && b.hireDate) {
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(b.hireDate)) ? `${b.hireDate}T09:00:00+05:00` : String(b.hireDate));
    if (isNaN(d.getTime())) throw bad("Ishga qabul sanasi noto'g'ri");
    data.hireDate = d;
  }
  if (has('status')) {
    if (!STATUSES.includes(b.status)) throw bad("Holat noto'g'ri");
    data.status = b.status;
    data.isActive = b.status !== 'BOSHAGAN';
  }
  if (has('userId')) {
    const id = str(b.userId, 64);
    if (id && !(await prisma.user.findUnique({ where: { id }, select: { id: true } }))) throw bad('Login topilmadi');
    data.userId = id;
  }
  if (has('managerId')) {
    const id = str(b.managerId, 64);
    if (id) {
      const org = await loadOrg();
      if (!org.some((e) => e.id === id)) throw bad('Rahbar topilmadi');
      if (existingId && wouldCycle(org, existingId, id)) throw bad("Xodim o'ziga yoki o'z bo'ysunuvchisiga bo'ysuna olmaydi");
    }
    data.managerId = id;
  }
  // Daraja va oklad — faqat admin
  if (me.role === 'ADMIN') {
    if (has('level')) data.level = LEVELS.includes(b.level) ? b.level : null;
    if (has('baseSalary')) {
      const n = Number(String(b.baseSalary).replace(/[\s,]/g, ''));
      if (!Number.isFinite(n) || n < 0) throw bad("Oklad noto'g'ri");
      data.baseSalary = n;
    }
  }
  return data;
}

const users = async () => new Map((await prisma.user.findMany({ select: { id: true, username: true, role: true } })).map((u) => [u.id, u]));

router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    if (!EDIT_ROLES.includes(me.role)) return res.status(403).json({ error: 'Xodim qo\'shish uchun huquqingiz yetarli emas' });
    const data = await readBody(req.body || {}, me, null);
    const created = await prisma.employee.create({ data: data as Prisma.EmployeeUncheckedCreateInput, select: SELECT });
    await prisma.auditLog.create({
      data: { userId: me.id, entity: 'Employee', entityId: created.id, action: 'CREATE', newValues: JSON.parse(JSON.stringify(data)), ipAddress: clientIp(req) },
    });
    // Jarayondan avtomatik vazifa: "Qabul qilish rejasi" — operatsion menejerga (TZ 3.6)
    try {
      const { createOnboardingTask } = await import('../services/taskAutomation.service');
      await createOnboardingTask({ id: created.id, fullName: created.fullName });
    } catch (e: any) {
      console.warn('onboarding task:', e?.message || e);
    }
    return res.status(201).json(view(created, me.role === 'ADMIN', await users()));
  } catch (e) {
    return fail(res, e, 'Xodimni saqlashda xatolik');
  }
});

router.put('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    if (!EDIT_ROLES.includes(me.role)) return res.status(403).json({ error: "Xodimni o'zgartirish uchun huquqingiz yetarli emas" });
    const existing = await prisma.employee.findUnique({ where: { id: req.params.id }, select: SELECT });
    if (!existing) return res.status(404).json({ error: 'Xodim topilmadi' });
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (reason.length < 5) return res.status(400).json({ error: "O'zgartirish sababini yozing (kamida 5 belgi)", code: 'REASON' });
    const data = await readBody(req.body || {}, me, existing.id);
    const updated = await prisma.employee.update({ where: { id: existing.id }, data, select: SELECT });
    const before: Record<string, unknown> = {};
    for (const k of Object.keys(data)) before[k] = (existing as Record<string, unknown>)[k];
    await prisma.auditLog.create({
      data: {
        userId: me.id, entity: 'Employee', entityId: existing.id, action: 'UPDATE',
        oldValues: JSON.parse(JSON.stringify(before)), newValues: { ...JSON.parse(JSON.stringify(data)), reason }, ipAddress: clientIp(req),
      },
    });
    return res.json(view(updated, me.role === 'ADMIN', await users()));
  } catch (e) {
    return fail(res, e, 'Xodimni saqlashda xatolik');
  }
});

// Ishga tushirish uchun boshlang'ich tuzilma (TZ 1-bo'lim jadvali). Ismi bor xodim qayta yaratilmaydi.
const STARTER: { fullName: string; position: string; manager: string | null }[] = [
  { fullName: "Abdullohxo'ja Xo'jayev", position: 'CEO', manager: null },
  { fullName: 'Shoislom', position: 'Moliyachi', manager: "Abdullohxo'ja Xo'jayev" },
  { fullName: 'Jahongir', position: 'Operatsion menejer', manager: "Abdullohxo'ja Xo'jayev" },
  { fullName: "G'anixo'ja", position: "Registratorlar boshlig'i", manager: 'Jahongir' },
  { fullName: "Go'zal", position: 'Registrator', manager: "G'anixo'ja" },
  { fullName: 'Sevinch', position: 'Registrator', manager: "G'anixo'ja" },
  { fullName: 'Lazizxon', position: 'Omborchi', manager: 'Jahongir' },
  { fullName: 'ROP (vakansiya)', position: 'ROP', manager: "Abdullohxo'ja Xo'jayev" },
];
const CALL_POSITION = 'Call-markaz operatori';

router.post('/seed', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    if (me.role !== 'ADMIN') return res.status(403).json({ error: 'Faqat admin' });
    let created = 0;
    const ids = new Map<string, string>();
    for (const s of STARTER) {
      const found = await prisma.employee.findFirst({ where: { fullName: s.fullName }, select: { id: true } });
      if (found) {
        ids.set(s.fullName, found.id);
        continue;
      }
      const e = await prisma.employee.create({
        data: { fullName: s.fullName, position: s.position, managerId: s.manager ? ids.get(s.manager) || null : null, status: 'ISHLAYDI' },
        select: { id: true },
      });
      ids.set(s.fullName, e.id);
      created++;
    }
    // Call-markaz operatorlari: "Jahongirning sobiq agentlari" — Jahongir agent loginiga biriktirilgan faol operator
    // loginlari. Har biri o'z loginiga bog'langan xodim bo'ladi; rahbari — operatsion menejer (ROP kelgach — ROP).
    let operators = 0;
    const jahongir = await prisma.user.findFirst({ where: { username: 'jahongir' }, select: { id: true } });
    const opsId = ids.get('Jahongir') || null;
    if (jahongir) {
      const [ops, linked] = await Promise.all([
        prisma.user.findMany({ where: { parentAgentId: jahongir.id, isActive: true }, select: { id: true, fullName: true } }),
        prisma.employee.findMany({ where: { userId: { not: null } }, select: { userId: true } }),
      ]);
      const taken = new Set(linked.map((e) => e.userId));
      for (const u of ops) {
        if (taken.has(u.id)) continue;
        await prisma.employee.create({
          data: { fullName: u.fullName, position: CALL_POSITION, department: 'Call-markaz', managerId: opsId, userId: u.id, status: 'ISHLAYDI' },
        });
        operators++;
      }
    }
    await prisma.auditLog.create({ data: { userId: me.id, entity: 'Employee', entityId: 'seed', action: 'SEED', newValues: { created, operators } } });
    return res.json({ created: created + operators });
  } catch (e) {
    return fail(res, e, "Boshlang'ich tuzilmani yaratishda xatolik");
  }
});

export default router;
