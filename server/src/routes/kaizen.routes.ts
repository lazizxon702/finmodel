/**
 * Vazifalar va Kaizen takliflari (egasi, 29.11.2026; TZ 1-bosqich 3-bo'lim — 01.12.2026).
 *   GET    /api/kaizen/people                        — xodimlar (har biriga `canAssign`: vazifa bera olamanmi, yo'qsa — So'rov)
 *   GET    /api/kaizen/links                         — bog'lash uchun hamkorlar (do'konlar) va xodimlar
 *   GET    /api/kaizen/tasks?scope=mine|given|all    — ko'rinadigan vazifalar (ijrochi, beruvchi, kuzatuvchi, tekshiruvchi + bo'ysunuvchilar)
 *   POST   /api/kaizen/tasks                         — yangi vazifa; turi (TASK / REQUEST) serverda tuzilma daraxtidan aniqlanadi
 *   PUT    /api/kaizen/tasks/:id                     — tahrir (faqat beruvchi yoki admin); muddatni surish — sabab bilan, muddat kelmasidan oldin
 *   POST   /api/kaizen/tasks/:id/:action             — accept | reject | start | submit | approve | return | cancel | reopen
 *   POST   /api/kaizen/tasks/:id/due/:op             — propose (ijrochi) | agree | decline (beruvchi)
 *   GET    /api/kaizen/tasks/:id/events              — tarix: kim, qachon, nima o'zgardi
 *   GET/POST /api/kaizen/tasks/:id/comments          — izohlar va fayllar; GET /comments/:cid/file — fayl
 *   GET    /api/kaizen/ideas · POST /ideas · PUT /ideas/:id · POST /ideas/:id/accept|reject|stage
 *   GET    /api/kaizen/stats?from&to&assigneeId&priority&department — xodimlar bo'yicha natija
 *   GET/POST/PUT/DELETE /api/kaizen/templates, POST /templates/seed — takroriy shablonlar (faqat ADMIN)
 */
import { Router, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken } from '../middleware/auth.middleware';
import { formatTashkentDateTime, tashkentDayRange } from '../services/calculation.service';
import { notifyUser } from '../services/notification.service';
import { type OrgEmployee, canAssignTask, loadOrg, managerUserId, visibleUserIds } from '../services/staff.service';
import { runTaskAutomation } from '../services/taskAutomation.service';
import {
  CLOSED_STATUSES,
  IDEA_STAGES,
  NOTE_REQUIRED_ACTIONS,
  RECURRENCES,
  TEMPLATE_SEED,
  TITLE_MAX,
  type TaskAction,
  allowedTaskActions,
  canSeeTask,
  cleanDueTime,
  cleanWhys,
  dueMoveProblem,
  isOverdue,
  isTaskManager,
  lateHours,
  nextDueDate,
  normalizePriority,
  parseDueInput,
  submitProofProblem,
  summarizeTasks,
  taskKindFor,
  taskRoles,
  taskTransition,
  templateRepeatProblem,
} from '../services/kaizen.service';

const router = Router();
router.use(authenticateToken);

type Me = { id: string; role: string; fullName: string };
const str = (v: unknown, max = 2000) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const bad = (message: string, status = 400) => Object.assign(new Error(message), { status });
const fail = (res: Response, e: any, fallback: string) => {
  if (e?.status) return res.status(e.status).json({ error: e.message });
  console.error(fallback, e);
  return res.status(500).json({ error: fallback });
};
const uniq = (ids: (string | null | undefined)[]) => [...new Set(ids.filter(Boolean) as string[])];
/** Bir nechta odamga xabar (o'zimdan tashqari, takrorsiz) */
async function notifyMany(ids: (string | null | undefined)[], exceptId: string | null, notice: { title: string; lines: string[] }) {
  for (const id of uniq(ids)) if (id !== exceptId) await notifyUser(id, notice);
}
const STATUS_UZ: Record<string, string> = {
  YANGI: 'Yangi', QABUL: 'Qabul qilindi', JARAYONDA: 'Jarayonda', TEKSHIRUVDA: 'Tekshiruvda', BAJARILDI: 'Bajarildi',
  QAYTARILDI: 'Qaytarildi', BEKOR: 'Bekor qilindi', RAD: 'Rad etildi',
};

const TASK_INCLUDE = {
  assignee: { select: { id: true, fullName: true, role: true } },
  deal: { select: { id: true, dealNumber: true } },
  idea: { select: { id: true, number: true, title: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.TaskInclude;

async function namesById(ids: (string | null | undefined)[]) {
  const list = uniq(ids);
  if (!list.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } });
  return new Map(users.map((u) => [u.id, u.fullName]));
}
/** Vazifalarni klient uchun boyitadi: ismlar, bog'lamalar, "muddati o'tgan", men bajara oladigan amallar */
async function viewTasks(tasks: any[], me: Me) {
  const names = await namesById(tasks.flatMap((t) => [t.createdById, t.approvedById, t.checkerId, ...(t.watcherIds || [])]));
  const storeIds = uniq(tasks.map((t) => t.storeId));
  const empIds = uniq(tasks.map((t) => t.employeeId));
  const [stores, emps] = await Promise.all([
    storeIds.length ? prisma.store.findMany({ where: { id: { in: storeIds } }, select: { id: true, name: true } }) : [],
    empIds.length ? prisma.employee.findMany({ where: { id: { in: empIds } }, select: { id: true, fullName: true } }) : [],
  ]);
  const storeName = new Map<string, string>(stores.map((s): [string, string] => [s.id, s.name]));
  const empName = new Map<string, string>(emps.map((e): [string, string] => [e.id, e.fullName]));
  const now = new Date();
  return tasks.map((t) => {
    const roles = taskRoles(t, me);
    const open = !CLOSED_STATUSES.includes(t.status);
    return {
      ...t,
      createdByName: t.createdById ? names.get(t.createdById) || null : null,
      approvedByName: t.approvedById ? names.get(t.approvedById) || null : null,
      checkerName: t.checkerId ? names.get(t.checkerId) || null : null,
      watchers: (t.watcherIds || []).map((id: string) => ({ id, fullName: names.get(id) || '—' })),
      storeName: t.storeId ? storeName.get(t.storeId) || null : null,
      employeeName: t.employeeId ? empName.get(t.employeeId) || null : null,
      overdue: isOverdue(t, now),
      commentCount: t._count?.comments ?? 0,
      actions: allowedTaskActions(t, me),
      canEdit: open && (roles.isGiver || me.role === 'ADMIN'),
      canDecideDue: open && !!t.proposedDueDate && (roles.isGiver || me.role === 'ADMIN'),
      canProposeDue: open && t.assigneeId === me.id && !roles.isGiver && !!t.dueDate && new Date(t.dueDate).getTime() > now.getTime(),
    };
  });
}

/** Ko'rinish sharti: null (admin, ops) — hammasi; aks holda o'zimga tegishli + bo'ysunuvchilarim ijrochi bo'lganlar */
function visibleWhere(me: Me, visible: string[] | null): Prisma.TaskWhereInput {
  if (visible === null) return {};
  return { OR: [{ assigneeId: { in: visible } }, { createdById: me.id }, { checkerId: me.id }, { watcherIds: { has: me.id } }] };
}
async function loadTaskFor(me: Me, id: string, org?: OrgEmployee[]) {
  const t = await prisma.task.findUnique({ where: { id }, include: TASK_INCLUDE });
  if (!t) return null;
  return canSeeTask(t, me.id, visibleUserIds(org || (await loadOrg()), me)) ? t : null;
}
/** Tarix ma'lumotini sof JSON'ga aylantiradi (sanalar — ISO matn) */
const json = (d: Record<string, unknown>) => JSON.parse(JSON.stringify(d)) as Prisma.InputJsonValue;
const addEvent = (tx: Prisma.TransactionClient | typeof prisma, taskId: string, userId: string | null, action: string, data?: Record<string, unknown>) =>
  tx.taskEvent.create({ data: { taskId, userId, action, data: data ? json(data) : undefined } });

// ─────────────── Xodimlar va bog'lamalar ───────────────
router.get('/people', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const [users, org, emps] = await Promise.all([
      prisma.user.findMany({ where: { isActive: true }, select: { id: true, fullName: true, role: true }, orderBy: { fullName: 'asc' } }),
      loadOrg(),
      prisma.employee.findMany({ where: { userId: { not: null } }, select: { userId: true, position: true, department: true } }),
    ]);
    const emp = new Map(emps.map((e) => [e.userId!, e]));
    return res.json(
      users.map((u) => ({
        ...u,
        position: emp.get(u.id)?.position || null,
        department: emp.get(u.id)?.department || null,
        canAssign: canAssignTask(org, me, u),
      }))
    );
  } catch (e) {
    return fail(res, e, 'Xodimlarni olishda xatolik');
  }
});

