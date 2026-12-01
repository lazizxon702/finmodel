/**
 * Vazifalar va Kaizen takliflari — sof qoidalar (bazasiz), testlanadi.
 *   Egasi, 29.11.2026: Kaizen takliflari (TAKLIF → QABUL → BAJARILMOQDA → TEKSHIRUV → JORIY; RAD).
 *   TZ 1-bosqich, 3-bo'lim (01.12.2026) — vazifa holatlari:
 *     YANGI → QABUL (ijrochi qabul qildi) → JARAYONDA → TEKSHIRUVDA → BAJARILDI;
 *     QAYTARILDI (beruvchi izoh bilan qaytardi; muddat o'zgarmaydi) → JARAYONDA / TEKSHIRUVDA;
 *     BEKOR (faqat beruvchi, sabab bilan); RAD (rad etilgan "So'rov").
 *   Vazifa (TASK) — faqat yuqoridan pastga; gorizontal / pastdan yuqoriga — "So'rov" (REQUEST).
 */
export const TASK_STATUSES = ['YANGI', 'QABUL', 'JARAYONDA', 'TEKSHIRUVDA', 'BAJARILDI', 'QAYTARILDI', 'BEKOR', 'RAD'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
/** Yopilgan holatlar (endi ish yo'q) */
export const CLOSED_STATUSES = ['BAJARILDI', 'BEKOR', 'RAD'];
/** Ijrochi qo'lida turgan holatlar (muddat nazorati shularga) */
export const WORKING_STATUSES = ['YANGI', 'QABUL', 'JARAYONDA', 'QAYTARILDI'];
/** Yangi vazifalarda tanlanadigan muhimlik. Eski "PAST" o'qiladi va "Oddiy" deb ko'rsatiladi. */
export const TASK_PRIORITIES = ['SHOSHILINCH', 'YUQORI', 'ORTA'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const TASK_KINDS = ['TASK', 'REQUEST'] as const;
export const RECURRENCES = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
export type Recurrence = (typeof RECURRENCES)[number];
export const IDEA_STAGES = ['TAKLIF', 'QABUL', 'BAJARILMOQDA', 'TEKSHIRUV', 'JORIY', 'RAD'] as const;
export type IdeaStage = (typeof IDEA_STAGES)[number];
export const TITLE_MAX = 100;

/**
 * Kaizen TAKLIFLARINI ko'rib chiqadigan rahbarlar (takliflar qoidasi o'zgarmagan).
 * DIQQAT: vazifalarda bu ro'yxat endi "hammasini ko'radi / hammaga beradi" huquqini BERMAYDI —
 * buni tuzilma daraxti hal qiladi (staff.service: canAssignTask, visibleUserIds).
 */
export const TASK_MANAGER_ROLES = ['ADMIN', 'MANAGER', 'COO', 'CFO', 'HR_MANAGER'];
export const isTaskManager = (role?: string | null) => TASK_MANAGER_ROLES.includes(String(role || ''));
/** Egasiz (eski HR yoki avtomatik) vazifani yuritadiganlar: CEO va operatsion menejer */
const isTop = (role?: string | null) => role === 'ADMIN' || role === 'COO';

export const TASK_ACTIONS = ['accept', 'reject', 'start', 'submit', 'approve', 'return', 'cancel', 'reopen'] as const;
export type TaskAction = (typeof TASK_ACTIONS)[number];

export interface TaskActor {
  id: string;
  role: string;
}
export interface TaskLike {
  status: string;
  assigneeId: string | null;
  createdById: string | null;
  checkerId?: string | null;
  kind?: string | null;
}

/** Vazifadagi rollar: ijrochi, beruvchi, tekshiruvchi (beruvchi / eskalatsiyadan keyingi tekshiruvchi / admin) */
export function taskRoles(task: TaskLike, user: TaskActor) {
  const isAssignee = task.assigneeId === user.id || (!task.assigneeId && isTop(user.role));
  const isGiver = task.createdById === user.id || (!task.createdById && isTop(user.role));
  // O'ziga qo'ygan vazifa: beruvchi = ijrochi. Egasiz (avtomatik) vazifani admin o'zi ijrochi bo'lsa ham yopadi.
  const selfTask = (!!task.createdById && task.createdById === task.assigneeId) || (!task.createdById && user.role === 'ADMIN');
  const isChecker = isGiver || (!!task.checkerId && task.checkerId === user.id) || user.role === 'ADMIN';
  return { isAssignee, isGiver, isChecker, selfTask };
}

/**
 * Holat o'tishi mumkinmi. Ruxsat bo'lsa yangi holat, bo'lmasa xato matni.
 *   ijrochi: qabul (YANGI→QABUL), rad (faqat So'rov, YANGI→RAD), boshlash (→JARAYONDA), topshirish (→TEKSHIRUVDA);
 *   beruvchi (yoki eskalatsiyadan keyingi tekshiruvchi, yoki admin): qabul qilish (TEKSHIRUVDA→BAJARILDI), qaytarish (→QAYTARILDI);
 *   ijrochi o'z vazifasini HECH QACHON o'zi yopmaydi (o'ziga qo'ygan vazifadan tashqari);
 *   bekor qilish — faqat beruvchi; qayta ochish — beruvchi yoki admin.
 */
export function taskTransition(task: TaskLike, user: TaskActor, action: TaskAction): { status: TaskStatus } | { error: string } {
  const { isAssignee, isGiver, isChecker, selfTask } = taskRoles(task, user);
  const s = task.status;
  switch (action) {
    case 'accept':
      if (!isAssignee) return { error: 'Vazifani faqat ijrochi qabul qiladi' };
      if (s !== 'YANGI') return { error: 'Faqat yangi vazifa qabul qilinadi' };
      return { status: 'QABUL' };
    case 'reject':
      if (!isAssignee) return { error: "So'rovni faqat u yuborilgan odam rad etadi" };
      if (task.kind !== 'REQUEST') return { error: "Vazifani rad etib bo'lmaydi — faqat so'rov rad etiladi" };
      if (s !== 'YANGI') return { error: "Faqat yangi so'rov rad etiladi" };
      return { status: 'RAD' };
    case 'start':
      if (!isAssignee) return { error: 'Vazifani faqat ijrochi boshlaydi' };
      if (!['YANGI', 'QABUL', 'QAYTARILDI'].includes(s)) return { error: "Bu holatdagi vazifani boshlab bo'lmaydi" };
      return { status: 'JARAYONDA' };
    case 'submit':
      if (!isAssignee) return { error: 'Vazifani faqat ijrochi topshiradi' };
      if (!WORKING_STATUSES.includes(s)) return { error: "Bu vazifani topshirib bo'lmaydi" };
      return { status: 'TEKSHIRUVDA' };
    case 'approve':
      if (s !== 'TEKSHIRUVDA') return { error: 'Faqat tekshiruvdagi vazifa qabul qilinadi' };
      if (task.assigneeId === user.id && !selfTask) return { error: "Ijrochi o'z vazifasini o'zi yopa olmaydi — uni vazifa bergan odam qabul qiladi" };
      if (!isChecker) return { error: 'Vazifani faqat uni bergan odam (yoki tekshiruvchi) qabul qiladi' };
      return { status: 'BAJARILDI' };
    case 'return':
      if (s !== 'TEKSHIRUVDA') return { error: 'Faqat tekshiruvdagi vazifa qaytariladi' };
      if (task.assigneeId === user.id && !selfTask) return { error: "Ijrochi o'z vazifasini o'zi qaytara olmaydi" };
      if (!isChecker) return { error: 'Vazifani faqat uni bergan odam (yoki tekshiruvchi) qaytaradi' };
      return { status: 'QAYTARILDI' };
    case 'cancel':
      if (!isGiver) return { error: 'Vazifani faqat uni bergan odam bekor qiladi' };
      if (CLOSED_STATUSES.includes(s)) return { error: 'Bu vazifa allaqachon yopilgan' };
      return { status: 'BEKOR' };
    case 'reopen':
      if (!isGiver && user.role !== 'ADMIN') return { error: 'Vazifani faqat uni bergan odam yoki admin qayta ochadi' };
      if (s !== 'BEKOR' && s !== 'BAJARILDI') return { error: 'Faqat yopilgan vazifa qayta ochiladi' };
      return { status: 'YANGI' };
  }
  return { error: "Noma'lum amal" };
}

/** Foydalanuvchi shu vazifada hozir bajara oladigan amallar (tugmalar va Kanban uchun) */
export function allowedTaskActions(task: TaskLike, user: TaskActor): TaskAction[] {
  return TASK_ACTIONS.filter((a) => !('error' in taskTransition(task, user, a)));
}

/** Sabab/izoh MAJBURIY bo'lgan amallar */
export const NOTE_REQUIRED_ACTIONS: TaskAction[] = ['reject', 'return', 'cancel'];

/**
 * Topshirishda dalil majburiy: izoh matni YOKI ijrochining ish boshlangandan keyingi izohi/fayli.
 * Xato bo'lsa matn, bo'lmasa null.
 */
export function submitProofProblem(note: string | null | undefined, hasAssigneeProof: boolean): string | null {
  if (String(note ?? '').trim() || hasAssigneeProof) return null;
  return 'Topshirish uchun natija haqida izoh yozing yoki fayl biriktiring';
}

/** Muhimlikni tozalaydi: yaroqsiz → null. Eski "PAST" → "ORTA" (Oddiy). */
export function normalizePriority(v: unknown): TaskPriority | null {
  const s = String(v ?? '').trim().toUpperCase();
  if (s === 'PAST') return 'ORTA';
  return (TASK_PRIORITIES as readonly string[]).includes(s) ? (s as TaskPriority) : null;
}

/** Vazifa turi: bera olsa — TASK, aks holda — So'rov. Klient TASK'ni majburlay olmaydi. */
export const taskKindFor = (canAssign: boolean): 'TASK' | 'REQUEST' => (canAssign ? 'TASK' : 'REQUEST');

/** Foydalanuvchi vazifani ko'radimi: ijrochi, beruvchi, kuzatuvchi, tekshiruvchi yoki ijrochi uning ko'rinadigan xodimlari ichida (null — hammasi) */
export function canSeeTask(
  task: { assigneeId: string | null; createdById: string | null; checkerId?: string | null; watcherIds?: string[] | null },
  userId: string,
  visibleIds: string[] | null
): boolean {
  if (visibleIds === null) return true;
  if (task.assigneeId === userId || task.createdById === userId || task.checkerId === userId) return true;
  if ((task.watcherIds || []).includes(userId)) return true;
  return !!task.assigneeId && visibleIds.includes(task.assigneeId);
}

// ─────────────── Vaqt (har doim Asia/Tashkent, UTC+5) ───────────────
const TASHKENT_MS = 5 * 3600 * 1000;
const p2 = (n: number) => String(n).padStart(2, '0');

/** Toshkent kuni "YYYY-MM-DD" */
export function tashkentYmd(d: Date = new Date()): string {
  const t = new Date(d.getTime() + TASHKENT_MS);
  return `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`;
}
/** "HH:mm" to'g'rimi; yaroqsiz bo'lsa null */
export function cleanDueTime(v: unknown): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h <= 23 && mi <= 59 ? `${p2(h)}:${p2(mi)}` : null;
}
/** Toshkent kuni + soat → aniq vaqt */
export function tashkentDue(ymd: string, time: string): Date {
  return new Date(`${ymd}T${cleanDueTime(time) || '18:00'}:00+05:00`);
}
/**
 * Muddat kiritmasi: "YYYY-MM-DDTHH:mm" — Toshkent mahalliy vaqti; "YYYY-MM-DD" — shu kuni 18:00 (eski ko'rinish);
 * zonali to'liq ISO ham qabul qilinadi. Yaroqsiz yoki bo'sh — null.
 */
export function parseDueInput(v: unknown): Date | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let d: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) d = new Date(`${s}T18:00:00+05:00`);
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) d = new Date(`${s.length === 16 ? s + ':00' : s}+05:00`);
  else if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) d = new Date(s);
  else return null;
  return isNaN(d.getTime()) ? null : d;
}

