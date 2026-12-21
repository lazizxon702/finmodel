// BIR MARTALIK (16.12.2026, egasi "Да, перенеси"): TX-2050 (Sotuv №77 to'lovi) va uning SalePayment sanasi 16.12 → 02.12 (sotuv sanasi).
import { PrismaClient } from '@prisma/client';
import fs from 'fs';
const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const NEW_DATE = new Date('2026-12-02T07:00:00.000Z');
(async () => {
  const tx = await prisma.ddsTransaction.findUnique({ where: { txNumber: 'TX-2050' } });
  if (!tx) throw new Error('TX-2050 topilmadi');
  const sp = await prisma.salePayment.findFirst({ where: { ddsTransactionId: tx.id } });
  if (!sp) throw new Error("SalePayment topilmadi");
  console.log('TX-2050', tx.dateTime.toISOString(), '→', NEW_DATE.toISOString(), String(tx.amount));
  console.log('SalePayment', sp.date.toISOString(), '→', NEW_DATE.toISOString());
  if (!APPLY) { console.log('DRY-RUN'); return; }
  fs.mkdirSync('../backups', { recursive: true });
  const f = `../backups/tx2050-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  fs.writeFileSync(f, JSON.stringify({ tx, sp }, null, 1));
  await prisma.$transaction([
    prisma.ddsTransaction.update({ where: { id: tx.id }, data: { dateTime: NEW_DATE } }),
    prisma.salePayment.update({ where: { id: sp.id }, data: { date: NEW_DATE } }),
  ]);
  const a = await prisma.ddsTransaction.findUnique({ where: { id: tx.id } });
  const b = await prisma.salePayment.findUnique({ where: { id: sp.id } });
  console.log('YOZILDI. backup', f, '| TX', a!.dateTime.toISOString(), '| SP', b!.date.toISOString());
})().finally(() => prisma.$disconnect());