router.get('/links', async (_req: AuthRequest, res: Response) => {
  try {
    const [stores, employees] = await Promise.all([
      prisma.store.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.employee.findMany({ where: { isActive: true }, select: { id: true, fullName: true, position: true }, orderBy: { fullName: 'asc' } }),
    ]);
    return res.json({ stores, employees });
  } catch (e) {
    return fail(res, e, "Bog'lamalarni olishda xatolik");
  }
});

// ─────────────── Vazifalar ───────────────
router.get('/tasks', async (req: AuthRequest, res: Response) => {
  try {
    // Cron yo'q: eslatma, muddat, eskalatsiya, shablon va avto-vazifalar shu yerdan ishga tushadi (o'zi xato tashlamaydi)
    try {
      await runTaskAutomation();
    } catch {
      /* e'tiborsiz */
    }
    const me = req.user!;
    const visible = visibleUserIds(await loadOrg(), me);
    const scope = String(req.query.scope || 'all');
    const where: Prisma.TaskWhereInput =
      scope === 'given' ? { createdById: me.id } : scope === 'mine' ? { assigneeId: me.id } : visibleWhere(me, visible);
    const tasks = await prisma.task.findMany({ where, include: TASK_INCLUDE, orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }], take: 1500 });
    return res.json(await viewTasks(tasks, me));
  } catch (error: any) {
    console.error('kaizen tasks:', error);
    return res.status(500).json({ error: 'Vazifalarni olishda xatolik' });
  }
});

/**
 * Vazifa maydonlarini o'qiydi va tekshiradi.
 *   create — yangi vazifa: nom (≤100), natija mezoni, ijrochi, muddat (sana+vaqt), muhimlik MAJBURIY;
 *   update — faqat yuborilgan maydonlar (muddat va ijrochi alohida — PUT ichida);
 *   idea   — Kaizen taklifidan vazifa (eski yumshoq tartib: faqat nom shart).
 */
async function readTaskBody(b: any, mode: 'create' | 'update' | 'idea') {
  const data: Prisma.TaskUncheckedUpdateInput = {};
  const strict = mode === 'create';
  if (mode !== 'update' || b.title !== undefined) {
    const raw = String(b.title ?? '').trim();
    if (!raw) throw bad('Vazifa nomini yozing');
    if (mode !== 'idea' && raw.length > TITLE_MAX) throw bad(`Vazifa nomi ${TITLE_MAX} belgidan oshmasin`);
    data.title = raw.slice(0, TITLE_MAX);
  }
  if (b.description !== undefined) data.description = str(b.description, 4000);
  if (strict || b.criterion !== undefined) {
    const c = str(b.criterion, 1000);
    if (!c && mode !== 'idea') throw bad('Natija mezonini yozing: nima bajarilgan hisoblanadi');
    data.criterion = c;
  }
  if (strict || b.priority !== undefined) {
    const p = normalizePriority(b.priority);
    if (!p && mode !== 'idea') throw bad('Muhimlikni tanlang: Shoshilinch, Yuqori yoki Oddiy');
    data.priority = p || 'ORTA';
  }
  if (mode !== 'update') {
    const due = parseDueInput(b.dueDate);
    if (!due && strict) throw bad('Muddatni kiriting (sana va vaqt)');
    if (due && strict && due.getTime() <= Date.now()) throw bad("Muddat kelajakda bo'lishi kerak");
    data.dueDate = due;
  }
  if (b.recurrence !== undefined) data.recurrence = (RECURRENCES as readonly string[]).includes(b.recurrence) ? b.recurrence : 'NONE';
  if (b.watcherIds !== undefined) {
    const ids = Array.isArray(b.watcherIds) ? uniq(b.watcherIds.map((x: unknown) => str(x, 64))).slice(0, 30) : [];
    const found = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } }) : [];
    data.watcherIds = found.map((u) => u.id);
  }
  if (b.storeId !== undefined) {
    const id = str(b.storeId, 64);
    if (id && !(await prisma.store.findUnique({ where: { id }, select: { id: true } }))) throw bad('Hamkor topilmadi');
    data.storeId = id;
  }
  if (b.employeeId !== undefined) {
    const id = str(b.employeeId, 64);
    if (id && !(await prisma.employee.findUnique({ where: { id }, select: { id: true } }))) throw bad("Bog'lanadigan xodim topilmadi");
    data.employeeId = id;
  }
  if (b.dealNumber !== undefined) {
    const n = Number(String(b.dealNumber).replace(/\D/g, ''));
    if (n) {
      const d = await prisma.deal.findUnique({ where: { dealNumber: n }, select: { id: true } });
      if (!d) throw bad(`#${n} chek topilmadi`);
      data.dealId = d.id;
    } else data.dealId = null;
  }
  return data;
}

