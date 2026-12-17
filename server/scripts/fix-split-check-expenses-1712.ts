/**
 * BIR MARTALIK (17.12.2026): bo'lingan cheklarda (AuditLog SPLIT) chek chiqimi asl chekda butunlay qolgan —
 * yangi chekka ulushini o'tkazadi (`splitCheckExpenseInTx`). Standart dry-run, `--apply` bilan yozadi.
 * Ulush = yangi chekning mijozga summasi / (asl + yangi) — bo'linish zanjiri (bir chek bir necha marta) ham tartib bilan.
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { splitCheckExpenseInTx } from '../src/services/ledger.service';

const APPLY = process.argv.includes('--apply');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean).map(Number);
(async () => {
  const logs = await prisma.auditLog.findMany({ where: { entity: 'Deal', action: 'SPLIT' }, orderBy: { createdAt: 'asc' } });
  const plan: any[] = [];
  const backup: any[] = [];
  for (const l of logs) {
    const v: any = l.newValues || {};
    const [src, dst] = await Promise.all([
      prisma.deal.findUnique({ where: { id: l.entityId }, select: { id: true, dealNumber: true, calculatedAmount: true, actualPaidAmount: true } }),
      prisma.deal.findUnique({ where: { id: v.newDealId }, select: { id: true, dealNumber: true, calculatedAmount: true, actualPaidAmount: true } }),
    ]);
    if (!src || !dst) { console.log('SKIP (chek yo\'q)', v.sourceDealNumber, '→', v.newDealNumber); continue; }
    const [sc, dc] = await Promise.all([
      prisma.ddsTransaction.findFirst({ where: { dealId: src.id, source: 'DEAL_CHECK' } }),
      prisma.ddsTransaction.findFirst({ where: { dealId: dst.id, source: 'DEAL_CHECK' } }),
    ]);
    // Asl chek bundan keyin yana bo'lingan bo'lsa — ulush shu paytdagi summalardan: keyingi bo'linishlar ham qo'shiladi
    const later = logs.filter((x) => x.entityId === src.id && x.createdAt > l.createdAt).map((x: any) => x.newValues?.newDealId);
    const laterDeals = later.length ? await prisma.deal.findMany({ where: { id: { in: later } }, select: { calculatedAmount: true } }) : [];
    const srcAtTime = Number(src.calculatedAmount) + laterDeals.reduce((s, d) => s + Number(d.calculatedAmount), 0);
    const share = Number(dst.calculatedAmount) / (srcAtTime + Number(dst.calculatedAmount));
    const paidBroken = src.actualPaidAmount !== null && dst.actualPaidAmount !== null && Number(src.actualPaidAmount) === Number(dst.actualPaidAmount);
    const row = {
      split: `#${src.dealNumber} → #${dst.dealNumber}`, sana: l.createdAt.toISOString().slice(0, 10),
      mijozga: `${Number(src.calculatedAmount)} + ${Number(dst.calculatedAmount)}`, ulush: share.toFixed(4),
      chiqim: sc ? `${sc.txNumber} ${Number(sc.amount)}` : '—', yangiChiqim: dc ? dc.txNumber : '—',
      faktik: `${src.actualPaidAmount} / ${dst.actualPaidAmount}`,
      ish: (sc && !dc ? `${sc.txNumber}: ${Number(sc.amount)} → ${Math.round(Number(sc.amount) * (1 - share))}, yangi ${Math.round(Number(sc.amount) * share)}` : 'chiqim tegilmaydi') + (paidBroken ? '; faktik bo\'linadi' : ''),
    };
    plan.push({ row, src, dst, share, needs: (!!sc && !dc) || paidBroken, paidBroken });
    backup.push({ src, dst, srcCheck: sc, dstCheck: dc });
  }
  console.table(plan.map((p) => p.row));
  const todo = plan.filter((p) => p.needs && (!ONLY.length || ONLY.includes(p.src.dealNumber)));
  console.log(`Tuzatiladigan: ${todo.length} ta bo'linish`);
  if (!APPLY) { console.log('DRY-RUN. Yozish: --apply'); return; }
  const f = path.join(__dirname, '..', '..', 'backups', `split-check-expenses-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(f, JSON.stringify(backup, null, 2));
  console.log('Nusxa:', f);
  for (const p of todo) {
    const r = await prisma.$transaction(async (tx) => {
      // faktik summa allaqachon to'g'ri bo'lsa (bo'linmagan holat emas) — uni qayta bo'lmaslik uchun vaqtincha null qilib qaytaramiz
      const keepPaid = !p.paidBroken ? { s: p.src.actualPaidAmount, d: p.dst.actualPaidAmount } : null;
      const res = await splitCheckExpenseInTx(tx as any, p.src.id, p.dst.id, p.share);
      if (keepPaid) {
        await tx.deal.update({ where: { id: p.src.id }, data: { actualPaidAmount: keepPaid.s } });
        await tx.deal.update({ where: { id: p.dst.id }, data: { actualPaidAmount: keepPaid.d } });
      }
      await tx.auditLog.create({ data: { entity: 'Deal', entityId: p.dst.id, action: 'UPDATE', newValues: { fix: 'split-check-expense-1712', ...res, share: p.share } as any } });
      return res;
    }, { timeout: 60000, maxWait: 20000 });
    console.log(p.row.split, 'yozildi:', r);
  }
})().finally(() => prisma.$disconnect());
