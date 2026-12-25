/**
 * BIR MARTALIK (egasi, 24.12.2026 "Ha, birlashtir"): `nafisa` logini "Nafisa" agentligidagi "Nafisa" Agent yozuviga bog'lanadi.
 * Faqat User.agentId o'zgaradi; cheklar va summalarga tegilmaydi. Standart — dry-run, yozish: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';

const USER_ID = '622a9267-78c5-4451-8515-3d5df84a12b7';
const AGENT_ID = '04417a37-cb40-4580-893f-d5733b6bf93d';

(async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: USER_ID }, select: { id: true, username: true, role: true, agencyId: true, agentId: true, parentAgentId: true } });
  const agent = await prisma.agent.findUniqueOrThrow({ where: { id: AGENT_ID }, select: { id: true, name: true, agency: { select: { name: true } }, user: { select: { username: true } } } });
  console.log(user, agent);
  if (user.username !== 'nafisa' || agent.name !== 'Nafisa') throw new Error('Kutilmagan yozuv');
  if (user.agentId === AGENT_ID) return console.log("Allaqachon bog'langan");
  if (user.agentId || agent.user) throw new Error("Login yoki Agent yozuvi boshqasiga bog'langan");
  if (!process.argv.includes('--apply')) return console.log("DRY-RUN: agentId null -> 'Nafisa'");
  fs.writeFileSync(path.join(__dirname, `../../backups/nafisa-link-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify({ user, agent }, null, 2));
  await prisma.$transaction([
    prisma.user.update({ where: { id: USER_ID }, data: { agentId: AGENT_ID } }),
    prisma.auditLog.create({ data: { action: 'UPDATE', entity: 'User', entityId: USER_ID, oldValues: { agentId: null }, newValues: { agentId: AGENT_ID, _reason: "Egasi: Nafisa ikki qatorini birlashtirish" } } as any }),
  ]);
  console.log("Bog'landi");
})()
  .catch((e) => { console.error(String(e.message).split('\n').filter(Boolean).pop()); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
