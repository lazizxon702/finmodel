/**
 * BIR MARTALIK (egasi "Ha, yoz", 14.12.2026): TX-1931 ("Yaxlitlash farqi" kirim 325 000, #8649) → Shaxzodga agent to'lovi chiqimi
 * ("Agentlarga to'lov", DdsLink AGENT #8649); TX-1881 (chek chiqimi) 3 575 000 → 3 250 000. Naqd kassa −325 000.
 * Standart dry-run, --apply bilan yozadi. Oldingi holat backups/ ga yoziladi.
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
const APPLY = process.argv.includes('--apply');
async function main() {
  const t1881 = await prisma.ddsTransaction.findUnique({ where: { txNumber: 'TX-1881' } });
  const t1931 = await prisma.ddsTransaction.findUnique({ where: { txNumber: 'TX-1931' }, include: { links: true } });
  const deal = await prisma.deal.findFirst({ where: { dealNumber: 8649 }, include: { agency: true } });
  const bal = await prisma.accountBalance.findUnique({ where: { account: 'CASH' } });
  if (!t1881 || !t1931 || !deal) throw new Error('yozuv topilmadi');
  if (t1931.type !== 'INCOME' || t1931.source !== 'DEAL_ROUNDING' || Number(t1931.amount) !== 325000 || t1931.dealId !== deal.id) throw new Error('TX-1931 kutilgan holatda emas (allaqachon o\'zgarganmi?)');
  if (Number(t1881.amount) !== 3575000 || t1881.dealId !== deal.id || t1881.account !== 'CASH' || t1931.account !== 'CASH') throw new Error('TX-1881 kutilgan holatda emas');
  console.log(`Oldin: TX-1881 ${Number(t1881.amount)}, TX-1931 ${t1931.type} ${Number(t1931.amount)} ${t1931.categoryName}; naqd (saqlangan) ${Number(bal?.balance)}; #8649 agentlik ${deal.agency?.name}, A=${Number(deal.agentAmount)}`);
  console.log('Keyin: TX-1881 3 250 000; TX-1931 EXPENSE 325 000 "Agentlarga to\'lov" (Shaxzod, #8649 AGENT link); naqd −325 000');
  if (!APPLY) { console.log('DRY-RUN — yozilmadi'); return; }
  const snap = path.join(__dirname, '..', '..', 'backups', `tx1931-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(snap, JSON.stringify({ t1881, t1931, accountBalanceCash: bal }, null, 2));
  console.log('Nusxa:', snap);
  await prisma.$transaction(async (tx) => {
    await tx.ddsTransaction.update({ where: { id: t1881.id }, data: { amount: 3250000 } });
    await tx.ddsTransaction.update({
      where: { id: t1931.id },
      data: {
        type: 'EXPENSE', expenseType: 'INCOME_TRANSFER', categoryName: "Agentlarga to'lov", source: 'MANUAL', dealId: null,
        sourcePerson: deal.agency?.name || 'Shaxzod',
        description: `Shaxzod agent ulushi: #8649 (chek 3 575 000 → 3 250 000, farq agentga berilgan). Avval "Yaxlitlash farqi" kirimi edi (egasi, 14.12)`,
      },
    });
    await tx.ddsLink.create({ data: { ddsTransactionId: t1931.id, kind: 'AGENT', dealId: deal.id, amount: 325000 } });
    // TX-1881: chiqim 325 000 kamaydi (+325 000); TX-1931: kirim → chiqim (−650 000)
    await tx.accountBalance.update({ where: { account: 'CASH' }, data: { balance: { increment: -325000 } } });
  });
  console.log('YOZILDI');
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
