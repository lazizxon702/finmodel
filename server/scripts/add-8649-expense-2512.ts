/** BIR MARTALIK (egasi, 25.12.2026 "Да, добавь"): #8649 chek chiqimi 3 575 000 naqd, chek sanasi (12.12) bilan. Chiqim bor bo'lsa yozmaydi. Yozish: --apply */
import { prisma } from '../src/lib/prisma';
import { createCheckExpenseInTx } from '../src/services/ledger.service';

const APPLY = process.argv.includes('--apply');
const cash = async (db: any) => Number((await db.accountBalance.findFirst({ where: { account: 'CASH' } })).balance);
async function main() {
  for (let i = 0; i < 8; i++) { try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 1500)); } }
  const d = await prisma.deal.findFirstOrThrow({ where: { dealNumber: 8649 }, select: { id: true, date: true, calculatedAmount: true } });
  if (Number(d.calculatedAmount) !== 3_575_000) throw new Error('Chek summasi kutilganidek emas');
  await prisma.$transaction(async (tx) => {
    const before = await cash(tx);
    const r = await createCheckExpenseInTx(tx, d.id, { account: 'CASH', dateTime: d.date });
    if (!r.created || !r.transaction) throw new Error(`Yozilmadi: ${r.skippedReason || 'chiqim allaqachon bor'}`);
    await tx.auditLog.create({ data: { action: 'CREATE', entity: 'DdsTransaction', entityId: r.transaction.id, newValues: { txNumber: r.transaction.txNumber, amount: 3_575_000, dealNumber: 8649, reason: 'Egasi 25.12: chek chiqimi qayta yozildi' } } as any });
    console.log(r.transaction.txNumber, Number(r.transaction.amount), r.transaction.account, r.transaction.dateTime.toISOString(), 'naqd', before, '->', await cash(tx));
    if (!APPLY) throw new Error('SINOV: orqaga qaytarildi');
  }, { timeout: 40_000, maxWait: 15_000 });
  console.log('YOZILDI');
  const rows = await prisma.ddsTransaction.findMany({ where: { dealId: d.id }, select: { txNumber: true, amount: true, account: true, dateTime: true, categoryName: true } });
  console.log('QAYTA', rows.length, JSON.stringify(rows));
}
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 50_000).unref();
main().then(() => process.exit(0), (e) => { console.log(String(e.message).slice(-300)); process.exit(1); });
