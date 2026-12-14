/**
 * BIR MARTALIK (egasi, 14.12.2026 kech): #8649 da egasi mijozga summani 3 075 000 qildi → sayt TX-1960 "Yaxlitlash farqi" kirimi 175 000 yaratdi.
 * Haqiqatda kassadan 3 575 000 chiqqan: mijozga 3 075 000 + Shaxzodga agent ulushi 500 000.
 * TX-1881 3 250 000 → 3 075 000; TX-1931 (agent to'lovi) 325 000 → 500 000 (+DdsLink); TX-1960 o'chiriladi. Naqd −175 000.
 * Standart dry-run, --apply bilan yozadi. Oldingi holat backups/ ga yoziladi.
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
const APPLY = process.argv.includes('--apply');
async function main() {
  const deal = await prisma.deal.findFirst({ where: { dealNumber: 8649 } });
  const t1881 = await prisma.ddsTransaction.findUnique({ where: { txNumber: 'TX-1881' } });
  const t1931 = await prisma.ddsTransaction.findUnique({ where: { txNumber: 'TX-1931' }, include: { links: true } });
  const t1960 = await prisma.ddsTransaction.findUnique({ where: { txNumber: 'TX-1960' }, include: { links: true } });
  const bal = await prisma.accountBalance.findUnique({ where: { account: 'CASH' } });
  if (!deal || !t1881 || !t1931 || !t1960) throw new Error('yozuv topilmadi');
  if (Number(deal.calculatedAmount) !== 3075000) throw new Error('#8649 mijozga summasi 3 075 000 emas');
  if (Number(t1881.amount) !== 3250000 || t1881.dealId !== deal.id || t1881.account !== 'CASH') throw new Error('TX-1881 kutilgan holatda emas');
  if (t1931.type !== 'EXPENSE' || Number(t1931.amount) !== 325000 || t1931.links.length !== 1 || t1931.links[0].kind !== 'AGENT' || t1931.links[0].dealId !== deal.id) throw new Error('TX-1931 kutilgan holatda emas');
  if (t1960.type !== 'INCOME' || t1960.source !== 'DEAL_ROUNDING' || Number(t1960.amount) !== 175000 || t1960.dealId !== deal.id || t1960.account !== 'CASH' || t1960.links.length) throw new Error('TX-1960 kutilgan holatda emas');
  console.log(`Oldin: TX-1881 3 250 000; TX-1931 agent 325 000; TX-1960 kirim 175 000; naqd (saqlangan) ${Number(bal?.balance)}`);
  console.log('Keyin: TX-1881 3 075 000; TX-1931 agent 500 000; TX-1960 o\'chadi; naqd −175 000 (jami chiqim 3 575 000)');
  if (!APPLY) { console.log('DRY-RUN — yozilmadi'); return; }
  const snap = path.join(__dirname, '..', '..', 'backups', `deal8649-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(snap, JSON.stringify({ deal, t1881, t1931, t1960, accountBalanceCash: bal }, null, 2));
  console.log('Nusxa:', snap);
  await prisma.$transaction(async (tx) => {
    await tx.ddsTransaction.update({ where: { id: t1881.id }, data: { amount: 3075000 } });
    await tx.ddsTransaction.update({
      where: { id: t1931.id },
      data: { amount: 500000, description: 'Shaxzod agent ulushi: #8649 (kassadan 3 575 000: mijozga 3 075 000 + agentga 500 000). Egasi, 14.12' },
    });
    await tx.ddsLink.update({ where: { id: t1931.links[0].id }, data: { amount: 500000 } });
    await tx.ddsTransaction.delete({ where: { id: t1960.id } });
    // 1881: +175 000; 1931: −175 000; 1960 kirim o'chdi: −175 000
    await tx.accountBalance.update({ where: { account: 'CASH' }, data: { balance: { increment: -175000 } } });
  });
  console.log('YOZILDI');
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