/** Takrorlanuvchi (eski uslub) vazifaning keyingi muddati */
export function nextDueDate(from: Date, recurrence: string): Date | null {
  const d = new Date(from.getTime());
  if (recurrence === 'DAILY') d.setUTCDate(d.getUTCDate() + 1);
  else if (recurrence === 'WEEKLY') d.setUTCDate(d.getUTCDate() + 7);
  else if (recurrence === 'MONTHLY') d.setUTCMonth(d.getUTCMonth() + 1);
  else return null;
  return d;
}

/** Muddati o'tganmi: muddat keldi, vazifa esa tekshiruvda ham, yopilgan ham emas */
export function isOverdue(task: { status: string; dueDate: Date | string | null }, now: Date = new Date()): boolean {
  if (!task.dueDate || task.status === 'TEKSHIRUVDA' || CLOSED_STATUSES.includes(task.status)) return false;
  return new Date(task.dueDate).getTime() < now.getTime();
}

/** Necha soat kechikdi (0.1 gacha yaxlitlanadi); muddatsiz — null; o'z vaqtida — 0 */
export function lateHours(dueDate: Date | string | null | undefined, at: Date | string): number | null {
  if (!dueDate) return null;
  const ms = new Date(at).getTime() - new Date(dueDate).getTime();
  if (isNaN(ms)) return null;
  return ms <= 0 ? 0 : Math.round(ms / 360000) / 10;
}

