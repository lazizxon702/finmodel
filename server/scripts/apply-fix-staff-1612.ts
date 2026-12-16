/**
 * BIR MARTALIK (16.12.2026, egasi): fiksa va registratorlar xodim kartochkasi.
 *   1) Registratorlar (Ganixoja, Sevinch, Guzel) — xodim kartochkasi: 10:00–19:00, dam olish (Guzel, Sevinch — yakshanba,
 *      Ganixoja — shanba), fiksa 6 000 000, rahbar — "Registratorlar boshlig'i".
 *   2) Operatorlar fiksa 3 000 000: --scope=jahongir (Call-markaz, 17 ta) yoki --scope=all (hamma faol operatorlar).
 *   tsrun scripts/apply-fix-staff-1612.ts --scope=jahongir            — dry-run
 *   tsrun scripts/apply-fix-staff-1612.ts --scope=jahongir --apply    — nusxa backups/ ga, keyin yozadi
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';

const APPLY = process.argv.includes('--apply');
const SCOPE = (process.argv.find((a) => a.startsWith('--scope=')) || '').slice(8);
const REG = [
  { name: 'Ganixoja', dayOff: 6 },
  { name: 'Sevinch', dayOff: 7 },
  { name: 'Guzel', dayOff: 7 },
];

(async () => {
  if (!['jahongir', 'all'].includes(SCOPE)) throw new Error('--scope=jahongir yoki --scope=all kerak');
  const regUsers = await prisma.user.findMany({ where: { role: 'REGISTRATURA' as any, isActive: true }, select: { id: true, fullName: true } });
  const boss = await prisma.employee.findFirst({ where: { position: { contains: 'Registratorlar' } }, select: { id: true, fullName: true } });
  const plans: { user: { id: string; fullName: string }; dayOff: number; existing: any }[] = [];
  for (const r of REG) {
    const u = regUsers.find((x) => x.fullName.trim().toLowerCase() === r.name.toLowerCase());
    if (!u) throw new Error(`Registrator topilmadi: ${r.name}`);
    plans.push({ user: u, dayOff: r.dayOff, existing: await prisma.employee.findUnique({ where: { userId: u.id } }) });
  }
  const opUsers = await prisma.user.findMany({ where: { role: 'OPERATOR' as any }, select: { id: true } });
  const ops = await prisma.employee.findMany({
    where: { isActive: true, userId: { in: opUsers.map((u) => u.id) }, ...(SCOPE === 'jahongir' ? { department: 'Call-markaz' } : {}) },
    select: { id: true, fullName: true, department: true, baseSalary: true },
    orderBy: [{ department: 'asc' }, { fullName: 'asc' }],
  });

  console.log(APPLY ? '=== YOZISH ===' : '=== DRY-RUN ===');
  console.log(`Registratorlar boshlig'i: ${boss?.fullName || "yo'q"}`);
  for (const p of plans) console.log(`Registrator ${p.user.fullName}: ${p.existing ? 'kartochka BOR — yangilanadi' : 'kartochka yaratiladi'}, 10:00–19:00, dam ${p.dayOff === 7 ? 'yakshanba' : 'shanba'}, fiksa 6 000 000`);
  const byDep: Record<string, number> = {};
  for (const o of ops) byDep[o.department] = (byDep[o.department] || 0) + 1;
  console.log(`Operatorlar fiksa 3 000 000 (${SCOPE}): ${ops.length} ta`, byDep);
  console.log(ops.map((o) => `${o.fullName}${Number(o.baseSalary) ? ` (hozir ${Number(o.baseSalary)})` : ''}`).join(', '));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(__dirname, '..', '..', 'backups', `fix-staff-before-${stamp}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ registrators: plans.map((p) => p.existing), operators: ops }, null, 2));
  console.log('Nusxa:', file);

  await prisma.$transaction(async (tx) => {
    for (const p of plans) {
      const data = {
        fullName: p.user.fullName,
        position: 'Registrator',
        department: 'Registratura',
        workStart: '10:00',
        workEnd: '19:00',
        weeklyDayOff: p.dayOff,
        baseSalary: 6_000_000,
        managerId: boss?.id || null,
      };
      if (p.existing) await tx.employee.update({ where: { id: p.existing.id }, data });
      else await tx.employee.create({ data: { ...data, userId: p.user.id, hireDate: new Date('2026-12-01T00:00:00+05:00'), status: 'ISHLAYDI' } });
    }
    await tx.employee.updateMany({ where: { id: { in: ops.map((o) => o.id) } }, data: { baseSalary: 3_000_000 } });
  });
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  await prisma.auditLog.create({
    data: { userId: admin?.id || null, entity: 'Employee', entityId: 'fix-1612', action: 'UPDATE', newValues: { scope: SCOPE, operators: ops.length, registrators: plans.length, backup: path.basename(file) } as any },
  });
  console.log('Yozildi.');
})()
  .catch((e) => {
    console.error('XATO:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
