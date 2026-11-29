/**
 * Vazifalar va Kaizen takliflari (egasi, 29.11.2026).
 *   GET    /api/kaizen/people                       — vazifa berish uchun xodimlar (rahbarlar)
 *   GET    /api/kaizen/tasks?scope=mine|given|all    — vazifalar (rahbar hammasini, xodim o'ziga tegishlisini ko'radi)
 *   POST   /api/kaizen/tasks                         — yangi vazifa (rahbar — istalgan xodimga; xodim — faqat o'ziga)
 *   PUT    /api/kaizen/tasks/:id                     — tahrir (vazifa bergan odam yoki admin)
 *   POST   /api/kaizen/tasks/:id/:action             — start | submit | approve | return | cancel | reopen
 *   GET/POST /api/kaizen/tasks/:id/comments          — izohlar va fayllar; GET /comments/:cid/file — fayl
 *   GET    /api/kaizen/ideas · POST /ideas · PUT /ideas/:id · POST /ideas/:id/accept|reject|stage
 *   GET    /api/kaizen/stats?from&to                 — haftalik/oylik natija (xodimlar, takliflar)
 */
import { Router, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken } from '../middleware/auth.middleware';
import { formatTashkentDateTime, tashkentDayRange } from '../services/calculation.service';
import { notifyUser } from '../services/notification.service';
import {
  IDEA_STAGES,
  RECURRENCES,
  TASK_PRIORITIES,
  type TaskAction,
  cleanWhys,
  isOverdue,
  isTaskManager,
  nextDueDate,
  summarizeTasks,
  taskTransition,
} from '../services/kaizen.service';

const router = Router();
router.use(authenticateToken);

const str = (v: unknown, max = 2000) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const ymdDate = (v: unknown): Date | null => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T18:00:00+05:00`) : new Date(s);
  return isNaN(d.getTime()) ? null : d;
};
const TASK_INCLUDE = {
  assignee: { select: { id: true, fullName: true, role: true } },
  deal: { select: { id: true, dealNumber: true } },
  idea: { select: { id: true, number: true, title: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.TaskInclude;

async function namesById(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter(Boolean) as string[])];
  if (!list.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } });
  return new Map(users.map((u) => [u.id, u.fullName]));
}
async function viewTasks(tasks: any[]) {
  const names = await namesById(tasks.flatMap((t) => [t.createdById, t.approvedById]));
  const now = new Date();
  return tasks.map((t) => ({
    ...t,
    createdByName: t.createdById ? names.get(t.createdById) || null : null,
    approvedByName: t.approvedById ? names.get(t.approvedById) || null : null,
    overdue: isOverdue(t, now),
    commentCount: t._count?.comments ?? 0,
  }));
}

/** Kuniga bir marta: muddati yaqin (24 soat) va o'tgan vazifalar haqida xabar */
async function notifyDueTasksOncePerDay() {
  try {
    const ymd = formatTashkentDateTime(new Date()).slice(0, 10);
    const key = 'task_due_check_ymd';
    const prev = await prisma.appSetting.findUnique({ where: { key } });
    if (prev?.value === ymd) return;
    if (prev) {
      const r = await prisma.appSetting.updateMany({ where: { key, value: prev.value }, data: { value: ymd } });
      if (!r.count) return;
    } else {
      try {
        await prisma.appSetting.create({ data: { key, value: ymd, description: 'Vazifa muddati xabari oxirgi kuni' } });
      } catch {
        return;
      }
    }
    const now = new Date();
    const soon = new Date(now.getTime() + 24 * 3600 * 1000);
    const open = { status: { in: ['YANGI', 'JARAYONDA'] }, assigneeId: { not: null } };
    const dueSoon = await prisma.task.findMany({ where: { ...open, dueDate: { gte: now, lte: soon }, dueNotifiedAt: null } });
    for (const t of dueSoon) {
      await notifyUser(t.assigneeId, { title: 'Vazifa muddati yaqin', lines: [t.title, `Muddat: ${formatTashkentDateTime(t.dueDate!)}`] });
    }
    if (dueSoon.length) await prisma.task.updateMany({ where: { id: { in: dueSoon.map((t) => t.id) } }, data: { dueNotifiedAt: now } });
    const overdue = await prisma.task.findMany({ where: { ...open, dueDate: { lt: now }, overdueNotifiedAt: null } });
    for (const t of overdue) {
      const lines = [t.title, `Muddat o'tdi: ${formatTashkentDateTime(t.dueDate!)}`];
      await notifyUser(t.assigneeId, { title: "Vazifa muddati o'tdi", lines });
      if (t.createdById && t.createdById !== t.assigneeId) await notifyUser(t.createdById, { title: "Berilgan vazifa muddati o'tdi", lines });
    }
    if (overdue.length) await prisma.task.updateMany({ where: { id: { in: overdue.map((t) => t.id) } }, data: { overdueNotifiedAt: now } });
  } catch (e: any) {
    console.warn('notifyDueTasksOncePerDay:', e?.message || e);
  }
}