/** Ijrochini tekshiradi va vazifa turini aniqlaydi: bera olsa — TASK, aks holda — So'rov (klient majburlay olmaydi) */
async function resolveAssignee(me: Me, assigneeId: unknown, org: OrgEmployee[]) {
  const id = str(assigneeId, 64);
  if (!id) throw bad('Ijrochini tanlang');
  const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, isActive: true, fullName: true } });
  if (!target || !target.isActive) throw bad('Xodim topilmadi');
  return { target, kind: taskKindFor(canAssignTask(org, me, target)) };
}

router.post('/tasks', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const b = req.body || {};
    const data = await readTaskBody(b, 'create');
    const org = await loadOrg();
    const { target, kind } = await resolveAssignee(me, b.assigneeId, org);
    // Takrorlanish (eski uslub) — faqat admin; doimiy takroriy ishlar uchun shablonlar bor
    if (me.role !== 'ADMIN' || kind === 'REQUEST') data.recurrence = 'NONE';
    const watcherIds = ((data.watcherIds as string[] | undefined) || []).filter((id) => id !== target.id && id !== me.id);
    const t = await prisma.task.create({
      data: {
        ...(data as any), watcherIds, assigneeId: target.id, createdById: me.id, status: 'YANGI', kind,
        events: { create: { userId: me.id, action: 'CREATED', data: json({ kind, assigneeId: target.id, dueDate: data.dueDate, priority: data.priority }) } },
      },
      include: TASK_INCLUDE,
    });
    const lines = [t.title, `${kind === 'REQUEST' ? 'Yubordi' : 'Bergan'}: ${me.fullName}`, `Muddat: ${formatTashkentDateTime(t.dueDate)}`, ...(t.criterion ? [`Natija mezoni: ${t.criterion}`] : [])];
    if (target.id !== me.id) await notifyUser(target.id, { title: kind === 'REQUEST' ? "Sizga so'rov keldi" : 'Sizga yangi vazifa', lines });
    await notifyMany(watcherIds, me.id, { title: 'Siz vazifada kuzatuvchisiz', lines: [...lines, `Ijrochi: ${target.fullName}`] });
    return res.status(201).json((await viewTasks([t], me))[0]);
  } catch (e) {
    return fail(res, e, 'Vazifa yaratishda xatolik');
  }
});

router.put('/tasks/:id', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const org = await loadOrg();
    const t = await loadTaskFor(me, req.params.id, org);
    if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
    if (!taskRoles(t, me).isGiver && me.role !== 'ADMIN') return res.status(403).json({ error: "Vazifani faqat uni bergan odam yoki admin o'zgartiradi" });
    if (CLOSED_STATUSES.includes(t.status)) return res.status(409).json({ error: "Yopilgan vazifa o'zgartirilmaydi" });
    const b = req.body || {};
    const data = await readTaskBody(b, 'update');
    if (me.role !== 'ADMIN') delete data.recurrence;
    const events: { action: string; data: Record<string, unknown> }[] = [];
    const now = new Date();

    // Muddatni surish: faqat muddat kelmasidan oldin va sabab bilan; har surish tarixga yoziladi
    if (b.dueDate !== undefined) {
      const due = parseDueInput(b.dueDate);
      if (!due) throw bad('Muddatni kiriting (sana va vaqt)');
      if (!t.dueDate || due.getTime() !== t.dueDate.getTime()) {
        const reason = str(b.dueReason, 500);
        const problem = dueMoveProblem(t, due, t.dueDate ? reason : reason || '-', now);
        if (problem) throw bad(problem);
        Object.assign(data, { dueDate: due, hourNotifiedAt: null, dueNotifiedAt: null, proposedDueDate: null, proposedDueNote: null });
        events.push({ action: 'DUE_MOVED', data: { from: t.dueDate, to: due, reason } });
      }
    }
    // Ijrochini almashtirish: tur qayta aniqlanadi, vazifa yana "Yangi" bo'ladi
    let newAssignee: { id: string; fullName: string } | null = null;
    if (b.assigneeId !== undefined && str(b.assigneeId, 64) !== t.assigneeId) {
      const { target, kind } = await resolveAssignee(me, b.assigneeId, org);
      newAssignee = target;
      Object.assign(data, {
        assigneeId: target.id, kind, status: 'YANGI', acceptedAt: null, startedAt: null, submittedAt: null,
        acceptNotifiedAt: null, hourNotifiedAt: null, overdueNotifiedAt: null, overdueAt: null, checkerId: null, escalatedAt: null,
      });
      events.push({ action: 'REASSIGNED', data: { from: t.assigneeId, to: target.id, kind } });
    }
    const changed = (['title', 'description', 'criterion', 'priority', 'watcherIds', 'storeId', 'employeeId', 'dealId', 'recurrence'] as const).filter(
      (k) => data[k] !== undefined && JSON.stringify(data[k]) !== JSON.stringify((t as any)[k])
    );
    if (changed.length) events.push({ action: 'EDITED', data: { fields: changed, ...(changed.includes('priority') ? { priority: { from: t.priority, to: data.priority } } : {}) } });

    const u = await prisma.$transaction(async (tx) => {
      const u = await tx.task.update({ where: { id: t.id }, data, include: TASK_INCLUDE });
      for (const e of events) await addEvent(tx, t.id, me.id, e.action, e.data);
      return u;
    });
    if (newAssignee && newAssignee.id !== me.id) await notifyUser(newAssignee.id, { title: 'Sizga vazifa berildi', lines: [u.title, `Bergan: ${me.fullName}`, ...(u.dueDate ? [`Muddat: ${formatTashkentDateTime(u.dueDate)}`] : [])] });
    const moved = events.find((e) => e.action === 'DUE_MOVED');
    if (moved) await notifyMany([u.assigneeId, ...u.watcherIds], me.id, { title: 'Vazifa muddati surildi', lines: [u.title, `Yangi muddat: ${formatTashkentDateTime(u.dueDate)}`, ...(moved.data.reason ? [`Sabab: ${moved.data.reason}`] : [])] });
    return res.json((await viewTasks([u], me))[0]);
  } catch (e) {
    return fail(res, e, 'Vazifani saqlashda xatolik');
  }
});

