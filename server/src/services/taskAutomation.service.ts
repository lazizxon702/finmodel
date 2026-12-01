/**
 * Vazifalar avtomatikasi (TZ 1-bosqich, 3.3–3.6): eslatmalar, muddati o'tgan belgisi, eskalatsiya,
 * takroriy shablonlardan vazifa yaratish va jarayondan avtomatik vazifalar.
 *
 * Hostingda cron yo'q — `runTaskAutomation()` `GET /api/kaizen/tasks` dan chaqiriladi: bitta jarayonda
 * 5 daqiqada ko'pi bilan bir marta + AppSetting `task_automation_at` (parallel serverless nusxalar ikki marta ishlamasin).
 * Hamma raqamlar "Sozlamalar" ma'lumotnomasidan (getWorkRules) olinadi. HECH QACHON xato tashlamaydi.
 */
import { prisma } from '../lib/prisma';
import { formatTashkentDateTime, oldestUnpaidDebtDate, summarizeLedger } from './calculation.service';
import { notifyUser } from './notification.service';
import { getWorkRules } from './settings.service';
import { loadOrg, managerUserId, opsUserIds } from './staff.service';
import { AUTO_TASK_FROM_YMD, WORKING_STATUSES, autoKeys, ruleNumber, tashkentDue, tashkentYmd, templateDueOn } from './kaizen.service';

const RUN_EVERY_MS = 5 * 60 * 1000;
const GUARD_KEY = 'task_automation_at';
const HOUR = 3600 * 1000;
let lastRunAt = 0;

const warn = (where: string, e: any) => console.warn(`taskAutomation ${where}:`, e?.message || e);
const uniq = (ids: (string | null | undefined)[]) => [...new Set(ids.filter(Boolean) as string[])];
async function notifyMany(ids: (string | null | undefined)[], notice: { title: string; lines: string[] }) {
  for (const id of uniq(ids)) await notifyUser(id, notice);
}

/** Bazadagi vaqt belgisi orqali navbatni oladi: 5 daqiqa ichida boshqa nusxa ishlagan bo'lsa — false */
async function claimRun(now: Date): Promise<boolean> {
  const prev = await prisma.appSetting.findUnique({ where: { key: GUARD_KEY } });
  const value = now.toISOString();
  if (!prev) {
    try {
      await prisma.appSetting.create({ data: { key: GUARD_KEY, value, description: 'Vazifalar avtomatikasi oxirgi ishlagan vaqt' } });
      return true;
    } catch {
      return false;
    }
  }
  const prevMs = new Date(prev.value).getTime();
  if (!isNaN(prevMs) && now.getTime() - prevMs < RUN_EVERY_MS) return false;
  const r = await prisma.appSetting.updateMany({ where: { key: GUARD_KEY, value: prev.value }, data: { value } });
  return r.count > 0;
}

/** Davriy ishlarning hammasi. `force` — testlar va qo'lda ishga tushirish uchun (navbat tekshiruvisiz). */
export async function runTaskAutomation(opts: { force?: boolean; now?: Date } = {}): Promise<void> {
  try {
    const now = opts.now || new Date();
    if (!opts.force) {
      if (Date.now() - lastRunAt < RUN_EVERY_MS) return;
      lastRunAt = Date.now();
      if (!(await claimRun(now))) return;
    }
    const rules = await getWorkRules();
    const steps: [string, () => Promise<unknown>][] = [
      ['templates', () => generateTemplateTasks(now)],
      ['acceptReminders', () => remindNotAccepted(now, ruleNumber(rules.taskAcceptHours, 2))],
      ['dueReminders', () => remindBeforeDue(now, ruleNumber(rules.taskRemindMinutes, 60))],
      ['overdue', () => flagOverdue(now)],
      ['escalation', () => escalateUnchecked(now, ruleNumber(rules.taskCheckHours, 24))],
      ['goodsTasks', () => createGoodsTasks(now, ruleNumber(rules.dealGoodsDays, 3))],
      ['stageTasks', () => createStageTasks(now, ruleNumber(rules.dealStageMinutes, 30))],
      // Kelishilgan to'lov muddati Sozlamalarda kiritilgan bo'lsagina ishlaydi ("muddat ERPda bo'lsa")
      ['partnerPayTasks', () => (rules.partnerPayDays ? createPartnerPayTasks(now, ruleNumber(rules.partnerPayDays, 0)) : Promise.resolve())],
    ];
    for (const [name, fn] of steps) {
      try {
        await fn();
      } catch (e) {
        warn(name, e);
      }
    }
  } catch (e) {
    warn('run', e);
  }
}

