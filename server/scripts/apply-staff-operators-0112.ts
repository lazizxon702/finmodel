/**
 * BIR MARTALIK (01.12.2026, egasi "Ha, qo'sh"): boshqa agentlarning FAOL operator loginlarini xodimlar ro'yxatiga
 * qo'shadi (lavozim "Operator", bo'lim "<agent> jamoasi", o'z loginiga bog'langan). Jahongir operatorlari
 * avval qo'shilgan (apply-staff-0112.ts). Standart — dry-run; yozish uchun --apply.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

async function main() {
  console.log(APPLY ? '=== YOZISH (--apply) ===' : '=== DRY-RUN (bazaga yozilmaydi) ===');
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (!admin) throw new Error('Admin topilmadi');

  const [ops, linked, agents] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'OPERATOR', isActive: true, parentAgentId: { not: null } },
      select: { id: true, fullName: true, username: true, parentAgentId: true },
      orderBy: { fullName: 'asc' },
    }),
    prisma.employee.findMany({ where: { userId: { not: null } }, select: { userId: true } }),
    prisma.user.findMany({ where: { role: 'AGENT' }, select: { id: true, username: true, fullName: true, isActive: true } }),
  ]);
  const agentById = new Map(agents.map((a) => [a.id, a]));
  const taken = new Set(linked.map((e) => e.userId));
  // Egasi tasdiqlagan agentlar (boshqa agent — masalan Shaxzod — so'ralmagan, qo'shilmaydi)
  const ALLOWED = ['asadbek', 'nazirbek', 'davlatbek', 'farida'];
  const toAdd = ops.filter((u) => !taken.has(u.id) && ALLOWED.includes((agentById.get(u.parentAgentId!)?.username || '').toLowerCase()));

  const groups = new Map<string, typeof toAdd>();
  for (const u of toAdd) {
    const a = agentById.get(u.parentAgentId!);
    const key = a ? `${a.username}${a.isActive ? '' : ' (agent logini nofaol)'}` : "agent topilmadi";
    groups.set(key, [...(groups.get(key) || []), u]);
  }
  console.log(`\nFaol operator loginlari: ${ops.length}; allaqachon xodim: ${ops.length - toAdd.length}; qo'shiladi: ${toAdd.length}`);
  for (const [k, list] of groups) {
    console.log(`\n${k}: ${list.length}`);
    for (const u of list) console.log(` + ${u.fullName} (${u.username})`);
  }
  if (!APPLY) return console.log('\nDry-run tugadi.');

  await prisma.$transaction(async (tx) => {
    for (const u of toAdd) {
      const a = agentById.get(u.parentAgentId!);
      const team = a ? a.username.charAt(0).toUpperCase() + a.username.slice(1) : 'Agent';
      const e = await tx.employee.create({
        data: { fullName: u.fullName, position: 'Operator', department: `${team} jamoasi`, userId: u.id, status: 'ISHLAYDI' },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: { userId: admin.id, entity: 'Employee', entityId: e.id, action: 'CREATE', newValues: { fullName: u.fullName, position: 'Operator', department: `${team} jamoasi`, reason: "Egasi buyrug'i 01.12: agentlar operatorlari" } },
      });
    }
  }, { timeout: 120_000 });
  console.log(`\nYozildi: ${toAdd.length} xodim qo'shildi.`);
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