router.post('/tasks/:id/:action(accept|reject|start|submit|approve|return|cancel|reopen)', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const action = req.params.action as TaskAction;
    const org = await loadOrg();
    const t = await loadTaskFor(me, req.params.id, org);
    if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
    const tr = taskTransition(t, me, action);
    if ('error' in tr) return res.status(403).json({ error: tr.error });
    const note = str(req.body?.note, 2000);
    if (NOTE_REQUIRED_ACTIONS.includes(action) && !note) {
      return res.status(400).json({ error: action === 'return' ? 'Qaytarish sababini yozing' : action === 'cancel' ? 'Bekor qilish sababini yozing' : 'Rad etish sababini yozing' });
    }
    const now = new Date();
    const data: Prisma.TaskUncheckedUpdateInput = { status: tr.status };
    const eventData: Record<string, unknown> = { from: t.status, to: tr.status, ...(note ? { note } : {}) };
    let senderManagerId: string | null = null;

    if (action === 'accept') {
      data.acceptedAt = now;
      // Qabul qilishda ijrochi yangi muddat taklif qilishi mumkin (beruvchi rozi bo'lishi kerak)
      if (req.body?.proposedDueDate) {
        const due = parseDueInput(req.body.proposedDueDate);
        const problem = dueMoveProblem(t, due, note, now);
        if (problem) return res.status(400).json({ error: problem });
        Object.assign(data, { proposedDueDate: due, proposedDueNote: note });
        eventData.proposedDueDate = due;
      }
    }
    if (action === 'reject') {
      // Rad etilgan so'rov YUBORUVCHINING rahbariga boradi (u kuzatuvchi bo'ladi)
      data.rejectReason = note;
      senderManagerId = t.createdById ? managerUserId(org, t.createdById) : null;
      if (senderManagerId) {
        data.watcherIds = uniq([...t.watcherIds, senderManagerId]);
        eventData.sentToManagerId = senderManagerId;
      }
    }
    if (action === 'start') {
      if (!t.startedAt) data.startedAt = now;
      if (!t.acceptedAt) data.acceptedAt = now;
    }
    if (action === 'submit') {
      // Dalil majburiy: izoh matni yoki ijrochining (oxirgi qaytarishdan / boshlanishdan keyingi) izohi yoki fayli
      const lastReturn = await prisma.taskEvent.findFirst({ where: { taskId: t.id, action: 'RETURN' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
      const since = lastReturn?.createdAt || t.startedAt || t.createdAt;
      const proof = note ? 1 : await prisma.taskComment.count({ where: { taskId: t.id, userId: me.id, createdAt: { gte: since } } });
      const problem = submitProofProblem(note, proof > 0);
      if (problem) return res.status(400).json({ error: problem });
      Object.assign(data, { submittedAt: now, lateHours: lateHours(t.dueDate, now), checkerId: null, escalatedAt: null });
      if (note) data.resultNote = note;
      if (!t.startedAt) data.startedAt = now;
      if (!t.acceptedAt) data.acceptedAt = now;
      eventData.lateHours = data.lateHours;
    }
    if (action === 'approve') {
      Object.assign(data, { completedAt: now, approvedById: me.id });
      if (t.lateHours === null) data.lateHours = lateHours(t.dueDate, t.submittedAt || now);
    }
    if (action === 'return') data.returnNote = note;
    if (action === 'cancel') data.cancelReason = note;
    if (action === 'reopen') {
      Object.assign(data, { completedAt: null, approvedById: null, submittedAt: null, acceptedAt: null, checkerId: null, escalatedAt: null, cancelReason: null, acceptNotifiedAt: null });
    }

    const result = await prisma.$transaction(async (tx) => {
      // Poyga himoyasi: holat shu orada o'zgargan bo'lsa — to'xtaymiz
      const claim = await tx.task.updateMany({ where: { id: t.id, status: t.status }, data: { updatedAt: now } });
      if (!claim.count) throw bad("Vazifa holati o'zgargan — sahifani yangilang", 409);
      const u = await tx.task.update({ where: { id: t.id }, data, include: TASK_INCLUDE });
      await addEvent(tx, t.id, me.id, action.toUpperCase(), eventData);
      if (note && action !== 'submit') {
        const label = action === 'return' ? 'Qaytarildi' : action === 'cancel' ? 'Bekor qilindi' : action === 'reject' ? 'Rad etildi' : 'Izoh';
        await tx.taskComment.create({ data: { taskId: t.id, userId: me.id, text: `${label}: ${note}` } });
      }
      let next = null;
      // Takrorlanuvchi (eski uslub) vazifa: tasdiqlangach keyingisi yaratiladi
      if (action === 'approve' && t.recurrence !== 'NONE') {
        const due = nextDueDate(t.dueDate || now, t.recurrence);
        next = await tx.task.create({
          data: {
            title: t.title, description: t.description, criterion: t.criterion, assigneeId: t.assigneeId, assigneeName: t.assigneeName, priority: t.priority,
            dueDate: due, recurrence: t.recurrence, createdById: t.createdById, dealId: t.dealId, ideaId: t.ideaId, status: 'YANGI', kind: t.kind,
            watcherIds: t.watcherIds, storeId: t.storeId, employeeId: t.employeeId,
            events: { create: { userId: null, action: 'CREATED', data: { auto: 'recurrence', fromTaskId: t.id } } },
          },
        });
      }
      // Taklifdan kelgan vazifa: boshlanganda — BAJARILMOQDA, hammasi tasdiqlansa — TEKSHIRUV (natijani o'lchash)
      if (t.ideaId) {
        const idea = await tx.kaizenIdea.findUnique({ where: { id: t.ideaId }, include: { tasks: { select: { status: true } } } });
        if (idea && (action === 'start' || action === 'submit') && idea.stage === 'QABUL') await tx.kaizenIdea.update({ where: { id: idea.id }, data: { stage: 'BAJARILMOQDA' } });
        if (idea && action === 'approve' && ['QABUL', 'BAJARILMOQDA'].includes(idea.stage) && idea.tasks.every((x) => CLOSED_STATUSES.includes(x.status))) {
          await tx.kaizenIdea.update({ where: { id: idea.id }, data: { stage: 'TEKSHIRUV' } });
        }
      }
      return { u, next };
    });

    // Xabarlar: asosiy tomon + kuzatuvchilarga holat o'zgarishi
    const giver = t.createdById;
    const base = [t.title, ...(note ? [note] : [])];
    const told: (string | null)[] = [];
    const tell = async (id: string | null, title: string, lines = base) => {
      if (!id || id === me.id) return;
      told.push(id);
      await notifyUser(id, { title, lines });
    };
    if (action === 'accept') await tell(giver, data.proposedDueDate ? 'Ijrochi yangi muddat taklif qildi' : 'Vazifa qabul qilindi', [t.title, `Ijrochi: ${me.fullName}`, ...(data.proposedDueDate ? [`Taklif: ${formatTashkentDateTime(data.proposedDueDate as Date)}`, `Sabab: ${note}`] : [])]);
    if (action === 'reject') {
      await tell(giver, "So'rovingiz rad etildi", [t.title, `Rad etdi: ${me.fullName}`, `Sabab: ${note}`]);
      await tell(senderManagerId, "Xodimingiz so'rovi rad etildi", [t.title, `Rad etdi: ${me.fullName}`, `Sabab: ${note}`]);
    }
    if (action === 'submit') await tell(giver, 'Vazifa topshirildi — tekshiring', [t.title, `Ijrochi: ${me.fullName}`, ...(note ? [note] : [])]);
    if (action === 'approve') await tell(t.assigneeId, 'Vazifa qabul qilindi');
    if (action === 'return') await tell(t.assigneeId, 'Vazifa qayta ishlashga qaytarildi', [t.title, `Sabab: ${note}`, "Muddat o'zgarmaydi"]);
    if (action === 'cancel') await tell(t.assigneeId, 'Vazifa bekor qilindi', [t.title, `Sabab: ${note}`]);
    if (action === 'reopen') await tell(t.assigneeId, 'Vazifa qayta ochildi');
    await notifyMany(result.u.watcherIds.filter((id) => !told.includes(id)), me.id, {
      title: "Vazifa holati o'zgardi",
      lines: [t.title, `${STATUS_UZ[t.status] || t.status} → ${STATUS_UZ[tr.status]}`, `Kim: ${me.fullName}`, ...(note ? [note] : [])],
    });
    return res.json({ task: (await viewTasks([result.u], me))[0], next: result.next });
  } catch (e) {
    return fail(res, e, "Vazifa holatini o'zgartirishda xatolik");
  }
});

// Muddatni surish (TZ 3.4): ijrochi taklif qiladi, beruvchi rozi bo'ladi yoki rad etadi. Faqat muddat kelmasidan oldin.
router.post('/tasks/:id/due/:op(propose|agree|decline)', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const op = req.params.op as 'propose' | 'agree' | 'decline';
    const t = await loadTaskFor(me, req.params.id);
    if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
    const roles = taskRoles(t, me);
    const now = new Date();
    const note = str(req.body?.note, 500);
    let data: Prisma.TaskUncheckedUpdateInput;
    let event: { action: string; data: Record<string, unknown> };
    if (op === 'propose') {
      if (t.assigneeId !== me.id) return res.status(403).json({ error: 'Yangi muddatni faqat ijrochi taklif qiladi' });
      const due = parseDueInput(req.body?.dueDate);
      const problem = dueMoveProblem(t, due, note, now);
      if (problem) return res.status(400).json({ error: problem });
      data = { proposedDueDate: due, proposedDueNote: note };
      event = { action: 'DUE_PROPOSED', data: { from: t.dueDate, to: due, reason: note } };
    } else {
      if (!roles.isGiver && me.role !== 'ADMIN') return res.status(403).json({ error: 'Muddat taklifini faqat vazifa bergan odam hal qiladi' });
      if (!t.proposedDueDate) return res.status(409).json({ error: "Muddat taklifi yo'q" });
      if (op === 'agree') {
        const problem = dueMoveProblem(t, t.proposedDueDate, t.proposedDueNote || '-', now);
        if (problem) return res.status(400).json({ error: problem });
        data = { dueDate: t.proposedDueDate, proposedDueDate: null, proposedDueNote: null, hourNotifiedAt: null, dueNotifiedAt: null };
        event = { action: 'DUE_MOVED', data: { from: t.dueDate, to: t.proposedDueDate, reason: t.proposedDueNote, proposedBy: t.assigneeId } };
      } else {
        data = { proposedDueDate: null, proposedDueNote: null };
        event = { action: 'DUE_DECLINED', data: { proposed: t.proposedDueDate, ...(note ? { note } : {}) } };
      }
    }
    const u = await prisma.$transaction(async (tx) => {
      const u = await tx.task.update({ where: { id: t.id }, data, include: TASK_INCLUDE });
      await addEvent(tx, t.id, me.id, event.action, event.data);
      return u;
    });
    if (op === 'propose') await notifyMany([t.createdById], me.id, { title: 'Ijrochi yangi muddat taklif qildi', lines: [t.title, `Taklif: ${formatTashkentDateTime(u.proposedDueDate)}`, `Sabab: ${note}`] });
    if (op === 'agree') await notifyMany([t.assigneeId, ...t.watcherIds], me.id, { title: 'Vazifa muddati surildi', lines: [t.title, `Yangi muddat: ${formatTashkentDateTime(u.dueDate)}`] });
    if (op === 'decline') await notifyMany([t.assigneeId], me.id, { title: 'Muddatni surish rad etildi', lines: [t.title, `Muddat o'zgarmadi: ${formatTashkentDateTime(t.dueDate)}`, ...(note ? [note] : [])] });
    return res.json((await viewTasks([u], me))[0]);
  } catch (e) {
    return fail(res, e, 'Muddatni surishda xatolik');
  }
});