/**
 * Muddatni surish mumkinmi (TZ 3.4): FAQAT muddat kelmasidan oldin, sabab bilan, yangi muddat kelajakda.
 * (Beruvchining roziligi — route darajasida: beruvchi o'zi suradi yoki ijrochi taklifiga rozi bo'ladi.)
 */
export function dueMoveProblem(
  task: { status: string; dueDate: Date | string | null },
  newDue: Date | null,
  reason: string | null | undefined,
  now: Date = new Date()
): string | null {
  if (CLOSED_STATUSES.includes(task.status)) return "Yopilgan vazifa muddati o'zgarmaydi";
  if (!newDue) return "Yangi muddatni kiriting (sana va vaqt)";
  if (task.dueDate && new Date(task.dueDate).getTime() <= now.getTime()) return "Muddat allaqachon kelgan — endi uni surib bo'lmaydi";
  if (newDue.getTime() <= now.getTime()) return "Yangi muddat kelajakda bo'lishi kerak";
  if (!String(reason ?? '').trim()) return 'Muddatni surish sababini yozing';
  return null;
}

/** "5 marta nega" javoblarini tozalaydi: bo'sh qatorlarsiz, ko'pi bilan 5 ta, har biri 500 belgigacha */
export function cleanWhys(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x ?? '').trim().slice(0, 500)).filter(Boolean).slice(0, 5);
}

