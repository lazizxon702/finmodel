/**
 * BIR MARTALIK (21.12.2026, egasi: "registratorlarda fiksa 3 000 000, 6 000 000 emas"):
 * REGISTRATURA loginiga bog'langan Xodim kartochkalarida baseSalary → 3 000 000 (umumiy "registrator" logini — yo'q).
 *   DRY-RUN: ... scripts/set-registrator-fix-2112.ts      YOZISH: ... --apply
 */
import { prisma } from '../src/lib/prisma';
import { isKpiSharedLogin } from '../src/services/calculation.service';
import { computeFix } from '../src/services/fix.service';
const APPLY = process.argv.includes('--apply');
const NEW_FIX = 3_000_000;
(async () => {
  const users = (await prisma.user.findMany({ where: { role: 'REGISTRATURA' as any }, select: { id: true, username: true } })).filter((u) => !isKpiSharedLogin(u.username));
  const emps = await prisma.employee.findMany({ where: { userId: { in: users.map((u) => u.id) } }, select: { id: true, fullName: true, baseSalary: true, userId: true } });
  const todo = emps.filter((e) => Number(e.baseSalary) !== NEW_FIX);
  const before = new Map((await computeFix('2026-12', { onlyWithFix: false })).map((r) => [r.employeeId, r]));
  for (const e of emps) {
    const r = before.get(e.id)!;
    const legacy = r.days.filter((d) => d.ymd < '2026-12-22');
    const k = NEW_FIX / r.workingDays;
    const earned = legacy.filter((d) => d.earned).length;
    const absent = legacy.filter((d) => d.kind === 'ABSENT').length;
    console.log(`${e.fullName}: fiksa ${Number(e.baseSalary).toLocaleString('ru')} → ${NEW_FIX.toLocaleString('ru')} | 1–21.12 hozir ${r.summary.payable.toLocaleString('ru')} → taxminan ${Math.round(k * earned - k * absent).toLocaleString('ru')} (kun ${earned}, kelmadi ${absent})`);
  }
  if (!APPLY) { console.log(`DRY-RUN — ${todo.length} ta kartochka o'zgaradi, yozilmadi`); await prisma.$disconnect(); return; }
  await prisma.$transaction(async (tx) => {
    for (const e of todo) {
      await tx.employee.update({ where: { id: e.id }, data: { baseSalary: NEW_FIX } });
      await tx.auditLog.create({ data: { entity: 'Employee', entityId: e.id, action: 'UPDATE', oldValues: { baseSalary: String(e.baseSalary) }, newValues: { baseSalary: NEW_FIX, _reason: "Egasi 21.12: registratorlar fiksasi 3 000 000 (skript set-registrator-fix-2112)" } } as any });
    }
  });
  console.log(`YOZILDI: ${todo.length}`);
  await prisma.$disconnect();
})().catch((e) => { console.error('ERR', e?.message); process.exit(1); });