// Tarix: kim, qachon, nima o'zgardi
router.get('/tasks/:id/events', async (req: AuthRequest, res: Response) => {
  try {
    const t = await loadTaskFor(req.user!, req.params.id);
    if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
    const list = await prisma.taskEvent.findMany({ where: { taskId: t.id }, orderBy: { createdAt: 'asc' } });
    const ids = list.flatMap((e) => {
      const d = (e.data || {}) as Record<string, any>;
      return [e.userId, d.assigneeId, d.checkerId, d.sentToManagerId, d.proposedBy, typeof d.from === 'string' && e.action === 'REASSIGNED' ? d.from : null, e.action === 'REASSIGNED' ? d.to : null];
    });
    const names = await namesById(ids);
    return res.json(list.map((e) => ({ ...e, userName: e.userId ? names.get(e.userId) || null : null, names: Object.fromEntries(names) })));
  } catch (e) {
    return fail(res, e, 'Tarixni olishda xatolik');
  }
});

router.get('/tasks/:id/comments', async (req: AuthRequest, res: Response) => {
  const t = await loadTaskFor(req.user!, req.params.id);
  if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
  const list = await prisma.taskComment.findMany({
    where: { taskId: t.id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, userId: true, text: true, fileName: true, mimeType: true, size: true, createdAt: true },
  });
  const names = await namesById(list.map((c) => c.userId));
  return res.json(list.map((c) => ({ ...c, userName: c.userId ? names.get(c.userId) || null : null })));
});

const FILE_MAX = 3 * 1024 * 1024;
router.post('/tasks/:id/comments', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const t = await loadTaskFor(me, req.params.id);
    if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
    const text = str(req.body?.text, 4000);
    let file: { name: string; mime: string; data: Buffer } | null = null;
    if (req.body?.dataBase64) {
      const data = Buffer.from(String(req.body.dataBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
      if (data.length > FILE_MAX) return res.status(400).json({ error: "Fayl 3 MB dan katta bo'lmasin" });
      file = { name: String(req.body.fileName || 'fayl').slice(0, 200), mime: String(req.body.mimeType || 'application/octet-stream'), data };
    }
    if (!text && !file) return res.status(400).json({ error: 'Izoh yoki fayl kerak' });
    const c = await prisma.taskComment.create({
      data: { taskId: t.id, userId: me.id, text, fileName: file?.name, mimeType: file?.mime, size: file?.data.length, data: file?.data },
      select: { id: true, userId: true, text: true, fileName: true, mimeType: true, size: true, createdAt: true },
    });
    await notifyMany([t.assigneeId, t.createdById, t.checkerId, ...t.watcherIds], me.id, { title: 'Vazifaga izoh', lines: [t.title, `${me.fullName}: ${text || file?.name || ''}`] });
    return res.status(201).json({ ...c, userName: me.fullName });
  } catch (e) {
    return fail(res, e, 'Izoh yozishda xatolik');
  }
});

