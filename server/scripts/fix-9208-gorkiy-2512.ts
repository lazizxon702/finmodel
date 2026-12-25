/**
 * BIR MARTALIK (25.12.2026, egasi: "чек 9208 у него было горький медиа парк, а не алиф рб"): #9208 do'koni Alif RB → Media park Gorkiy.
 * Sxema tovar (GOODS): ulush = to'liq limit (sotilguncha baho), Rebus qarzidan chiqadi; do'kon daftari ko'chadi. Mijozga berilgan summa,
 * agent ulushi va kassa o'zgarmaydi.   Standart — sinov (tranzaksiya ORQAGA qaytariladi). YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { calcShareAmount, inPayPeriod, resolveCommission, resolveShareScheme } from '../src/services/calculation.service';
import { storeProviderProblem } from '../src/services/dealChecks.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { getAccountBalances, syncStoreDebtForDeal } from '../src/services/ledger.service';
import { loadShareSchemes } from '../src/services/profitRules.service';
import { loadActiveCommissionRules } from '../src/services/sale.service';

const APPLY = process.argv.includes('--apply');
const fmt = (n: any) => Math.round(Number(n)).toLocaleString('ru-RU');
(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });
  const deal = await prisma.deal.findFirstOrThrow({ where: { dealNumber: 9208 }, include: { store: true, provider: true, agency: true } });
  const to = await prisma.store.findUniqueOrThrow({ where: { name: 'Media park Gorkiy' } });
  if (deal.storeId === to.id) return console.log('Allaqachon bajarilgan');
  const links = await prisma.ddsLink.count({ where: { dealId: deal.id } });
  if (deal.store?.name !== 'Alif RB' || deal.saleId || deal.status !== 'PENDING' || links) throw new Error('Kutilganidan boshqa holat — yozilmaydi');
  const ledger = await prisma.storeLedgerEntry.findMany({ where: { dealId: deal.id } });
  const rules: any = await loadActiveCommissionRules();
  for (const s of ['Alif RB', to.name]) console.log('Komissiya', s, JSON.stringify((resolveCommission as any)(s, deal.provider?.name, rules, deal.date, deal.agency?.name)));
  console.log('Juftlik muammosi:', await storeProviderProblem(prisma, to, deal.provider!));
  const kpi = await prisma.kpiRate.findMany();
  const kr = (storeId: string) => Number(kpi.find((r) => r.providerId === deal.providerId)?.rate ?? kpi.find((r) => !r.providerId && r.storeId === storeId)?.rate ?? kpi.find((r) => !r.providerId && !r.storeId)?.rate);
  console.log(`Registrator ${deal.sellerName} stavkasi: ${fmt(kr(deal.storeId!))} -> ${fmt(kr(to.id))}`);
  const scheme = resolveShareScheme(to.name, deal.provider?.name, await loadShareSchemes(), deal.date)!;
  const sh = calcShareAmount(scheme, Number(deal.withdrawnLimit));
  const profit = sh.amount - Number(deal.calculatedAmount) - Number(deal.agentAmount);
  console.log(`Sxema ${scheme.kind}; ulush ${fmt(deal.shareAmount)} -> ${fmt(sh.amount)} (baho: ${sh.estimated}); foyda ${fmt(deal.profit)} -> ${fmt(profit)}; mijozga ${fmt(deal.calculatedAmount)}, agent ${fmt(deal.agentAmount)}`);
  const report = async (l: string, db: any) => {
    const d = (await providerDebt(cp, [], db)).deals.filter((x) => inPayPeriod(x.date, '2026-12'));
    const s = (n: string | null, k: 'expected' | 'paid' | 'left') => fmt(d.filter((x) => !n || x.storeName === n).reduce((a, x) => a + x[k], 0));
    console.log(`${l}: Rebus dekabr ${d.length} chek, kerak ${s(null, 'expected')}, to'langan ${s(null, 'paid')}, QARZ ${s(null, 'left')}; Alif RB qarz ${s('Alif RB', 'left')}`);
  };
  await report('Hozir', prisma);
  let file = '';
  if (APPLY) {
    file = path.join(__dirname, '..', '..', 'backups', `deal9208-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ deal, ledger }, null, 2));
    console.log('Nusxa:', path.basename(file));
  }
  await prisma.$transaction(async (tx) => {
    await tx.deal.update({ where: { id: deal.id }, data: { storeId: to.id, shareScheme: scheme.kind, shareValue: scheme.value, shareAmount: sh.amount, shareEstimated: sh.estimated, shareCounterparty: scheme.counterparty || null, sharePayDays: scheme.payDays ?? null, profit, marginPct: profit / Number(deal.withdrawnLimit) } });
    await syncStoreDebtForDeal(tx, deal.id);
    await tx.auditLog.create({ data: { entity: 'Deal', entityId: deal.id, action: 'UPDATE', oldValues: { storeId: deal.storeId, store: deal.store, profit: deal.profit, shareAmount: deal.shareAmount, backup: path.basename(file) } as any, newValues: { storeId: to.id, store: to, profit, shareAmount: sh.amount, _reason: "Egasi 25.12: do'kon Media park Gorkiy, Alif RB emas" } as any } });
    await report('Keyin', tx);
    console.log("Do'kon daftari:", JSON.stringify((await tx.storeLedgerEntry.findMany({ where: { dealId: deal.id } })).map((x) => [x.storeId === to.id ? to.name : x.storeId, x.type, Number(x.amount)])));
    if (!APPLY) throw new Error('SINOV — orqaga qaytarildi');
  }, { timeout: 60_000, maxWait: 20_000 });
  console.log('YOZILDI. Kassa', JSON.stringify(await getAccountBalances()));
})().catch((e) => { console.log(String(e?.message || e).slice(-500)); process.exitCode = 1; }).finally(() => prisma.$disconnect());
