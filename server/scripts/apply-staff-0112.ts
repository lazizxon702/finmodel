/**
 * BIR MARTALIK (01.12.2026, egasi buyrug'i): xodimlar ro'yxatiga Jahongir agent loginiga biriktirilgan FAOL
 * operator loginlarini qo'shadi (har biri o'z loginiga bog'langan "Call-markaz operatori") va
 * "Sobirjonov Lazizxon" (Finans menejer) yozuvini o'chiradi. Standart — dry-run; yozish uchun --apply.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const REMOVE_NAME = 'Sobirjonov Lazizxon';
const CALL_POSITION = 'Call-markaz operatori';

async function main() {
  console.log(APPLY ? '=== YOZISH (--apply) ===' : '=== DRY-RUN (bazaga yozilmaydi) ===');
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (!admin) throw new Error('Admin topilmadi');

  // 1) Qo'shiladigan operatorlar
  const jahongir = await prisma.user.findFirst({ where: { username: 'jahongir' }, select: { id: true } });
  if (!jahongir) throw new Error('"jahongir" logini topilmadi');
  const [ops, linked, opsManager] = await Promise.all([
    prisma.user.findMany({ where: { parentAgentId: jahongir.id, isActive: true }, select: { id: true, fullName: true, username: true }, orderBy: { fullName: 'asc' } }),
    prisma.employee.findMany({ where: { userId: { not: null } }, select: { userId: true } }),
    prisma.employee.findFirst({ where: { fullName: 'Jahongir' }, select: { id: true } }),
  ]);
  const taken = new Set(linked.map((e) => e.userId));
  const toAdd = ops.filter((u) => !taken.has(u.id));
  console.log(`\nQo'shiladi: ${toAdd.length} (faol operator loginlari: ${ops.length}; rahbar: ${opsManager ? 'Jahongir' : "yo'q — keyin biriktiriladi"})`);
  for (const u of toAdd) console.log(` + ${u.fullName} (${u.username})`);

  // 2) O'chiriladigan yozuv
  const victims = await prisma.employee.findMany({ where: { fullName: REMOVE_NAME } });
  console.log(`\nO'chiriladi: ${victims.length}`);
  for (const e of victims) {
    const [subs, days, leaves, att, adv] = await Promise.all([
      prisma.employee.count({ where: { managerId: e.id } }),
      prisma.workDay.count({ where: { employeeId: e.id } }),
      prisma.leaveRequest.count({ where: { employeeId: e.id } }),
      prisma.attendance.count({ where: { employeeId: e.id } }),
      prisma.salaryAdvance.count({ where: { employeeId: e.id } }),
    ]);
    console.log(` - ${e.fullName} | ${e.position} | login: ${e.userId ? 'bor' : "yo'q"} | bo'ysunuvchi ${subs}, davomat ${days}, ariza ${leaves}, eski davomat ${att}, avans ${adv}`);
    if (att + adv + days + leaves > 0) console.log("   DIQQAT: bog'liq yozuvlar ham o'chadi (kaskad)");
  }
  if (victims.length !== 1) throw new Error(`"${REMOVE_NAME}" bo'yicha ${victims.length} ta yozuv — aniq 1 ta bo'lishi kerak`);

  if (!APPLY) return console.log('\nDry-run tugadi.');

  await prisma.$transaction(async (tx) => {
    for (const u of toAdd) {
      const e = await tx.employee.create({
        data: { fullName: u.fullName, position: CALL_POSITION, department: 'Call-markaz', managerId: opsManager?.id || null, userId: u.id, status: 'ISHLAYDI' },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: { userId: admin.id, entity: 'Employee', entityId: e.id, action: 'CREATE', newValues: { fullName: u.fullName, position: CALL_POSITION, reason: "Egasi buyrug'i 01.12: Jahongir operatorlari" } },
      });
    }
    const v = victims[0];
    await tx.auditLog.create({
      data: {
        userId: admin.id,
        entity: 'Employee',
        entityId: v.id,
        action: 'DELETE',
        oldValues: JSON.parse(JSON.stringify(v)),
        newValues: { reason: "Egasi buyrug'i 01.12: xodimlar ro'yxatidan o'chirildi" },
      },
    });
    await tx.employee.delete({ where: { id: v.id } });
  }, { timeout: 60_000 });
  console.log(`\nYozildi: ${toAdd.length} xodim qo'shildi, 1 ta o'chirildi.`);
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