router.get('/tasks/:id/comments/:cid/file', async (req: AuthRequest, res: Response) => {
  const t = await loadTaskFor(req.user!, req.params.id);
  if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
  const c = await prisma.taskComment.findFirst({ where: { id: req.params.cid, taskId: t.id }, select: { fileName: true, mimeType: true, data: true } });
  if (!c?.data) return res.status(404).json({ error: "Fayl yo'q" });
  res.setHeader('Content-Type', c.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(c.fileName || 'fayl')}"`);
  return res.send(Buffer.from(c.data));
});

// ─────────────── Kaizen takliflari ───────────────
async function viewIdeas(ideas: any[]) {
  const names = await namesById(ideas.flatMap((i) => [i.authorId, i.reviewerId]));
  return ideas.map((i) => ({ ...i, authorName: i.authorId ? names.get(i.authorId) || null : null, reviewerName: i.reviewerId ? names.get(i.reviewerId) || null : null }));
}
const IDEA_INCLUDE = { tasks: { select: { id: true, title: true, status: true, assigneeId: true, assignee: { select: { fullName: true } } } } } satisfies Prisma.KaizenIdeaInclude;

// Kaizen'da hamma takliflarni hamma ko'radi (ochiqlik)
router.get('/ideas', async (_req: AuthRequest, res: Response) => {
  const ideas = await prisma.kaizenIdea.findMany({ include: IDEA_INCLUDE, orderBy: { createdAt: 'desc' }, take: 500 });
  return res.json(await viewIdeas(ideas));
});

router.post('/ideas', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const b = req.body || {};
    const title = str(b.title, 200);
    const problem = str(b.problem, 4000);
    if (!title || !problem) return res.status(400).json({ error: 'Muammo nomi va tavsifini yozing' });
    const idea = await prisma.kaizenIdea.create({
      data: { title, problem, proposal: str(b.proposal, 4000), whys: cleanWhys(b.whys), rootCause: str(b.rootCause, 2000), authorId: me.id },
      include: IDEA_INCLUDE,
    });
    return res.status(201).json((await viewIdeas([idea]))[0]);
  } catch (e) {
    return fail(res, e, 'Taklif yozishda xatolik');
  }
});

router.put('/ideas/:id', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const idea = await prisma.kaizenIdea.findUnique({ where: { id: req.params.id } });
    if (!idea) return res.status(404).json({ error: 'Taklif topilmadi' });
    const canEdit = isTaskManager(me.role) || (idea.authorId === me.id && idea.stage === 'TAKLIF');
    if (!canEdit) return res.status(403).json({ error: "Taklifni faqat muallif (ko'rib chiqilguncha) yoki rahbar o'zgartiradi" });
    const b = req.body || {};
    const data: Prisma.KaizenIdeaUpdateInput = {};
    if (b.title !== undefined) data.title = str(b.title, 200) || idea.title;
    if (b.problem !== undefined) data.problem = str(b.problem, 4000) || idea.problem;
    if (b.proposal !== undefined) data.proposal = str(b.proposal, 4000);
    if (b.whys !== undefined) data.whys = cleanWhys(b.whys);
    if (b.rootCause !== undefined) data.rootCause = str(b.rootCause, 2000);
    if (b.result !== undefined && isTaskManager(me.role)) data.result = str(b.result, 4000);
    const u = await prisma.kaizenIdea.update({ where: { id: idea.id }, data, include: IDEA_INCLUDE });
    return res.json((await viewIdeas([u]))[0]);
  } catch (e) {
    return fail(res, e, 'Taklifni saqlashda xatolik');
  }
});

// Qabul: rahbar taklifni qabul qiladi va undan vazifa yaratadi (PDCA: Plan)
router.post('/ideas/:id/accept', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    if (!isTaskManager(me.role)) return res.status(403).json({ error: 'Taklifni faqat rahbar qabul qiladi' });
    const idea = await prisma.kaizenIdea.findUnique({ where: { id: req.params.id } });
    if (!idea) return res.status(404).json({ error: 'Taklif topilmadi' });
    if (!['TAKLIF', 'RAD'].includes(idea.stage)) return res.status(409).json({ error: 'Taklif allaqachon qabul qilingan' });
    const b = req.body || {};
    const taskData = await readTaskBody({ title: b.title || idea.title, description: b.description || idea.proposal || idea.problem, dueDate: b.dueDate, priority: b.priority }, 'idea');
    // Ijrochi tanlanmasa — rahbarning o'zi; turi (vazifa / so'rov) tuzilma daraxtidan
    const { target, kind } = await resolveAssignee(me, b.assigneeId || me.id, await loadOrg());
    const { task } = await prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          ...(taskData as any), assigneeId: target.id, kind, createdById: me.id, ideaId: idea.id, status: 'YANGI',
          events: { create: { userId: me.id, action: 'CREATED', data: { kind, assigneeId: target.id, ideaId: idea.id } } },
        },
      });
      await tx.kaizenIdea.update({ where: { id: idea.id }, data: { stage: 'QABUL', reviewerId: me.id, reviewNote: str(b.note, 2000) } });
      return { task };
    });
    if (task.assigneeId && task.assigneeId !== me.id) await notifyUser(task.assigneeId, { title: 'Kaizen taklifi bo\'yicha vazifa', lines: [task.title, `Bergan: ${me.fullName}`] });
    if (idea.authorId && idea.authorId !== me.id) await notifyUser(idea.authorId, { title: 'Taklifingiz qabul qilindi', lines: [idea.title] });
    const u = await prisma.kaizenIdea.findUnique({ where: { id: idea.id }, include: IDEA_INCLUDE });
    return res.json((await viewIdeas([u]))[0]);
  } catch (e) {
    return fail(res, e, 'Taklifni qabul qilishda xatolik');
  }
});

router.post('/ideas/:id/reject', async (req: AuthRequest, res: Response) => {
  const me = req.user!;
  if (!isTaskManager(me.role)) return res.status(403).json({ error: 'Taklifni faqat rahbar rad etadi' });
  const note = str(req.body?.note, 2000);
  if (!note) return res.status(400).json({ error: 'Rad etish sababini yozing' });
  const idea = await prisma.kaizenIdea.findUnique({ where: { id: req.params.id } });
  if (!idea) return res.status(404).json({ error: 'Taklif topilmadi' });
  const u = await prisma.kaizenIdea.update({ where: { id: idea.id }, data: { stage: 'RAD', reviewerId: me.id, reviewNote: note }, include: IDEA_INCLUDE });
  if (idea.authorId && idea.authorId !== me.id) await notifyUser(idea.authorId, { title: 'Taklifingiz rad etildi', lines: [idea.title, note] });
  return res.json((await viewIdeas([u]))[0]);
});