// ─────────────── Xodimlar ───────────────
router.get('/people', async (req: AuthRequest, res: Response) => {
  const me = req.user!;
  if (!isTaskManager(me.role)) return res.json([{ id: me.id, fullName: me.fullName, role: me.role }]);
  const users = await prisma.user.findMany({ where: { isActive: true }, select: { id: true, fullName: true, role: true }, orderBy: { fullName: 'asc' } });
  return res.json(users);
});

// ─────────────── Vazifalar ───────────────
router.get('/tasks', async (req: AuthRequest, res: Response) => {
  try {
    await notifyDueTasksOncePerDay();
    const me = req.user!;
    const scope = String(req.query.scope || (isTaskManager(me.role) ? 'all' : 'mine'));
    const where: Prisma.TaskWhereInput =
      scope === 'given' ? { createdById: me.id }
      : scope === 'all' && isTaskManager(me.role) ? {}
      : scope === 'mine' ? { assigneeId: me.id }
      : { OR: [{ assigneeId: me.id }, { createdById: me.id }] };
    const tasks = await prisma.task.findMany({ where, include: TASK_INCLUDE, orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }], take: 1000 });
    return res.json(await viewTasks(tasks));
  } catch (error: any) {
    console.error('kaizen tasks:', error);
    return res.status(500).json({ error: 'Vazifalarni olishda xatolik' });
  }
});

async function readTaskBody(b: any, me: { id: string; role: string }, partial: boolean) {
  const data: Prisma.TaskUncheckedUpdateInput = {};
  if (!partial || b.title !== undefined) {
    const title = str(b.title, 200);
    if (!title) throw Object.assign(new Error('Vazifa nomini yozing'), { status: 400 });
    data.title = title;
  }
  if (b.description !== undefined) data.description = str(b.description, 4000);
  if (b.priority !== undefined) data.priority = (TASK_PRIORITIES as readonly string[]).includes(b.priority) ? b.priority : 'ORTA';
  if (b.dueDate !== undefined) data.dueDate = ymdDate(b.dueDate);
  if (b.recurrence !== undefined) data.recurrence = (RECURRENCES as readonly string[]).includes(b.recurrence) ? b.recurrence : 'NONE';
  if (b.assigneeId !== undefined) {
    const id = str(b.assigneeId, 64);
    if (id && !isTaskManager(me.role) && id !== me.id) throw Object.assign(new Error("Vazifani faqat o'zingizga qo'sha olasiz"), { status: 403 });
    if (id && !(await prisma.user.findUnique({ where: { id }, select: { id: true } }))) throw Object.assign(new Error('Xodim topilmadi'), { status: 400 });
    data.assigneeId = id;
  }
  if (b.dealNumber !== undefined) {
    const n = Number(String(b.dealNumber).replace(/\D/g, ''));
    if (n) {
      const d = await prisma.deal.findUnique({ where: { dealNumber: n }, select: { id: true } });
      if (!d) throw Object.assign(new Error(`#${n} chek topilmadi`), { status: 400 });
      data.dealId = d.id;
    } else data.dealId = null;
  }
  return data;
}
const fail = (res: Response, e: any, fallback: string) => {
  if (e?.status) return res.status(e.status).json({ error: e.message });
  console.error(fallback, e);
  return res.status(500).json({ error: fallback });
};

router.post('/tasks', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const data = await readTaskBody(req.body || {}, me, false);
    if (!data.assigneeId) data.assigneeId = me.id;
    const t = await prisma.task.create({ data: { ...(data as any), createdById: me.id, status: 'YANGI' }, include: TASK_INCLUDE });
    if (t.assigneeId && t.assigneeId !== me.id) {
      await notifyUser(t.assigneeId, {
        title: 'Sizga yangi vazifa',
        lines: [t.title, `Bergan: ${me.fullName}`, ...(t.dueDate ? [`Muddat: ${formatTashkentDateTime(t.dueDate)}`] : [])],
      });
    }
    return res.status(201).json((await viewTasks([t]))[0]);
  } catch (e) {
    return fail(res, e, 'Vazifa yaratishda xatolik');
  }
});

