/**
 * BIR MARTALIK (egasi 17.12.2026 "удали товар и чеки, прибыль тоже не будет"):
 * #8832 (LG televizor) sotuv №79 dan chiqariladi, sotuv 31 944 000 → 26 455 004, Omon aka kirimi ham shuncha kamayadi;
 * #8672 va #8832 cheklari chek chiqimlari (TX-1912, TX-2132) bilan o'chiriladi. Standart dry-run, --apply.
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { applySaleToDeals } from '../src/services/sale.service';
import { removeCheckExpensesInTx } from '../src/services/ledger.service';

const APPLY = process.argv.includes('--apply');
const CUT = 5488996;
(async () => {
  const sale: any = await prisma.sale.findFirst({ where: { saleNumber: 79 }, include: { payments: { include: { ddsTransaction: true } }, deals: { select: { id: true, dealNumber: true, salePrice: true, profit: true, totalPurchaseCost: true } } } });
  const deals: any[] = await prisma.deal.findMany({ where: { dealNumber: { in: [8672, 8832] } }, include: { items: true, ddsTransactions: true, attachments: { select: { id: true, fileName: true } } } as any });
  if (deals.length !== 2) throw new Error('cheklar topilmadi');
  const tv = deals.find((d) => d.dealNumber === 8832);
  if (Math.round(Number(tv.salePrice)) !== CUT) throw new Error('TV narxi kutilgandek emas: ' + tv.salePrice);
  if (sale.payments.length !== 1 || Number(sale.payments[0].amount) !== 31944000) throw new Error("to'lov kutilgandek emas");
  console.log('Sotuv №79:', String(sale.totalPrice), '→', 31944000 - CUT, "| to'lov", sale.payments[0].ddsTransaction?.txNumber, String(sale.payments[0].amount), '→', 31944000 - CUT);
  for (const d of deals) console.log(`O'chiriladi #${d.dealNumber}`, d.items.map((i: any) => i.productName).join(';'), '| DDS', d.ddsTransactions.map((t: any) => `${t.txNumber} ${t.amount}`).join(','), '| hujjat', d.attachments.length);
  if (!APPLY) { console.log('DRY-RUN'); return; }
  const f = path.join(__dirname, '..', '..', 'backups', `delete-8672-8832-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(f, JSON.stringify({ sale, deals }, (k, v) => (k === 'data' ? undefined : v), 2));
  console.log('Nusxa:', f);
  const before = sale.deals.filter((d: any) => d.dealNumber !== 8832).map((d: any) => `#${d.dealNumber} ${Math.round(Number(d.salePrice))}/${Math.round(Number(d.profit))}`);
  await prisma.$transaction(async (tx) => {
    const pay = sale.payments[0];
    const dds = pay.ddsTransaction;
    await tx.deal.update({ where: { id: tv.id }, data: { saleId: null, status: 'IN_WAREHOUSE' } });
    await tx.sale.update({ where: { id: sale.id }, data: { totalPrice: 31944000 - CUT } });
    await tx.salePayment.update({ where: { id: pay.id }, data: { amount: 31944000 - CUT } });
    await tx.ddsTransaction.update({ where: { id: dds.id }, data: { amount: Number(dds.amount) - CUT } });
    await tx.accountBalance.update({ where: { account: dds.account }, data: { balance: { decrement: CUT } } });
    await applySaleToDeals(tx as any, sale.id);
    const actor = { role: 'ADMIN', reason: 'Egasi 17.12: chek o\'chirildi' } as any;
    for (const d of deals) {
      const r = await removeCheckExpensesInTx(tx as any, d.id, actor);
      console.log(`#${d.dealNumber} chiqim o'chirildi`, r);
      await tx.storeLedgerEntry.deleteMany({ where: { dealId: d.id } });
      await tx.deal.delete({ where: { id: d.id } });
      await tx.auditLog.create({ data: { entity: 'Deal', entityId: d.id, action: 'DELETE', oldValues: { dealNumber: d.dealNumber, customerName: d.customerName, withdrawnLimit: d.withdrawnLimit, calculatedAmount: d.calculatedAmount, items: d.items.map((i: any) => i.productName) } as any, newValues: { reason: "Egasi 17.12: tovar va chek o'chirildi (#8672/#8832)", _expenseRemoved: r.net } as any } });
    }
    await tx.auditLog.create({ data: { entity: 'Sale', entityId: sale.id, action: 'UPDATE', oldValues: { totalPrice: 31944000, paid: 31944000 } as any, newValues: { totalPrice: 31944000 - CUT, paid: 31944000 - CUT, reason: "#8832 (LG televizor) sotuvdan chiqarildi va o'chirildi" } as any } });
  }, { timeout: 120000, maxWait: 20000 });
  const s2: any = await prisma.sale.findUnique({ where: { id: sale.id }, include: { payments: { include: { ddsTransaction: true } }, deals: { select: { dealNumber: true, salePrice: true, profit: true } } } });
  console.log('Sotuv №79 endi:', String(s2.totalPrice), 'olingan', String(s2.receivedAmount), 'qarz', String(s2.debtRemainder), "| to'lov", s2.payments.map((p: any) => `${p.ddsTransaction?.txNumber} ${p.ddsTransaction?.amount}`).join(','));
  console.log('oldin:', before.join(' '));
  console.log('keyin:', s2.deals.map((d: any) => `#${d.dealNumber} ${Math.round(Number(d.salePrice))}/${Math.round(Number(d.profit))}`).join(' '));
  console.log('qolgan cheklar:', await prisma.deal.count({ where: { dealNumber: { in: [8672, 8832] } } }));
})().finally(() => prisma.$disconnect());