// ─────────────── Takroriy shablonlar (3.5) ───────────────
/** Lavozim bo'yicha ijrochi: shu lavozimdagi faol, loginli xodim (bir nechta bo'lsa — ro'yxatdagi birinchisi) */
async function resolveTemplateAssignee(tpl: { assigneeId: string | null; position: string | null }): Promise<string | null> {
  if (tpl.assigneeId) {
    const u = await prisma.user.findFirst({ where: { id: tpl.assigneeId, isActive: true }, select: { id: true } });
    return u?.id || null;
  }
  const pos = String(tpl.position || '').trim();
  if (!pos) return null;
  const e = await prisma.employee.findFirst({
    where: { position: { equals: pos, mode: 'insensitive' }, isActive: true, status: { not: 'BOSHAGAN' }, userId: { not: null }, },
    orderBy: { fullName: 'asc' },
    select: { userId: true },
  });
  return e?.userId || null;
}

/** Kuniga bir marta (Toshkent kuni): bugunga tegishli shablonlardan vazifa yaratadi. Yaratilganlar soni. */
export async function generateTemplateTasks(now: Date = new Date()): Promise<number> {
  const ymd = tashkentYmd(now);
  const templates = await prisma.taskTemplate.findMany({ where: { isActive: true, OR: [{ lastGeneratedYmd: null }, { lastGeneratedYmd: { not: ymd } }] } });
  let created = 0;
  for (const tpl of templates) {
    if (!templateDueOn(tpl, ymd)) continue;
    // Poyga himoyasi: bugungi kunni faqat bitta nusxa "egallaydi"
    const claim = await prisma.taskTemplate.updateMany({
      where: { id: tpl.id, OR: [{ lastGeneratedYmd: null }, { lastGeneratedYmd: { not: ymd } }] },
      data: { lastGeneratedYmd: ymd },
    });
    if (!claim.count) continue;
    const assigneeId = await resolveTemplateAssignee(tpl);
    if (!assigneeId) {
      console.warn(`taskAutomation: shablon "${tpl.title}" uchun ijrochi topilmadi (lavozim: ${tpl.position || '—'}) — o'tkazib yuborildi`);
      continue;
    }
    const due = tashkentDue(ymd, tpl.dueTime);
    const task = await prisma.task.create({
      data: {
        title: tpl.title, description: tpl.description, criterion: tpl.criterion, assigneeId, priority: tpl.priority,
        dueDate: due, status: 'YANGI', kind: 'TASK', createdById: tpl.createdById, templateId: tpl.id,
        events: { create: { userId: null, action: 'CREATED', data: { auto: 'template', templateId: tpl.id } } },
      },
    });
    created++;
    await notifyUser(assigneeId, { title: 'Sizga yangi vazifa (takroriy)', lines: [task.title, `Muddat: ${formatTashkentDateTime(due)}`, `Natija mezoni: ${tpl.criterion}`] });
  }
  return created;
}

// ─────────────── Eslatmalar (3.3, 3.7) ───────────────
/** Yangi vazifa belgilangan soat ichida qabul qilinmasa — ijrochi va beruvchiga bir marta eslatma */
async function remindNotAccepted(now: Date, hours: number) {
  const list = await prisma.task.findMany({
    where: { status: 'YANGI', assigneeId: { not: null }, acceptNotifiedAt: null, createdAt: { lt: new Date(now.getTime() - hours * HOUR) } },
    take: 200,
  });
  for (const t of list) {
    const claim = await prisma.task.updateMany({ where: { id: t.id, acceptNotifiedAt: null }, data: { acceptNotifiedAt: now } });
    if (!claim.count) continue;
    await notifyUser(t.assigneeId, { title: 'Vazifa hali qabul qilinmagan', lines: [t.title, `Berilgan: ${formatTashkentDateTime(t.createdAt)}`, 'Vazifani oching va qabul qiling'] });
    if (t.createdById && t.createdById !== t.assigneeId) {
      await notifyUser(t.createdById, { title: 'Bergan vazifangiz qabul qilinmadi', lines: [t.title, `${hours} soatdan beri qabul qilinmagan`] });
    }
  }
}