// Bosqichni qo'lda o'zgartirish (rahbar): TEKSHIRUV → JORIY (natija yoziladi) yoki qaytarish
router.post('/ideas/:id/stage', async (req: AuthRequest, res: Response) => {
  const me = req.user!;
  if (!isTaskManager(me.role)) return res.status(403).json({ error: "Bosqichni faqat rahbar o'zgartiradi" });
  const stage = String(req.body?.stage || '');
  if (!(IDEA_STAGES as readonly string[]).includes(stage)) return res.status(400).json({ error: "Bosqich noto'g'ri" });
  const result = str(req.body?.result, 4000);
  if (stage === 'JORIY' && !result) return res.status(400).json({ error: 'Natijani yozing (nima o\'zgardi, qanday standart bo\'ldi)' });
  const idea = await prisma.kaizenIdea.findUnique({ where: { id: req.params.id } });
  if (!idea) return res.status(404).json({ error: 'Taklif topilmadi' });
  const u = await prisma.kaizenIdea.update({ where: { id: idea.id }, data: { stage, ...(result ? { result } : {}), reviewerId: me.id }, include: IDEA_INCLUDE });
  if (stage === 'JORIY' && idea.authorId && idea.authorId !== me.id) await notifyUser(idea.authorId, { title: 'Taklifingiz joriy qilindi', lines: [idea.title, result || ''] });
  return res.json((await viewIdeas([u]))[0]);
});

// ─────────────── Natija ───────────────
// Xodimlar bo'yicha: ochiq vazifalar, muddati o'tgan, davrda o'z vaqtida bajarilganlar ulushi (+ takliflar).
// Ko'rinish tuzilma bo'yicha: admin/ops — hamma; rahbar — o'zi va bo'ysunuvchilari; xodim — o'zi.
router.get('/stats', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const { start, end } = tashkentDayRange(str(req.query.from, 10), str(req.query.to, 10));
    const range = start || end ? { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) } : undefined;
    const visible = visibleUserIds(await loadOrg(), me);
    const emps = await prisma.employee.findMany({ where: { userId: { not: null } }, select: { userId: true, position: true, department: true } });
    const empBy = new Map(emps.map((e) => [e.userId!, e]));
    const department = str(req.query.department, 100);
    const onePerson = str(req.query.assigneeId, 64);
    const priority = normalizePriority(req.query.priority);

    let allowed: string[] | null = visible;
    if (department) {
      const inDep = emps.filter((e) => e.department === department).map((e) => e.userId!);
      allowed = allowed === null ? inDep : allowed.filter((id) => inDep.includes(id));
    }
    if (onePerson) allowed = allowed === null || allowed.includes(onePerson) ? [onePerson] : [];
    const who: Prisma.TaskWhereInput = {
      assigneeId: allowed === null ? { not: null } : { in: allowed },
      ...(priority ? { priority: priority === 'ORTA' ? { in: ['ORTA', 'PAST'] } : priority } : {}),
    };
    const select = { id: true, title: true, assigneeId: true, status: true, priority: true, dueDate: true, completedAt: true, submittedAt: true, lateHours: true, overdueAt: true } as const;
    const [openTasks, doneTasks, lateTasks, ideas] = await Promise.all([
      // Ochiq vazifalar — hozirgi holat (davrga bog'liq emas)
      prisma.task.findMany({ where: { ...who, status: { notIn: CLOSED_STATUSES } }, select }),
      // Bajarilganlar — shu davrda yopilganlar
      prisma.task.findMany({ where: { ...who, status: 'BAJARILDI', ...(range ? { completedAt: range } : {}) }, select }),
      // Kechikishlar daftari: kim, qaysi vazifa, muhimligi, necha soat (davrda muddati o'tganlar)
      prisma.task.findMany({ where: { ...who, OR: [{ lateHours: { gt: 0 } }, { overdueAt: { not: null } }], ...(range ? { dueDate: range } : {}) }, select, orderBy: { dueDate: 'desc' }, take: 300 }),
      prisma.kaizenIdea.findMany({ where: range ? { createdAt: range } : {}, select: { authorId: true, stage: true } }),
    ]);
    const now = new Date();
    const rows = summarizeTasks([...openTasks, ...doneTasks], now);
    const lateSum = new Map<string, number>();
    for (const t of lateTasks) if (t.assigneeId) lateSum.set(t.assigneeId, Math.round(((lateSum.get(t.assigneeId) || 0) + (t.lateHours ?? lateHours(t.dueDate, now) ?? 0)) * 10) / 10);

    const ideaBy = new Map<string, { submitted: number; accepted: number; implemented: number }>();
    for (const i of ideas) {
      const k = i.authorId || '-';
      if (allowed !== null && !allowed.includes(k)) continue;
      const g = ideaBy.get(k) || { submitted: 0, accepted: 0, implemented: 0 };
      g.submitted++;
      if (!['TAKLIF', 'RAD'].includes(i.stage)) g.accepted++;
      if (i.stage === 'JORIY') g.implemented++;
      ideaBy.set(k, g);
    }
    const people = new Set<string>([...rows.map((r) => r.assigneeId || '-'), ...ideaBy.keys()]);
    people.delete('-');
    const names = await namesById([...people, ...lateTasks.map((t) => t.assigneeId)]);
    const empty = { total: 0, open: 0, done: 0, review: 0, inProgress: 0, overdue: 0, onTime: 0, onTimePct: 0 };
    const out = [...people].map((id) => ({
      userId: id,
      fullName: names.get(id) || '—',
      position: empBy.get(id)?.position || null,
      department: empBy.get(id)?.department || null,
      tasks: { ...(rows.find((r) => r.assigneeId === id) || empty), lateHours: lateSum.get(id) || 0 },
      ideas: ideaBy.get(id) || { submitted: 0, accepted: 0, implemented: 0 },
    }));
    const sum = (k: 'total' | 'open' | 'done' | 'overdue' | 'review' | 'onTime') => rows.reduce((a, r) => a + r[k], 0);
    const done = sum('done');
    const ideaList = [...ideaBy.values()];
    const totals = {
      tasks: { total: sum('total'), open: sum('open'), done, overdue: sum('overdue'), review: sum('review'), onTimePct: done ? Math.round((sum('onTime') / done) * 1000) / 10 : 0 },
      ideas: {
        submitted: ideaList.reduce((a, g) => a + g.submitted, 0),
        accepted: ideaList.reduce((a, g) => a + g.accepted, 0),
        implemented: ideaList.reduce((a, g) => a + g.implemented, 0),
      },
    };
    return res.json({
      totals,
      people: out.sort((a, b) => b.tasks.overdue - a.tasks.overdue || b.tasks.open - a.tasks.open || a.fullName.localeCompare(b.fullName)),
      late: lateTasks.map((t) => ({
        id: t.id, title: t.title, assigneeId: t.assigneeId, assigneeName: t.assigneeId ? names.get(t.assigneeId) || '—' : '—', priority: t.priority,
        dueDate: t.dueDate, status: t.status, lateHours: t.lateHours ?? lateHours(t.dueDate, now),
      })),
      departments: [...new Set(emps.filter((e) => visible === null || visible.includes(e.userId!)).map((e) => e.department))].sort(),
    });
  } catch (e) {
    return fail(res, e, 'Natijani olishda xatolik');
  }
});

