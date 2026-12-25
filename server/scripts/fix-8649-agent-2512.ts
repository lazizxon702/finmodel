/**
 * BIR MARTALIK (egasi, 25.12.2026): TX-1931 va TX-2198 (Shaxzod, 500 000 dan) mutlaq o'chiriladi,
 * o'rniga #8649 chekida mijozga berilgan summa 3 075 000 -> 3 575 000 (agentga berilgan 500 000 shu summaning ichida).
 * Agent ulushi alohida hisoblanmaydi (agentPctOverride = 0) — aks holda 500 000 ikkinchi marta qarz bo'lardi.
 * Standart — sinov (tranzaksiya ichida bajarilib, orqaga qaytariladi); yozish: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { CalculationService } from '../src/services/calculation.service';
import { agentMonths } from '../src/services/agentMonths.service';
import { deleteDdsInTx, syncStoreDebtForDeal } from '../src/services/ledger.service';
import { lockedSchemeOf } from '../src/services/profitRules.service';
import { loadActiveCommissionRules } from '../src/services/sale.service';

const APPLY = process.argv.includes('--apply');
const n = (v: unknown) => Math.round(Number(v) * 100) / 100;

async function main() {
  for (let i = 0; i < 8; i++) { try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 1500)); } }
  const d = await prisma.deal.findFirstOrThrow({ where: { dealNumber: 8649 }, include: { store: true, provider: true, agency: true } });
  const txs = await prisma.ddsTransaction.findMany({ where: { txNumber: { in: ['TX-1931', 'TX-2198'] } }, include: { links: true } });
  if (n(d.calculatedAmount) !== 3_075_000 || d.agency?.name !== 'Shaxzod' || d.saleId) throw new Error('#8649 kutilgan holatda emas');
  if (txs.length !== 2 || txs.some((t) => t.type !== 'EXPENSE' || n(t.amount) !== 500_000 || t.stornedAt)) throw new Error('DDS yozuvlari kutilgan holatda emas');
  const K = 3_575_000;
  const c = CalculationService.calculateDeal(
    {
      customerLimit: Number(d.customerLimit), withdrawnLimit: Number(d.withdrawnLimit), calculatedAmount: K, storeName: d.store.name, providerName: d.provider.name,
      isDaftarManual: d.isDaftar, salePrice: Number(d.salePrice), receivedFromBuyer: Number(d.receivedFromBuyer), status: d.status, date: d.date,
      agencyName: d.agency!.name, lockedScheme: lockedSchemeOf(d), agentPctOverride: 0,
    },
    await loadActiveCommissionRules()
  );
  const data = {
    calculatedAmount: K, differenceAmount: n(d.withdrawnLimit) - K, agentPctOverride: 0, agentAmount: c.agentAmount, agentPct: c.agentPct,
    totalPurchaseCost: c.totalPurchaseCost, purchaseDiscountPct: c.purchaseDiscountPct, profit: c.profit, marginPct: c.marginPct,
  };
  for (const k of Object.keys(data) as (keyof typeof data)[]) console.log(' ', k, Number(d[k]), '->', data[k]);
  if (n(c.shareAmount) !== n(d.shareAmount) || n(c.agentAmount) !== 0) throw new Error("Ulush yoki agent summasi kutilmagan");
  const state = async (db: any) => ({
    acc: Object.fromEntries((await db.accountBalance.findMany()).map((a: any) => [a.account, n(a.balance)])),
    shaxzod: (await agentMonths({ id: d.agencyId!, name: 'Shaxzod' }, '2026-12', db)).totals,
    store: n((await db.storeLedgerEntry.findUnique({ where: { dealId: d.id } }))?.amount),
  });
  console.log('OLDIN', JSON.stringify(await state(prisma)));
  if (APPLY) {
    const f = path.join(__dirname, `../../backups/deal8649-agent-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(f, JSON.stringify({ deal: d, txs, store: await prisma.storeLedgerEntry.findMany({ where: { dealId: d.id } }) }, null, 2));
    console.log('nusxa', path.basename(f));
  }
  const reason = "Egasi 25.12: agentga berilgan 500 000 chekdagi berilgan summaga qo'shildi";
  await prisma.$transaction(async (tx) => {
    for (const t of txs) {
      await deleteDdsInTx(tx, t.id, { role: 'ADMIN', reason } as any);
      await tx.auditLog.create({ data: { action: 'DELETE', entity: 'DdsTransaction', entityId: t.id, oldValues: { txNumber: t.txNumber, amount: n(t.amount), account: t.account, categoryName: t.categoryName, description: t.description }, newValues: { reason } } as any });
    }
    await tx.deal.update({ where: { id: d.id }, data });
    await syncStoreDebtForDeal(tx, d.id);
    await tx.auditLog.create({ data: { action: 'UPDATE', entity: 'Deal', entityId: d.id, oldValues: Object.fromEntries(Object.keys(data).map((k) => [k, Number((d as any)[k])])), newValues: { ...data, _reason: reason } } as any });
    console.log('KEYIN', JSON.stringify(await state(tx)));
    if (!APPLY) throw new Error('SINOV: orqaga qaytarildi');
  }, { timeout: 50_000, maxWait: 15_000 });
  console.log('YOZILDI');
}
main().catch((e) => { console.log(String(e.message).slice(-300)); process.exitCode = 1; }).finally(() => prisma.$disconnect());
