/**
 * Call-markaz operatorlarining haftalik grafigi (egasi, 14.12.2026): ish boshlanishi/tugashi va dam olish kuni.
 * BIR MARTALIK. Standart — DRY-RUN (faqat o'qiydi va ko'rsatadi). Yozish: --apply.
 *
 *   tsrun scripts/apply-operator-schedule-1412.ts [--pick="Sevinch=<login yoki xodim id>,Gulnur=<...>"] [--apply]
 *
 * Ism bir nechta xodimga mos kelsa (turli agent jamoalarida bir xil ism) — skript TAXMIN QILMAYDI:
 * --pick bilan aniq ko'rsatilmaguncha --apply rad etiladi. Yozishdan oldingi qiymatlar backups/ ga saqlanadi.
 * Talab: jonli bazada Employee.workStart / workEnd ustunlari bo'lishi kerak (prisma db push).
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { personNameKey } from '../src/services/calculation.service';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const pickArg = process.argv.find((a) => a.startsWith('--pick='))?.slice(7) || '';
const PICKS = new Map(
  pickArg
    .split(',')
    .map((p) => p.split('=').map((x) => x.trim()))
    .filter((p) => p.length === 2 && p[0] && p[1])
    .map(([k, v]) => [personNameKey(k), v] as const)
);

// dayOff: 1 = dushanba … 7 = yakshanba
const SCHEDULE: { name: string; start: string; end: string; dayOff: number }[] = [
  { name: 'Muborak', start: '13:00', end: '20:00', dayOff: 7 },
  { name: 'Iroda', start: '13:00', end: '20:00', dayOff: 7 },
  { name: 'Nazokat', start: '15:00', end: '21:00', dayOff: 6 },
  { name: 'Muyassar', start: '13:00', end: '20:00', dayOff: 6 },
  { name: 'Shahlo', start: '13:00', end: '20:00', dayOff: 6 },
  { name: 'Nusuluv', start: '11:00', end: '18:00', dayOff: 5 },
  { name: 'Shaxzoda', start: '10:00', end: '18:00', dayOff: 5 },
  { name: 'Xosila', start: '13:00', end: '20:00', dayOff: 1 },
  { name: 'Gulnur', start: '16:00', end: '21:00', dayOff: 2 },
  { name: 'Sevinch', start: '13:00', end: '20:00', dayOff: 2 },
];
const DAY = ['', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];

/** Ikki so'z orasidagi tahrir masofasi (yozilishdagi kichik farqlarni ko'rsatish uchun) */
function dist(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

async function main() {
  const employees = await prisma.employee.findMany({
    where: { isActive: true },
    select: { id: true, fullName: true, position: true, department: true, userId: true, weeklyDayOff: true },
    orderBy: { fullName: 'asc' },
  });
  const users = new Map(
    (await prisma.user.findMany({ select: { id: true, username: true } })).map((u) => [u.id, u.username])
  );
  const login = (e: { userId: string | null }) => (e.userId ? users.get(e.userId) || '?' : '—');
  const firstKey = (full: string) => personNameKey(full).split(' ')[0] || '';

  const plan: { name: string; emp: (typeof employees)[number]; s: (typeof SCHEDULE)[number] }[] = [];
  const unresolved: string[] = [];
  for (const s of SCHEDULE) {
    const key = personNameKey(s.name);
    const exact = employees.filter((e) => firstKey(e.fullName) === key || personNameKey(e.fullName) === key);
    const near = employees.filter((e) => !exact.includes(e) && dist(firstKey(e.fullName), key) <= 2);
    const pick = PICKS.get(key);
    let chosen = pick ? employees.find((e) => e.id === pick || login(e) === pick) : exact.length === 1 && !near.length ? exact[0] : undefined;

    console.log(`\n${s.name} — ${s.start}–${s.end}, dam olish: ${DAY[s.dayOff]}`);
    for (const e of exact) console.log(`   mos:     ${e.fullName} | ${e.position} | ${e.department} | login ${login(e)} | id ${e.id}`);
    for (const e of near) console.log(`   o'xshash: ${e.fullName} | ${e.position} | ${e.department} | login ${login(e)} | id ${e.id}`);
    if (pick && !chosen) console.log(`   XATO: --pick "${pick}" topilmadi`);
    if (chosen) {
      console.log(`   → TANLANDI: ${chosen.fullName} (${login(chosen)})`);
      plan.push({ name: s.name, emp: chosen, s });
    } else {
      console.log(`   → ANIQ EMAS: ${exact.length + near.length ? 'bir nechta / o\'xshash nom — --pick kerak' : 'topilmadi'}`);
      unresolved.push(s.name);
    }
  }

  console.log(`\nJAMI: ${plan.length} ta aniq, ${unresolved.length} ta aniq emas${unresolved.length ? ': ' + unresolved.join(', ') : ''}`);
  if (!APPLY) {
    console.log('DRY-RUN — bazaga hech narsa yozilmadi. Yozish: --apply');
    return;
  }
  if (unresolved.length) throw new Error(`--apply rad etildi: aniq emas — ${unresolved.join(', ')} (--pick bilan ko'rsating)`);
  const dupIds = plan.map((p) => p.emp.id).filter((id, i, a) => a.indexOf(id) !== i);
  if (dupIds.length) throw new Error('Bitta xodim ikki marta tanlangan');

  const before = await prisma.employee.findMany({
    where: { id: { in: plan.map((p) => p.emp.id) } },
    select: { id: true, fullName: true, weeklyDayOff: true, workStart: true, workEnd: true },
  });
  const file = path.join(__dirname, '..', '..', 'backups', `operator-schedule-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(before, null, 2));
  console.log(`Oldingi qiymatlar: ${file}`);
  await prisma.$transaction(
    plan.map((p) => prisma.employee.update({ where: { id: p.emp.id }, data: { workStart: p.s.start, workEnd: p.s.end, weeklyDayOff: p.s.dayOff } }))
  );
  console.log(`YOZILDI: ${plan.length} ta xodim`);
}

main()
  .catch((e) => {
    console.error(e?.message || e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