/**
 * Ijrochilar bo'yicha natija: jami, ochiq, bajarilgan, tekshiruvda, muddati o'tgan, o'z vaqtida bajarilganlar ulushi.
 * "O'z vaqtida" — topshirilgan (bo'lmasa yopilgan) vaqt muddatdan kech emas.
 */
export function summarizeTasks(
  tasks: { assigneeId: string | null; status: string; dueDate: Date | null; completedAt: Date | null; submittedAt?: Date | null }[],
  now: Date = new Date()
) {
  const by = new Map<string, { total: number; open: number; done: number; review: number; inProgress: number; overdue: number; onTime: number }>();
  for (const t of tasks) {
    const k = t.assigneeId || '-';
    const g = by.get(k) || { total: 0, open: 0, done: 0, review: 0, inProgress: 0, overdue: 0, onTime: 0 };
    g.total++;
    if (!CLOSED_STATUSES.includes(t.status)) g.open++;
    if (t.status === 'BAJARILDI') {
      g.done++;
      const at = t.submittedAt || t.completedAt;
      if (!t.dueDate || (at && at.getTime() <= t.dueDate.getTime())) g.onTime++;
    }
    if (t.status === 'TEKSHIRUVDA') g.review++;
    if (WORKING_STATUSES.includes(t.status)) g.inProgress++;
    if (isOverdue(t, now)) g.overdue++;
    by.set(k, g);
  }
  return [...by.entries()].map(([assigneeId, g]) => ({
    assigneeId: assigneeId === '-' ? null : assigneeId,
    ...g,
    onTimePct: g.done ? Math.round((g.onTime / g.done) * 1000) / 10 : 0,
  }));
}

// ─────────────── Takroriy shablonlar (TZ 3.5) ───────────────
export const TEMPLATE_REPEATS = ['DAILY', 'WEEKDAY', 'MONTHDAY', 'MONTH_LAST'] as const;
export type TemplateRepeat = (typeof TEMPLATE_REPEATS)[number];