async function loadTaskFor(me: { id: string; role: string }, id: string) {
  const t = await prisma.task.findUnique({ where: { id }, include: TASK_INCLUDE });
  if (!t) return null;
  if (isTaskManager(me.role) || t.assigneeId === me.id || t.createdById === me.id) return t;
  return null;
}

router.put('/tasks/:id', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const t = await loadTaskFor(me, req.params.id);
    if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
    if (me.role !== 'ADMIN' && t.createdById !== me.id && !(isTaskManager(me.role) && !t.createdById)) {
      return res.status(403).json({ error: "Vazifani faqat uni bergan odam yoki admin o'zgartiradi" });
    }
    const data = await readTaskBody(req.body || {}, me, true);
    const reassigned = data.assigneeId !== undefined && data.assigneeId !== t.assigneeId;
    const u = await prisma.task.update({ where: { id: t.id }, data: { ...data, ...(reassigned ? { dueNotifiedAt: null, overdueNotifiedAt: null } : {}) }, include: TASK_INCLUDE });
    if (reassigned && u.assigneeId && u.assigneeId !== me.id) await notifyUser(u.assigneeId, { title: 'Sizga vazifa berildi', lines: [u.title, `Bergan: ${me.fullName}`] });
    return res.json((await viewTasks([u]))[0]);
  } catch (e) {
    return fail(res, e, 'Vazifani saqlashda xatolik');
  }
});

