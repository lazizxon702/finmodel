/**
 * Kompaniya tuzilmasi (TZ 1-bosqich, 1-bo'lim): xodimlar daraxti (Employee.managerId) va undan kelib chiqadigan
 * huquqlar — kim kimni ko'radi, kim kimga vazifa bera oladi. Davomat va Vazifalar shu faylga tayanadi.
 *
 * Rollar mosligi: CEO = ADMIN (hammani ko'radi, hammaga vazifa beradi); operatsion menejer = COO
 * (hammani ko'radi, CEOdan boshqa hammaga vazifa beradi); qolganlar — o'zi va daraxtdagi bo'ysunuvchilari.
 */
import { prisma } from '../lib/prisma';

export interface OrgEmployee {
  id: string;
  fullName: string;
  position: string;
  managerId: string | null;
  userId: string | null;
  status: string;
  isActive: boolean;
  weeklyDayOff: number | null;
  workStart: string | null;
  workEnd: string | null;
  hireDate: Date;
}

export const SEE_ALL_ROLES = ['ADMIN', 'COO'];
export const seesEveryone = (role?: string | null) => SEE_ALL_ROLES.includes(String(role || ''));

export async function loadOrg(): Promise<OrgEmployee[]> {
  return prisma.employee.findMany({
    select: {
      id: true, fullName: true, position: true, managerId: true, userId: true, status: true, isActive: true,
      weeklyDayOff: true, workStart: true, workEnd: true, hireDate: true,
    },
    orderBy: { fullName: 'asc' },
  });
}

/** Xodimning barcha bo'ysunuvchilari (bevosita va ularning bo'ysunuvchilari). Sikl bo'lsa to'xtaydi. */
export function subtreeOf(org: OrgEmployee[], employeeId: string): OrgEmployee[] {
  const children = new Map<string, OrgEmployee[]>();
  for (const e of org) if (e.managerId) children.set(e.managerId, [...(children.get(e.managerId) || []), e]);
  const out: OrgEmployee[] = [];
  const seen = new Set<string>([employeeId]);
  const stack = [...(children.get(employeeId) || [])];
  while (stack.length) {
    const e = stack.pop()!;
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
    stack.push(...(children.get(e.id) || []));
  }
  return out;
}

/** Rahbar tanlash sikl hosil qiladimi (o'zi yoki o'z bo'ysunuvchisi rahbar bo'lib qolmasin) */
export function wouldCycle(org: OrgEmployee[], employeeId: string, managerId: string | null): boolean {
  if (!managerId) return false;
  if (managerId === employeeId) return true;
  return subtreeOf(org, employeeId).some((e) => e.id === managerId);
}

/** Foydalanuvchi ko'ra oladigan XODIMLAR: null — hammasi (admin, ops); aks holda o'zi + bo'ysunuvchilari. */
export function visibleEmployeeIds(org: OrgEmployee[], me: { id: string; role: string }): string[] | null {
  if (seesEveryone(me.role)) return null;
  const mine = org.find((e) => e.userId === me.id);
  if (!mine) return [];
  return [mine.id, ...subtreeOf(org, mine.id).map((e) => e.id)];
}

/** Foydalanuvchi ko'ra oladigan LOGINLAR (User.id): null — hammasi; aks holda o'zi + bo'ysunuvchilarining loginlari. */
export function visibleUserIds(org: OrgEmployee[], me: { id: string; role: string }): string[] | null {
  if (seesEveryone(me.role)) return null;
  const mine = org.find((e) => e.userId === me.id);
  const subs = mine ? subtreeOf(org, mine.id).map((e) => e.userId).filter((x): x is string => !!x) : [];
  return [me.id, ...subs];
}

/**
 * VAZIFA bera oladimi (yuqoridan pastga): admin — hammaga; ops — admindan boshqa hammaga; rahbar — o'z
 * bo'ysunuvchilariga va ularning bo'ysunuvchilariga; har kim — o'ziga. Aks holda bu "So'rov" bo'ladi.
 */
export function canAssignTask(
  org: OrgEmployee[],
  me: { id: string; role: string },
  target: { id: string; role: string }
): boolean {
  if (target.id === me.id) return true;
  if (me.role === 'ADMIN') return true;
  if (me.role === 'COO') return target.role !== 'ADMIN';
  const mine = org.find((e) => e.userId === me.id);
  if (!mine) return false;
  return subtreeOf(org, mine.id).some((e) => e.userId === target.id);
}

/** Foydalanuvchining rahbari (login). Rahbar yo'q yoki loginsiz bo'lsa — null. */
export function managerUserId(org: OrgEmployee[], userId: string): string | null {
  const mine = org.find((e) => e.userId === userId);
  if (!mine?.managerId) return null;
  return org.find((e) => e.id === mine.managerId)?.userId || null;
}

/** Operatsion menejer(lar) loginlari; bo'lmasa — adminlar (tekshiruv va bildirishnomalar kimgadir yetib borsin). */
export async function opsUserIds(): Promise<string[]> {
  const ops = await prisma.user.findMany({ where: { role: 'COO', isActive: true }, select: { id: true } });
  if (ops.length) return ops.map((u) => u.id);
  const admins = await prisma.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { id: true } });
  return admins.map((u) => u.id);
}