/** Shablon shu Toshkent kunida vazifa yaratadimi. WEEKDAY: 1 = dushanba … 7 = yakshanba; MONTHDAY: oy qisqa bo'lsa — oxirgi kun. */
export function templateDueOn(tpl: { repeat: string; repeatValue: number | null }, ymd: string): boolean {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return false;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  switch (tpl.repeat) {
    case 'DAILY':
      return true;
    case 'WEEKDAY': {
      const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
      return wd === tpl.repeatValue;
    }
    case 'MONTHDAY':
      return !!tpl.repeatValue && d === Math.min(tpl.repeatValue, lastDay);
    case 'MONTH_LAST':
      return d === lastDay;
  }
  return false;
}

/** Shablon takrorlanish qiymati to'g'rimi; xato bo'lsa matn */
export function templateRepeatProblem(repeat: string, repeatValue: number | null): string | null {
  if (!(TEMPLATE_REPEATS as readonly string[]).includes(repeat)) return "Takrorlanish turi noto'g'ri";
  if (repeat === 'WEEKDAY' && !(Number.isInteger(repeatValue) && repeatValue! >= 1 && repeatValue! <= 7)) return 'Hafta kunini tanlang';
  if (repeat === 'MONTHDAY' && !(Number.isInteger(repeatValue) && repeatValue! >= 1 && repeatValue! <= 31)) return 'Oy kunini kiriting (1–31)';
  return null;
}

/** Boshlang'ich shablonlar to'plami (TZ 3.5): hammasi har kuni, 18:00 gacha, lavozim bo'yicha */
export const TEMPLATE_SEED: { title: string; position: string; criterion: string; repeat?: string; repeatValue?: number }[] = [
  { title: "Hamkorlar bilan solishtirma, qarzlar ro'yxati CEOga", position: 'Moliyachi', criterion: "Har bir hamkor bilan solishtirma qilingan, qarzlar ro'yxati (hamkor, summa, muddat) CEOga yuborilgan" },
  { title: "Agentlar ulushini hisoblash va to'lash", position: 'Moliyachi', criterion: "Agentlar ulushi ERP bo'yicha hisoblangan, to'langan va to'lovlar DDSga kiritilgan", repeat: 'MONTHDAY', repeatValue: 10 },
  { title: 'P&L, DDS hisoboti, qarzlar', position: 'Moliyachi', criterion: "P&L va DDS hisoboti tayyor, kassa qoldig'i haqiqiy pul bilan mos, qarzlar ro'yxati yangilangan" },
  { title: "Davomat va vazifalar bo'yicha haftalik hisobot", position: 'Operatsion menejer', criterion: "Davomat (kechikish, kelmaganlar) va vazifalar (muddati o'tgan, o'z vaqtida %) hisoboti CEOga yuborilgan" },
  { title: "Ustuvorlik ro'yxatini yangilash (CEO tasdig'i)", position: "Registratorlar boshlig'i", criterion: "Ustuvorlik ro'yxati yangilangan va CEO tasdiqlagan" },
  { title: 'B2C haftalik hisobot', position: "Registratorlar boshlig'i", criterion: "B2C bo'yicha hisobot (cheklar soni, summa, xatolar) CEOga yuborilgan" },
  { title: 'Ombor inventarizatsiyasi: ERP = haqiqiy qoldiq', position: 'Omborchi', criterion: "Ombordagi har bir tovar sanalgan, ERP qoldig'i haqiqiy qoldiq bilan mos; farq bo'lsa ro'yxati yozilgan" },
];

// ─────────────── Jarayondan avtomatik vazifalar (TZ 3.6) ───────────────
/** Avtomatik vazifalar faqat shu kundan keyingi cheklar uchun (eski cheklar bilan to'ldirib yubormaslik) */
export const AUTO_TASK_FROM_YMD = '2026-12-01';
export const autoKeys = {
  goods: (dealId: string) => `goods:${dealId}`,
  stage: (dealId: string) => `stage:${dealId}`,
  onboard: (employeeId: string) => `onboard:${employeeId}`,
};
/** Sozlamadagi son (matn) → musbat son; yaroqsiz bo'lsa zaxira qiymat */
export function ruleNumber(v: unknown, fallback: number): number {
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
