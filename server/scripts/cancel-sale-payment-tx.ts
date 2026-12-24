/**
 * Sotuvning BITTA (yoki bir nechta) to'lovini DDS raqami bo'yicha bekor qiladi (egasi buyrug'i bilan).
 *   tsrun scripts/cancel-sale-payment-tx.ts --tx=TX-2504,TX-2505            — dry-run
 *   tsrun scripts/cancel-sale-payment-tx.ts --tx=TX-2504,TX-2505 --apply    — nusxa backups/ ga, keyin o'chiradi
 * O'chadi: SalePayment + unga bog'langan DDS kirimi (kassa qoldig'i kamayadi). Sotuv qarzi to'lovlardan qayta hisoblanadi
 * (applySaleToDeals). Sotuv narxi, tovarlar va xaridor o'zgarmaydi.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { deleteDdsInTx, getAccountBalances } from '../src/services/ledger.service';
import { applySaleToDeals, lockSale } from '../src/services/sale.service';

const APPLY = process.argv.includes('--apply');
const TX = (process.argv.find((a) => a.startsWith('--tx=')) || '').slice(5).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const fmt = (n: unknown) => Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/[,\s]/g, ' ');

(async () => {
  if (!TX.length) throw new Error('--tx=TX-.... kerak');
  console.log(APPLY ? '=== YOZISH ===' : '=== DRY-RUN (yozilmaydi) ===');
  const pays = await prisma.salePayment.findMany({
    where: { ddsTransaction: { txNumber: { in: TX } } },
    include: { ddsTransaction: true, sale: { include: { buyer: { select: { name: true } } } } },
  });
  if (pays.length !== TX.length) throw new Error(`Sotuv to'lovi topildi ${pays.length}/${TX.length}`);
  const effect: Record<string, number> = {};
  for (const p of pays) {
    const t = p.ddsTransaction!;
    effect[t.account] = (effect[t.account] || 0) - Number(t.amount);
    console.log(`${t.txNumber}  ${t.account}  ${fmt(t.amount)}  — Sotuv №${p.sale.saleNumber} (${p.sale.buyer.name}): olingan ${fmt(p.sale.receivedAmount)} → ${fmt(Number(p.sale.receivedAmount) - Number(p.amount))}, qarz ${fmt(p.sale.debtRemainder)} → ${fmt(Number(p.sale.debtRemainder) + Number(p.amount))}`);
  }
  console.log('Kassaga ta\'siri:', Object.fromEntries(Object.entries(effect).map(([k, v]) => [k, fmt(v)])));
  if (!APPLY) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.resolve(__dirname, '..', '..', 'backups', `sale-payment-cancel-${TX.join('_')}-before-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(pays, null, 1));
  console.log('Nusxa:', file);
  await prisma.$transaction(async (tx) => {
    for (const p of pays) {
      await lockSale(tx, p.saleId);
      await tx.salePayment.delete({ where: { id: p.id } });
      await deleteDdsInTx(tx, p.ddsTransactionId!);
      await applySaleToDeals(tx, p.saleId);
    }
  }, { timeout: 120_000, maxWait: 30_000 });
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } });
  if (admin) await prisma.auditLog.create({ data: { userId: admin.id, entity: 'SalePayment', entityId: TX.join(','), action: 'DELETE', oldValues: { backup: path.basename(file), txNumbers: TX }, newValues: { reason: "Egasi buyrug'i: sotuv to'lovini bekor qilish" } } });
  const sales = await prisma.sale.findMany({ where: { id: { in: pays.map((p) => p.saleId) } }, select: { saleNumber: true, receivedAmount: true, debtRemainder: true } });
  for (const s of sales) console.log(`Sotuv №${s.saleNumber}: olingan ${fmt(s.receivedAmount)}, qarz ${fmt(s.debtRemainder)}`);
  console.log('Kassa:', await getAccountBalances());
})()
  .catch((e) => { console.error('XATO:', e?.message || e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
