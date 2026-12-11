/**
 * BIR MARTALIK (egasi buyrug'i, 11.12.2026): TX-1842 ("01/12 dagi boshlang'ich summa", kirim 92 101 600, naqd) o'chiriladi.
 * ledger.deleteDdsInTx bilan bir xil amal (yozuv o'chadi + saqlangan hisob qoldig'i kamayadi), lekin ustunlar aniq tanlanadi —
 * jonli bazada kirim TZ ning keyingi bosqich ustunlari hali yo'q.
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';

const SEL = { id: true, txNumber: true, dateTime: true, createdAt: true, type: true, account: true, expenseType: true, amount: true, categoryName: true, sourcePerson: true, description: true, source: true, dealId: true, createdById: true } as const;
(async () => {
  for (let i = 0; i < 6; i++) {
    try {
      const row = await prisma.ddsTransaction.findUnique({ where: { txNumber: 'TX-1842' }, select: SEL });
      if (!row) return console.log('TX-1842 topilmadi (allaqachon o\'chirilgan)');
      if (row.type !== 'INCOME' || Number(row.amount) !== 92_101_600 || row.dealId) throw new Error('STOP: yozuv kutilganidek emas');
      const file = path.join(__dirname, '..', '..', 'backups', `tx-1842-before-delete-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      fs.writeFileSync(file, JSON.stringify(row, null, 1));
      const before = await prisma.accountBalance.findUnique({ where: { account: row.account } });
      await prisma.$transaction([
        prisma.ddsTransaction.delete({ where: { id: row.id }, select: { id: true } }),
        prisma.accountBalance.update({ where: { account: row.account }, data: { balance: { decrement: row.amount } } }),
        prisma.auditLog.create({ data: { userId: row.createdById, entity: 'DdsTransaction', entityId: row.id, action: 'DELETE', oldValues: { txNumber: row.txNumber, amount: Number(row.amount), categoryName: row.categoryName, description: row.description, note: "Egasi buyrug'i bilan skript orqali o'chirildi (11.12.2026)" } } }),
      ]);
      const after = await prisma.accountBalance.findUnique({ where: { account: row.account } });
      console.log('OCHIRILDI. nusxa:', path.basename(file));
      console.log('saqlangan naqd qoldiq:', Math.round(Number(before?.balance)), '→', Math.round(Number(after?.balance)));
      console.log('qoldi:', await prisma.ddsTransaction.count({ where: { txNumber: 'TX-1842' } }));
      return;
    } catch (e: any) {
      if (!/reach|P1001|P1017/.test(String(e.message)) || i === 5) { console.log(String(e.message).slice(-300)); return; }
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
})().finally(() => prisma.$disconnect());