/** Muddatdan belgilangan daqiqa oldin — ijrochiga (va kuzatuvchilarga) bir marta eslatma */
async function remindBeforeDue(now: Date, minutes: number) {
  const list = await prisma.task.findMany({
    where: { status: { in: WORKING_STATUSES }, assigneeId: { not: null }, hourNotifiedAt: null, dueDate: { gt: now, lte: new Date(now.getTime() + minutes * 60000) } },
    take: 200,
  });
  for (const t of list) {
    const claim = await prisma.task.updateMany({ where: { id: t.id, hourNotifiedAt: null }, data: { hourNotifiedAt: now } });
    if (!claim.count) continue;
    await notifyMany([t.assigneeId, ...t.watcherIds], { title: 'Vazifa muddati yaqin', lines: [t.title, `Muddat: ${formatTashkentDateTime(t.dueDate!)}`] });
  }
}

// ─────────────── Muddati o'tgan (3.4) ───────────────
/** Muddat keldi, vazifa esa topshirilmagan → "Muddati o'tgan" belgisi; ijrochi va uning rahbariga bir marta xabar */
async function flagOverdue(now: Date) {
  const list = await prisma.task.findMany({ where: { status: { in: WORKING_STATUSES }, overdueAt: null, dueDate: { lt: now } }, take: 300 });
  if (!list.length) return;
  const org = await loadOrg();
  for (const t of list) {
    const claim = await prisma.task.updateMany({ where: { id: t.id, overdueAt: null }, data: { overdueAt: now, overdueNotifiedAt: t.overdueNotifiedAt || now } });
    if (!claim.count) continue;
    await prisma.taskEvent.create({ data: { taskId: t.id, userId: null, action: 'OVERDUE', data: { dueDate: t.dueDate?.toISOString() } } });
    // Eski tartibda allaqachon xabar berilgan vazifalar uchun qayta xabar yuborilmaydi
    if (t.overdueNotifiedAt || !t.assigneeId) continue;
    const lines = [t.title, `Muddat o'tdi: ${formatTashkentDateTime(t.dueDate!)}`];
    await notifyUser(t.assigneeId, { title: "Vazifa muddati o'tdi", lines });
    await notifyMany([managerUserId(org, t.assigneeId), ...t.watcherIds].filter((id) => id !== t.assigneeId), { title: "Xodim vazifasining muddati o'tdi", lines });
  }
}

// ─────────────── Eskalatsiya (3.3) ───────────────
/** Beruvchi tekshiruvdagi vazifani belgilangan soat ichida tekshirmasa — tekshiruv operatsion menejerga o'tadi */
async function escalateUnchecked(now: Date, hours: number) {
  const list = await prisma.task.findMany({
    where: { status: 'TEKSHIRUVDA', escalatedAt: null, submittedAt: { lt: new Date(now.getTime() - hours * HOUR) } },
    take: 200,
  });
  if (!list.length) return;
  const ops = await opsUserIds();
  for (const t of list) {
    // Tekshiruvchi ijrochining o'zi yoki beruvchining o'zi bo'lmasin
    const checkerId = ops.find((id) => id !== t.assigneeId && id !== t.createdById);
    if (!checkerId) continue;
    const claim = await prisma.task.updateMany({ where: { id: t.id, status: 'TEKSHIRUVDA', escalatedAt: null }, data: { checkerId, escalatedAt: now } });
    if (!claim.count) continue;
    await prisma.taskEvent.create({ data: { taskId: t.id, userId: null, action: 'ESCALATED', data: { checkerId, hours } } });
    await notifyUser(checkerId, { title: 'Tekshiruv sizga o\'tdi', lines: [t.title, `Beruvchi ${hours} soat ichida tekshirmadi — vazifani siz tekshiring`] });
    if (t.createdById) await notifyUser(t.createdById, { title: 'Tekshiruv operatsion menejerga o\'tdi', lines: [t.title, `Siz ${hours} soat ichida tekshirmadingiz`] });
  }
}

