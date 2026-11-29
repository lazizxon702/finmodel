/**
 * Vazifalar va Kaizen takliflari (egasi, 29.11.2026) — sof qoidalar (bazasiz), testlanadi.
 *   Vazifa holatlari: YANGI → JARAYONDA → TEKSHIRUVDA → BAJARILDI; BEKOR. Tekshiruvdan qaytarilsa — yana JARAYONDA.
 *   Taklif bosqichlari (PDCA): TAKLIF → QABUL → BAJARILMOQDA → TEKSHIRUV → JORIY; RAD.
 */
export const TASK_STATUSES = ['YANGI', 'JARAYONDA', 'TEKSHIRUVDA', 'BAJARILDI', 'BEKOR'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_PRIORITIES = ['PAST', 'ORTA', 'YUQORI'] as const;
export const RECURRENCES = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
export type Recurrence = (typeof RECURRENCES)[number];
export const IDEA_STAGES = ['TAKLIF', 'QABUL', 'BAJARILMOQDA', 'TEKSHIRUV', 'JORIY', 'RAD'] as const;
export type IdeaStage = (typeof IDEA_STAGES)[number];

/** Vazifa bera oladigan rahbarlar (hammaning vazifasini ko'radi) */
export const TASK_MANAGER_ROLES = ['ADMIN', 'MANAGER', 'COO', 'CFO', 'HR_MANAGER'];
export const isTaskManager = (role?: string | null) => TASK_MANAGER_ROLES.includes(String(role || ''));

export type TaskAction = 'start' | 'submit' | 'approve' | 'return' | 'cancel' | 'reopen';

/**
 * Holat o'tishi mumkinmi. Ruxsat bo'lsa yangi holat, bo'lmasa xato matni.
 *   ijrochi: boshlash (YANGI→JARAYONDA), topshirish (JARAYONDA→TEKSHIRUVDA);
 *   vazifa bergan / admin: tasdiqlash (TEKSHIRUVDA→BAJARILDI), qaytarish (TEKSHIRUVDA→JARAYONDA), bekor qilish, qayta ochish (BEKOR→YANGI).
 *   Ijrochisi yo'q eski (HR) vazifani rahbar ijrochi sifatida ham yurita oladi.
 */
export function taskTransition(
  task: { status: string; assigneeId: string | null; createdById: string | null },
  user: { id: string; role: string },
  action: TaskAction
): { status: TaskStatus } | { error: string } {
  const admin = user.role === 'ADMIN';
  const isOwner = admin || task.createdById === user.id || (!task.createdById && isTaskManager(user.role));
  const isAssignee = task.assigneeId === user.id || (!task.assigneeId && isTaskManager(user.role));
  const s = task.status;
  switch (action) {
    case 'start':
      if (!isAssignee) return { error: "Vazifani faqat ijrochi boshlaydi" };
      if (s !== 'YANGI') return { error: "Faqat yangi vazifani boshlash mumkin" };
      return { status: 'JARAYONDA' };
    case 'submit':
      if (!isAssignee) return { error: "Vazifani faqat ijrochi topshiradi" };
      if (s !== 'JARAYONDA' && s !== 'YANGI') return { error: "Bu vazifani topshirib bo'lmaydi" };
      return { status: 'TEKSHIRUVDA' };
    case 'approve':
      if (!isOwner) return { error: "Vazifani faqat uni bergan odam yoki admin tasdiqlaydi" };
      if (s !== 'TEKSHIRUVDA') return { error: "Faqat tekshiruvdagi vazifa tasdiqlanadi" };
      return { status: 'BAJARILDI' };
    case 'return':
      if (!isOwner) return { error: "Vazifani faqat uni bergan odam yoki admin qaytaradi" };
      if (s !== 'TEKSHIRUVDA') return { error: "Faqat tekshiruvdagi vazifa qaytariladi" };
      return { status: 'JARAYONDA' };
    case 'cancel':
      if (!isOwner) return { error: "Vazifani faqat uni bergan odam yoki admin bekor qiladi" };
      if (s === 'BAJARILDI' || s === 'BEKOR') return { error: "Bu vazifa allaqachon yopilgan" };
      return { status: 'BEKOR' };
    case 'reopen':
      if (!isOwner) return { error: "Vazifani faqat uni bergan odam yoki admin qayta ochadi" };
      if (s !== 'BEKOR' && s !== 'BAJARILDI') return { error: "Faqat yopilgan vazifa qayta ochiladi" };
      return { status: 'YANGI' };
  }
  return { error: "Noma'lum amal" };
}

/** Takrorlanuvchi vazifaning keyingi muddati (Toshkent kuni saqlanadi) */
export function nextDueDate(from: Date, recurrence: string): Date | null {
  const d = new Date(from.getTime());
  if (recurrence === 'DAILY') d.setUTCDate(d.getUTCDate() + 1);
  else if (recurrence === 'WEEKLY') d.setUTCDate(d.getUTCDate() + 7);
  else if (recurrence === 'MONTHLY') d.setUTCMonth(d.getUTCMonth() + 1);
  else return null;
  return d;
}

/** Muddati o'tganmi (yopilmagan va muddat o'tgan) */
export function isOverdue(task: { status: string; dueDate: Date | string | null }, now: Date = new Date()): boolean {
  if (!task.dueDate || task.status === 'BAJARILDI' || task.status === 'BEKOR') return false;
  return new Date(task.dueDate).getTime() < now.getTime();
}

/** "5 marta nega" javoblarini tozalaydi: bo'sh qatorlarsiz, ko'pi bilan 5 ta, har biri 500 belgigacha */
export function cleanWhys(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x ?? '').trim().slice(0, 500)).filter(Boolean).slice(0, 5);
}

/**
 * Ijrochilar bo'yicha natija: berilgan, bajarilgan, tekshiruvda, muddati o'tgan, o'z vaqtida bajarilganlar ulushi.
 * `tasks` — davrdagi vazifalar (assigneeId bo'yicha guruhlanadi).
 */
export function summarizeTasks(
  tasks: { assigneeId: string | null; status: string; dueDate: Date | null; completedAt: Date | null }[],
  now: Date = new Date()
) {
  const by = new Map<string, { total: number; done: number; review: number; inProgress: number; overdue: number; onTime: number }>();
  for (const t of tasks) {
    const k = t.assigneeId || '-';
    const g = by.get(k) || { total: 0, done: 0, review: 0, inProgress: 0, overdue: 0, onTime: 0 };
    g.total++;
    if (t.status === 'BAJARILDI') {
      g.done++;
      if (!t.dueDate || (t.completedAt && t.completedAt.getTime() <= t.dueDate.getTime())) g.onTime++;
    }
    if (t.status === 'TEKSHIRUVDA') g.review++;
    if (t.status === 'JARAYONDA' || t.status === 'YANGI') g.inProgress++;
    if (isOverdue(t, now)) g.overdue++;
    by.set(k, g);
  }
  return [...by.entries()].map(([assigneeId, g]) => ({
    assigneeId: assigneeId === '-' ? null : assigneeId,
    ...g,
    onTimePct: g.done ? Math.round((g.onTime / g.done) * 1000) / 10 : 0,
  }));
}
