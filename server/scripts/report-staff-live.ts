/**
 * Xodimlar ro'yxati holati (FAQAT O'QIYDI): hamma Employee yozuvlari, Jahongir agent loginiga biriktirilgan
 * operatorlar va ularning Employee bilan bog'lanishi. Parol maydonlari o'qilmaydi.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const employees = await prisma.employee.findMany({
    select: { id: true, fullName: true, position: true, status: true, userId: true, managerId: true, hireDate: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const byId = new Map(employees.map((e) => [e.id, e]));
  console.log(`XODIMLAR: ${employees.length}`);
  for (const e of employees) {
    console.log(
      ` - ${e.fullName} | ${e.position} | ${e.status} | login: ${e.userId ? 'bor' : "yo'q"} | rahbar: ${e.managerId ? byId.get(e.managerId)?.fullName : '—'} | id ${e.id}`
    );
  }

  const jah = await prisma.user.findMany({
    where: { username: { contains: 'jahongir', mode: 'insensitive' } },
    select: { id: true, username: true, fullName: true, role: true, isActive: true, agencyId: true },
  });
  console.log(`\nJAHONGIR LOGINLARI: ${jah.length}`);
  for (const u of jah) console.log(` - ${u.username} | ${u.fullName} | ${u.role} | faol: ${u.isActive}`);

  const agent = jah.find((u) => u.username === 'jahongir');
  if (agent) {
    const ops = await prisma.user.findMany({
      where: { parentAgentId: agent.id },
      select: { id: true, username: true, fullName: true, role: true, isActive: true },
      orderBy: { fullName: 'asc' },
    });
    const linked = new Set(employees.filter((e) => e.userId).map((e) => e.userId));
    console.log(`\nJAHONGIR OPERATORLARI (loginlar): ${ops.length}`);
    for (const o of ops) console.log(` - ${o.fullName} | ${o.username} | ${o.role} | faol: ${o.isActive} | xodimlarda: ${linked.has(o.id) ? 'BOR' : "YO'Q"}`);
  }

  const laziz = employees.filter((e) => /laziz|sobirjon/i.test(e.fullName));
  console.log(`\nLAZIZXON / SOBIRJONOV: ${laziz.length}`);
  for (const e of laziz) {
    const [subs, days, leaves, tasks] = await Promise.all([
      prisma.employee.count({ where: { managerId: e.id } }),
      prisma.workDay.count({ where: { employeeId: e.id } }),
      prisma.leaveRequest.count({ where: { employeeId: e.id } }),
      prisma.task.count({ where: { employeeId: e.id } }),
    ]);
    console.log(` - ${e.fullName} | ${e.position} | bo'ysunuvchi: ${subs} | davomat kunlari: ${days} | arizalar: ${leaves} | vazifalar: ${tasks} | id ${e.id}`);
  }
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