// ─────────────── Jarayondan avtomatik vazifalar (3.6) ───────────────
interface AutoTaskInput {
  autoKey: string;
  title: string;
  criterion: string;
  priority: string;
  dueDate: Date;
  dealId?: string | null;
  employeeId?: string | null;
  description?: string | null;
}
/** Operatsion menejerga avtomatik vazifa (autoKey bo'yicha takrorlanmaydi). Yaratilsa — vazifa, bor bo'lsa — null. */
async function createAutoTask(input: AutoTaskInput, opsId?: string | null) {
  const assigneeId = opsId === undefined ? (await opsUserIds())[0] || null : opsId;
  if (!assigneeId) return null;
  if (await prisma.task.findUnique({ where: { autoKey: input.autoKey }, select: { id: true } })) return null;
  try {
    const task = await prisma.task.create({
      data: {
        ...input, assigneeId, createdById: null, kind: 'TASK', status: 'YANGI',
        events: { create: { userId: null, action: 'CREATED', data: { auto: input.autoKey } } },
      },
    });
    await notifyUser(assigneeId, { title: 'Avtomatik vazifa', lines: [task.title, `Muddat: ${formatTashkentDateTime(task.dueDate!)}`] });
    return task;
  } catch (e: any) {
    if (e?.code === 'P2002') return null; // boshqa nusxa ulgurgan
    throw e;
  }
}

const autoCutoff = () => new Date(`${AUTO_TASK_FROM_YMD}T00:00:00+05:00`);

/** (a) Tasdiqlangan chek bo'yicha tovar belgilangan kunda kelmagan → "Do'kon bilan hal qilish" */
async function createGoodsTasks(now: Date, days: number) {
  const deals = await prisma.deal.findMany({
    where: { approvalStatus: 'APPROVED', status: { in: ['PENDING', 'NEED_TO_BUY'] }, date: { gte: autoCutoff(), lt: new Date(now.getTime() - days * 24 * HOUR) } },
    select: { id: true, dealNumber: true },
    take: 300,
  });
  if (!deals.length) return;
  const have = new Set((await prisma.task.findMany({ where: { autoKey: { in: deals.map((d) => autoKeys.goods(d.id)) } }, select: { autoKey: true } })).map((t) => t.autoKey));
  const ops = (await opsUserIds())[0] || null;
  for (const d of deals) {
    if (have.has(autoKeys.goods(d.id))) continue;
    await createAutoTask({
      autoKey: autoKeys.goods(d.id),
      title: `Do'kon bilan hal qilish: chek №${d.dealNumber}`,
      criterion: "Tovar omborga qabul qilingan yoki do'kon bilan aniq kelish sanasi kelishilgan (izohda yozilgan)",
      description: `Chek №${d.dealNumber} bo'yicha tovar ${days} kundan beri kelmagan.`,
      priority: 'YUQORI',
      dueDate: new Date(now.getTime() + 24 * HOUR),
      dealId: d.id,
    }, ops);
  }
}

/**
 * (c) Hamkor kelishilgan muddatda to'lamadi → "Hamkordan to'lovni undirish" — moliyachiga (CFO), muddat 1 kun.
 * Har bir do'kon (va Trust) daftari bo'yicha: bizga qarzi bor va eng eski to'lanmagan qarz `days` kundan eski bo'lsa.
 * Kalit eng eski qarz sanasi bilan — o'sha qarz yopilmaguncha vazifa takror yaratilmaydi.
 */
