/**
 * BIR MARTALIK (egasi, 24.12.2026): #8657 (Mehriddin, 4 000 000) registrator xatosi bilan Davlatbekdagi Irodaga yozilgan —
 * Jahongirdagi Irodaga o'tkaziladi va agent ulushi/foyda Jahongir qoidasi bilan qayta hisoblanadi.
 * Limit, mijozga berilgan summa, ulush sxemasi va DDS'ga tegilmaydi. Standart — dry-run, yozish: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { CalculationService } from '../src/services/calculation.service';
import { syncStoreDebtForDeal } from '../src/services/ledger.service';
import { loadActiveCommissionRules } from '../src/services/sale.service';
import { lockedSchemeOf } from '../src/services/profitRules.service';
import { operatorSharePctForDeal } from '../src/services/team.service';

const FROM = '0f79fb96-47b1-4962-bc70-3a332f3ec332'; // Iroda / Davlatbek
const TO = '27a3461e-dde0-4011-a8e0-56185e1fccfd'; // Iroda / Jahongir

(async () => {
  const d = await prisma.deal.findFirstOrThrow({ where: { dealNumber: 8657 }, include: { store: true, provider: true, agency: true } });
  if (d.agentId !== FROM || d.customerName !== 'Mehriddin') throw new Error("Chek kutilgan holatda emas (allaqachon ko'chirilganmi?)");
  const to = await prisma.agent.findUniqueOrThrow({ where: { id: TO }, include: { agency: true } });
  const links = await prisma.ddsLink.findMany({ where: { dealId: d.id } });
  const pct = await operatorSharePctForDeal(to.agency.name, TO, d.date, prisma, Number(d.withdrawnLimit));
  const c = CalculationService.calculateDeal(
    {
      customerLimit: Number(d.customerLimit), withdrawnLimit: Number(d.withdrawnLimit), calculatedAmount: Number(d.calculatedAmount),
      storeName: d.store.name, providerName: d.provider.name, isDaftarManual: d.isDaftar, salePrice: Number(d.salePrice),
      receivedFromBuyer: Number(d.receivedFromBuyer), status: d.status, date: d.date, agencyName: to.agency.name, operatorSharePct: pct,
      lockedScheme: lockedSchemeOf(d), agentPctOverride: d.agentPctOverride === null ? null : Number(d.agentPctOverride),
      daftarShareAmount: d.daftarShareAmount === null ? null : Number(d.daftarShareAmount),
    },
    await loadActiveCommissionRules()
  );
  const r = (n: any) => Math.round(Number(n));
  const data = { agentAmount: c.agentAmount, totalPurchaseCost: c.totalPurchaseCost, agentPct: c.agentPct, purchaseDiscountPct: c.purchaseDiscountPct, profit: c.profit, marginPct: c.marginPct };
  console.log(`#8657 ${d.agency?.name} -> ${to.agency.name} (${to.name}), pog'ona ${pct}`);
  for (const k of Object.keys(data) as (keyof typeof data)[]) console.log(' ', k, Number(d[k]), '->', data[k]);
  console.log('  ulush sxemasi', r(d.shareAmount), '->', r(c.shareAmount), "| bog'langan to'lovlar:", links.map((l: any) => [l.kind, Number(l.amount)]));
  // Provayder to'lovi (DEAL) operatorga bog'liq emas; faqat agentga to'langan pul bo'lsa to'xtaymiz
  if (links.some((l: any) => l.kind === 'AGENT')) throw new Error("Agentga to'lov bor — qo'lda ko'rish kerak");
  if (r(d.shareAmount) !== r(c.shareAmount)) throw new Error("Ulush o'zgardi — kutilmagan");
  if (!process.argv.includes('--apply')) return console.log('DRY-RUN: hech narsa yozilmadi');
  fs.writeFileSync(path.join(__dirname, `../../backups/deal8657-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(d, null, 2));
  await prisma.$transaction(async (tx) => {
    await tx.deal.update({ where: { id: d.id }, data: { ...data, agentId: TO, agencyId: to.agencyId } });
    await syncStoreDebtForDeal(tx, d.id);
    await tx.auditLog.create({
      data: {
        action: 'UPDATE', entity: 'Deal', entityId: d.id,
        oldValues: { agentId: FROM, agencyId: d.agencyId, agentAmount: String(d.agentAmount), profit: String(d.profit), totalPurchaseCost: String(d.totalPurchaseCost) },
        newValues: { agentId: TO, agencyId: to.agencyId, agentAmount: String(c.agentAmount), profit: String(c.profit), totalPurchaseCost: String(c.totalPurchaseCost), _reason: "Egasi: registrator adashib boshqa agentlikdagi Irodani tanlagan" },
      },
    });
  }, { timeout: 60000, maxWait: 20000 });
  console.log('YOZILDI');
})()
  .catch((e) => { console.error(String(e.message).split('\n').filter(Boolean).slice(-2).join(' ')); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
