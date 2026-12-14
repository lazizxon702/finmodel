/**
 * BIR MARTALIK (egasi "Ha, tushir", 14.12.2026): #8649 da Shaxzod agent ulushi 675 000 → 500 000 (limit 5 000 000 × 10%).
 * Faqat Deal.agentPctOverride = 0.10 yoziladi; agent/foyda keyin `recalc-deals.ts --deal=8649` bilan qayta hisoblanadi.
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
const APPLY = process.argv.includes('--apply');
async function main() {
  const d = await prisma.deal.findFirst({ where: { dealNumber: 8649 } });
  if (!d) throw new Error('#8649 topilmadi');
  console.log(`Oldin: agentPctOverride ${d.agentPctOverride}, agent ${Number(d.agentAmount)}, foyda ${Number(d.profit)}, tannarx ${Number(d.totalPurchaseCost)}`);
  if (!APPLY) { console.log('DRY-RUN — yozilmadi'); return; }
  const snap = path.join(__dirname, '..', '..', 'backups', `deal8649-agentpct-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(snap, JSON.stringify(d, null, 2));
  await prisma.deal.update({ where: { id: d.id }, data: { agentPctOverride: 0.1 } });
  console.log('YOZILDI, nusxa:', snap);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