// ─────────────── Takroriy shablonlar (TZ 3.5) — faqat ADMIN ───────────────
const adminOnly = (req: AuthRequest, res: Response): boolean => {
  if (req.user!.role === 'ADMIN') return true;
  res.status(403).json({ error: 'Shablonlarni faqat admin boshqaradi' });
  return false;
};

async function readTemplateBody(b: any, partial: boolean) {
  const data: Prisma.TaskTemplateUncheckedUpdateInput = {};
  if (!partial || b.title !== undefined) {
    const title = String(b.title ?? '').trim();
    if (!title) throw bad('Shablon nomini yozing');
    if (title.length > TITLE_MAX) throw bad(`Nom ${TITLE_MAX} belgidan oshmasin`);
    data.title = title;
  }
  if (b.description !== undefined) data.description = str(b.description, 4000);
  if (!partial || b.criterion !== undefined) {
    const c = str(b.criterion, 1000);
    if (!c) throw bad('Natija mezonini yozing');
    data.criterion = c;
  }
  if (!partial || b.priority !== undefined) data.priority = normalizePriority(b.priority) || 'ORTA';
  if (!partial || b.repeat !== undefined || b.repeatValue !== undefined) {
    const repeat = String(b.repeat || 'DAILY');
    const value = b.repeatValue === null || b.repeatValue === undefined || b.repeatValue === '' ? null : Number(b.repeatValue);
    const problem = templateRepeatProblem(repeat, value);
    if (problem) throw bad(problem);
    data.repeat = repeat;
    data.repeatValue = repeat === 'WEEKDAY' || repeat === 'MONTHDAY' ? value : null;
  }
  if (!partial || b.dueTime !== undefined) {
    const time = cleanDueTime(b.dueTime ?? '18:00');
    if (!time) throw bad("Muddat vaqti noto'g'ri (masalan 18:00)");
    data.dueTime = time;
  }
  if (!partial || b.assigneeId !== undefined || b.position !== undefined) {
    const assigneeId = str(b.assigneeId, 64);
    const position = str(b.position, 100);
    if (!assigneeId && !position) throw bad('Ijrochi yoki lavozimni tanlang');
    if (assigneeId && !(await prisma.user.findUnique({ where: { id: assigneeId }, select: { id: true } }))) throw bad('Xodim topilmadi');
    // Aniq ijrochi tanlansa — lavozim ishlatilmaydi
    data.assigneeId = assigneeId;
    data.position = assigneeId ? null : position;
  }
  if (b.isActive !== undefined) data.isActive = !!b.isActive;
  return data;
}

async function viewTemplates(list: any[]) {
  const names = await namesById(list.map((x) => x.assigneeId));
  // Lavozim bo'yicha shablon hozir kimga tushishini ko'rsatamiz (yo'q bo'lsa — ogohlantirish)
  const emps = await prisma.employee.findMany({
    where: { isActive: true, status: { not: 'BOSHAGAN' }, userId: { not: null } },
    select: { fullName: true, position: true },
    orderBy: { fullName: 'asc' },
  });
  const byPos = (pos: string) => emps.find((e) => e.position.trim().toLowerCase() === pos.trim().toLowerCase())?.fullName || null;
  return list.map((x) => ({ ...x, assigneeName: x.assigneeId ? names.get(x.assigneeId) || null : x.position ? byPos(x.position) : null }));
}

router.get('/templates', async (req: AuthRequest, res: Response) => {
  try {
    if (!adminOnly(req, res)) return;
    const [list, positions] = await Promise.all([
      prisma.taskTemplate.findMany({ orderBy: [{ isActive: 'desc' }, { title: 'asc' }] }),
      prisma.employee.findMany({ where: { isActive: true }, select: { position: true }, distinct: ['position'], orderBy: { position: 'asc' } }),
    ]);
    return res.json({ templates: await viewTemplates(list), positions: positions.map((p) => p.position).filter(Boolean) });
  } catch (e) {
    return fail(res, e, 'Shablonlarni olishda xatolik');
  }
});

router.post('/templates/seed', async (req: AuthRequest, res: Response) => {
  try {
    if (!adminOnly(req, res)) return;
    const have = new Set((await prisma.taskTemplate.findMany({ select: { title: true } })).map((x) => x.title));
    const fresh = TEMPLATE_SEED.filter((s) => !have.has(s.title));
    if (fresh.length) {
      await prisma.taskTemplate.createMany({
        data: fresh.map((s) => ({ title: s.title, criterion: s.criterion, position: s.position, repeat: s.repeat || 'DAILY', repeatValue: s.repeatValue ?? null, dueTime: '18:00', priority: 'ORTA', createdById: req.user!.id })),
      });
    }
    return res.json({ added: fresh.length, skipped: TEMPLATE_SEED.length - fresh.length });
  } catch (e) {
    return fail(res, e, "Boshlang'ich to'plamni qo'shishda xatolik");
  }
});

router.post('/templates', async (req: AuthRequest, res: Response) => {
  try {
    if (!adminOnly(req, res)) return;
    const data = await readTemplateBody(req.body || {}, false);
    const tpl = await prisma.taskTemplate.create({ data: { ...(data as any), createdById: req.user!.id } });
    return res.status(201).json((await viewTemplates([tpl]))[0]);
  } catch (e) {
    return fail(res, e, 'Shablon yaratishda xatolik');
  }
});

router.put('/templates/:id', async (req: AuthRequest, res: Response) => {
  try {
    if (!adminOnly(req, res)) return;
    const old = await prisma.taskTemplate.findUnique({ where: { id: req.params.id } });
    if (!old) return res.status(404).json({ error: 'Shablon topilmadi' });
    const data = await readTemplateBody(req.body || {}, true);
    const tpl = await prisma.taskTemplate.update({ where: { id: old.id }, data });
    return res.json((await viewTemplates([tpl]))[0]);
  } catch (e) {
    return fail(res, e, 'Shablonni saqlashda xatolik');
  }
});

// O'chirish: shablon yo'qoladi, undan yaratilgan vazifalar joyida qoladi
router.delete('/templates/:id', async (req: AuthRequest, res: Response) => {
  try {
    if (!adminOnly(req, res)) return;
    const r = await prisma.taskTemplate.deleteMany({ where: { id: req.params.id } });
    if (!r.count) return res.status(404).json({ error: 'Shablon topilmadi' });
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, "Shablonni o'chirishda xatolik");
  }
});

export default router;