async function createPartnerPayTasks(now: Date, days: number) {
  if (!days) return;
  const limit = new Date(now.getTime() - days * 24 * HOUR);
  const [storeRows, stores, trustRows, cfo] = await Promise.all([
    prisma.storeLedgerEntry.findMany({ select: { storeId: true, type: true, amount: true, dateTime: true } }),
    prisma.store.findMany({ select: { id: true, name: true } }),
    prisma.trustLedgerEntry.findMany({ select: { type: true, amount: true, dateTime: true } }),
    prisma.user.findFirst({ where: { role: 'CFO', isActive: true }, select: { id: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  const assignee = cfo?.id || (await opsUserIds())[0] || null;
  const ledgers: { key: string; name: string; entries: { type: string; amount: number; dateTime: Date }[] }[] = stores.map((s) => ({
    key: s.id,
    name: s.name,
    entries: storeRows.filter((r) => r.storeId === s.id).map((r) => ({ type: r.type, amount: Number(r.amount), dateTime: r.dateTime })),
  }));
  ledgers.push({ key: 'trust', name: 'Trust', entries: trustRows.map((r) => ({ type: r.type, amount: Number(r.amount), dateTime: r.dateTime })) });
  for (const l of ledgers) {
    const balance = summarizeLedger(l.entries).balance;
    if (balance < 1) continue; // bizga qarzi yo'q
    const oldest = oldestUnpaidDebtDate(l.entries);
    if (!oldest || oldest.getTime() > limit.getTime()) continue;
    await createAutoTask({
      autoKey: `partnerpay:${l.key}:${tashkentYmd(oldest)}`,
      title: `Hamkordan to'lovni undirish: ${l.name}`.slice(0, 100),
      criterion: "Hamkor qarzni to'lagan (DDSga kirim yozilgan) yoki aniq to'lov sanasi kelishilgan va izohda yozilgan",
      description: `${l.name}: qarz qoldig'i ${Math.round(balance).toLocaleString('ru-RU')} so'm; eng eski to'lanmagan qarz ${formatTashkentDateTime(oldest).slice(0, 10)} dan — kelishilgan ${days} kunlik muddat o'tgan.`,
      priority: 'YUQORI',
      dueDate: new Date(now.getTime() + 24 * HOUR),
    }, assignee);
  }
}

/** (b) Chek tasdiq kutishda belgilangan daqiqadan ortiq turibdi → "Chekni harakatga keltirish" */
async function createStageTasks(now: Date, minutes: number) {
  const deals = await prisma.deal.findMany({
    where: { approvalStatus: 'PENDING_APPROVAL', date: { gte: autoCutoff() }, createdAt: { lt: new Date(now.getTime() - minutes * 60000) } },
    select: { id: true, dealNumber: true },
    take: 300,
  });
  if (!deals.length) return;
  const have = new Set((await prisma.task.findMany({ where: { autoKey: { in: deals.map((d) => autoKeys.stage(d.id)) } }, select: { autoKey: true } })).map((t) => t.autoKey));
  const ops = (await opsUserIds())[0] || null;
  for (const d of deals) {
    if (have.has(autoKeys.stage(d.id))) continue;
    await createAutoTask({
      autoKey: autoKeys.stage(d.id),
      title: `Chekni harakatga keltirish: chek №${d.dealNumber}`,
      criterion: 'Chek tasdiqlangan yoki rad etilgan (sababi yozilgan)',
      description: `Chek №${d.dealNumber} ${minutes} daqiqadan ortiq tasdiq kutmoqda.`,
      priority: 'SHOSHILINCH',
      dueDate: new Date(now.getTime() + minutes * 60000),
      dealId: d.id,
    }, ops);
  }
}

/** (d) Yangi xodim qo'shildi → operatsion menejerga qabul qilish rejasi (+4 kun). Xato tashlamaydi. */
export async function createOnboardingTask(employee: { id: string; fullName: string }) {
  try {
    return await createAutoTask({
      autoKey: autoKeys.onboard(employee.id),
      title: `Qabul qilish rejasi: shartnoma, yo'riqnoma, o'qitish — ${employee.fullName}`.slice(0, 200),
      criterion: "Shartnoma imzolangan, lavozim yo'riqnomasi tanishtirilgan, o'qitish o'tkazilgan (har biri izohda belgilangan)",
      priority: 'YUQORI',
      dueDate: new Date(Date.now() + 4 * 24 * HOUR),
      employeeId: employee.id,
    });
  } catch (e) {
    warn('onboarding', e);
    return null;
  }
}