router.post('/tasks/:id/:action(start|submit|approve|return|cancel|reopen)', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const action = req.params.action as TaskAction;
    const t = await loadTaskFor(me, req.params.id);
    if (!t) return res.status(404).json({ error: 'Vazifa topilmadi' });
    const tr = taskTransition(t, me, action);
    if ('error' in tr) return res.status(403).json({ error: tr.error });
    const note = str(req.body?.note, 2000);
    if (action === 'return' && !note) return res.status(400).json({ error: 'Qaytarish sababini yozing' });
    const now = new Date();
    const data: Prisma.TaskUncheckedUpdateInput = { status: tr.status };
    if (action === 'start') data.startedAt = now;
    if (action === 'submit') {
      data.submittedAt = now;
      if (note) data.resultNote = note;
      if (!t.startedAt) data.startedAt = now;
    }
    if (action === 'approve') {
      data.completedAt = now;
      data.approvedById = me.id;
    }
    if (action === 'return') data.returnNote = note;
    if (action === 'reopen') Object.assign(data, { completedAt: null, approvedById: null, submittedAt: null });

    const result = await prisma.$transaction(async (tx) => {
      const u = await tx.task.update({ where: { id: t.id }, data, include: TASK_INCLUDE });
      if (note && action !== 'submit') await tx.taskComment.create({ data: { taskId: t.id, userId: me.id, text: `${action === 'return' ? 'Qaytarildi' : 'Izoh'}: ${note}` } });
      let next = null;
      // Takrorlanuvchi vazifa: tasdiqlangach keyingisi yaratiladi
      if (action === 'approve' && t.recurrence !== 'NONE') {
        const due = nextDueDate(t.dueDate || now, t.recurrence);
        next = await tx.task.create({
          data: {
            title: t.title, description: t.description, assigneeId: t.assigneeId, assigneeName: t.assigneeName, priority: t.priority,
            dueDate: due, recurrence: t.recurrence, createdById: t.createdById, dealId: t.dealId, ideaId: t.ideaId, status: 'YANGI',
          },
        });
      }
      // Taklifdan kelgan vazifa: boshlanganda — BAJARILMOQDA, hammasi tasdiqlansa — TEKSHIRUV (natijani o'lchash)
      if (t.ideaId) {
        const idea = await tx.kaizenIdea.findUnique({ where: { id: t.ideaId }, include: { tasks: { select: { status: true } } } });
        if (idea && (action === 'start' || action === 'submit') && idea.stage === 'QABUL') await tx.kaizenIdea.update({ where: { id: idea.id }, data: { stage: 'BAJARILMOQDA' } });
        if (idea && action === 'approve' && ['QABUL', 'BAJARILMOQDA'].includes(idea.stage) && idea.tasks.every((x) => x.status === 'BAJARILDI' || x.status === 'BEKOR')) {
          await tx.kaizenIdea.update({ where: { id: idea.id }, data: { stage: 'TEKSHIRUV' } });
        }
      }
      return { u, next };
    });

    const who = t.createdById && t.createdById !== me.id ? t.createdById : null;
    if (action === 'submit' && who) await notifyUser(who, { title: 'Vazifa topshirildi — tekshiring', lines: [t.title, `Ijrochi: ${me.fullName}`, ...(note ? [note] : [])] });
    if ((action === 'approve' || action === 'return') && t.assigneeId && t.assigneeId !== me.id) {
      await notifyUser(t.assigneeId, { title: action === 'approve' ? 'Vazifa qabul qilindi' : 'Vazifa qaytarildi', lines: [t.title, ...(note ? [note] : [])] });
    }
    return res.json({ task: (await viewTasks([result.u]))[0], next: result.next });
  } catch (e) {
    return fail(res, e, 'Vazifa holatini o\'zgartirishda xatolik');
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
    const other = [t.assigneeId, t.createdById].find((x) => x && x !== me.id);
    if (other) await notifyUser(other, { title: 'Vazifaga izoh', lines: [t.title, `${me.fullName}: ${text || file?.name || ''}`] });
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
    const taskData = await readTaskBody({ title: b.title || idea.title, description: b.description || idea.proposal || idea.problem, assigneeId: b.assigneeId, dueDate: b.dueDate, priority: b.priority }, me, false);
    const { task } = await prisma.$transaction(async (tx) => {
      const task = await tx.task.create({ data: { ...(taskData as any), assigneeId: taskData.assigneeId || me.id, createdById: me.id, ideaId: idea.id, status: 'YANGI' } });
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
router.get('/stats', async (req: AuthRequest, res: Response) => {
  try {
    const me = req.user!;
    const { start, end } = tashkentDayRange(str(req.query.from, 10), str(req.query.to, 10));
    const range = start || end ? { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) } : undefined;
    const taskWhere: Prisma.TaskWhereInput = { assigneeId: { not: null }, ...(range ? { createdAt: range } : {}), ...(isTaskManager(me.role) ? {} : { assigneeId: me.id }) };
    const [tasks, ideas] = await Promise.all([
      prisma.task.findMany({ where: taskWhere, select: { assigneeId: true, status: true, dueDate: true, completedAt: true } }),
      prisma.kaizenIdea.findMany({ where: range ? { createdAt: range } : {}, select: { authorId: true, stage: true } }),
    ]);
    const rows = summarizeTasks(tasks);
    const ideaBy = new Map<string, { submitted: number; accepted: number; implemented: number }>();
    for (const i of ideas) {
      const k = i.authorId || '-';
      const g = ideaBy.get(k) || { submitted: 0, accepted: 0, implemented: 0 };
      g.submitted++;
      if (!['TAKLIF', 'RAD'].includes(i.stage)) g.accepted++;
      if (i.stage === 'JORIY') g.implemented++;
      ideaBy.set(k, g);
    }
    const names = await namesById([...rows.map((r) => r.assigneeId), ...[...ideaBy.keys()].filter((k) => k !== '-')]);
    const people = new Set<string>([...rows.map((r) => r.assigneeId || '-'), ...ideaBy.keys()]);
    const out = [...people].filter((k) => k !== '-').map((id) => {
      const t = rows.find((r) => r.assigneeId === id) || { total: 0, done: 0, review: 0, inProgress: 0, overdue: 0, onTime: 0, onTimePct: 0 };
      const i = ideaBy.get(id) || { submitted: 0, accepted: 0, implemented: 0 };
      return { userId: id, fullName: names.get(id) || '—', tasks: t, ideas: i };
    });
    const totals = {
      tasks: rows.reduce((a, r) => ({ total: a.total + r.total, done: a.done + r.done, overdue: a.overdue + r.overdue, review: a.review + r.review }), { total: 0, done: 0, overdue: 0, review: 0 }),
      ideas: { submitted: ideas.length, accepted: ideas.filter((i) => !['TAKLIF', 'RAD'].includes(i.stage)).length, implemented: ideas.filter((i) => i.stage === 'JORIY').length },
    };
    return res.json({ totals, people: out.sort((a, b) => b.tasks.done + b.ideas.implemented - (a.tasks.done + a.ideas.implemented)) });
  } catch (e) {
    return fail(res, e, 'Natijani olishda xatolik');
  }
});

export default router;
