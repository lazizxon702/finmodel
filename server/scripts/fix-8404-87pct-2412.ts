/**
 * BIR MARTALIK (24.12.2026, egasi "Да, исправь"): #8404 ulushi 100% → 87% (Paylater Rebus'ga 12 500 000 beradi, Rebus 13% oladi).
 * Ulush 12 500 000 → 10 875 000, foyda −1 625 000; TX-2762 ning ortgan 1 625 000 i Novza RB / Alif RB / Iman ning eng eski ochiq
 * dekabr cheklariga o'tadi. Kassa o'zgarmaydi.
 *   Standart — sinov (tranzaksiya orqaga qaytariladi). YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { allocateOldestFirst, inPayPeriod } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { getAccountBalances } from '../src/services/ledger.service';

const APPLY = process.argv.includes('--apply');
const YM = '2026-12', OLD = 12_500_000, NEW = 10_875_000;
const STORES = ['Novza RB', 'Alif RB', 'Iman'];
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });
  const deal = await prisma.deal.findFirstOrThrow({ where: { dealNumber: 8404 } });
  const links = await prisma.ddsLink.findMany({ where: { kind: 'DEAL', ddsTransaction: { counterpartyId: cp.id } }, include: { ddsTransaction: { select: { txNumber: true } } } });
  const mine = links.filter((l) => l.dealId === deal.id);
  console.log('Chek:', JSON.stringify({ status: deal.status, scheme: deal.shareScheme, value: deal.shareValue, share: deal.shareAmount, est: deal.shareEstimated, cp: deal.shareCounterparty, client: deal.calculatedAmount, agent: deal.agentAmount, profit: deal.profit, margin: deal.marginPct, sale: deal.saleId }));
  console.log("Bog'lanish:", JSON.stringify(mine.map((l) => [l.ddsTransaction.txNumber, Number(l.amount)])));
  if (deal.saleId || Number(deal.withdrawnLimit) !== OLD || Number(deal.shareAmount) !== OLD || mine.length !== 1 || Number(mine[0].amount) !== OLD) throw new Error('Kutilganidan boshqa holat');

  const report = async (label: string, db: any) => {
    const dec = (await providerDebt(cp, [], db)).deals.filter((d) => inPayPeriod(d.date, YM));
    const three = dec.filter((d) => STORES.includes(d.storeName));
    const s = (a: typeof dec, k: 'expected' | 'paid' | 'left') => a.reduce((x, d) => x + d[k], 0);
    const me = dec.find((d) => d.dealNumber === 8404);
    console.log(`${label}: ${three.length} chek, kerak ${fmt(s(three, 'expected'))}, to'langan ${fmt(s(three, 'paid'))}, QARZ ${fmt(s(three, 'left'))}; ${STORES.map((n) => `${n} ${fmt(s(three.filter((d) => d.storeName === n), 'left'))}`).join(', ')}; jami dekabr ${fmt(s(dec, 'left'))}; ortiqcha to'langan ${dec.filter((d) => d.left < -0.5).length}; #8404 ${me && [me.expected, me.paid, me.left].map(fmt).join(' / ')}`);
    return three;
  };
  const before = await report('Hozir', prisma);
  console.log('Kassa', JSON.stringify(await getAccountBalances()));
  const parts = allocateOldestFirst(OLD - NEW, before.filter((d) => d.dealNumber !== 8404 && d.left > 0.5).map((d) => ({ id: d.id, date: d.date, left: d.left })));
  if (parts.rest > 0.5) throw new Error(`Ortib qoldi ${parts.rest}`);
  console.log("1 625 000 o'tadi:", parts.parts.map((p) => `#${before.find((d) => d.id === p.id)!.dealNumber} ${fmt(p.amount)}`).join(', '));

  let file = '';
  if (APPLY) {
    file = path.join(__dirname, '..', '..', 'backups', `deal8404-pct-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify({ deal, links }, null, 2));
    console.log('Nusxa:', path.basename(file));
  }
  await prisma.$transaction(async (tx) => {
    const profit = Number(deal.profit) - (OLD - NEW);
    await tx.deal.update({ where: { id: deal.id }, data: { shareScheme: 'PERCENT', shareValue: 0.87, shareAmount: NEW, shareEstimated: false, shareCounterparty: 'Rebus', profit, marginPct: profit / OLD } });
    await tx.ddsLink.update({ where: { id: mine[0].id }, data: { amount: NEW } });
    await tx.ddsLink.createMany({ data: parts.parts.map((p) => ({ ddsTransactionId: mine[0].ddsTransactionId, kind: 'DEAL', dealId: p.id, amount: p.amount, fromYm: YM })) });
    await tx.auditLog.create({ data: { entity: 'Deal', entityId: deal.id, action: 'UPDATE', oldValues: { shareAmount: OLD, profit: Number(deal.profit) } as any, newValues: { shareAmount: NEW, shareValue: 0.87, profit, backup: path.basename(file), _reason: 'Egasi 24.12: Rebus 13% oladi, ulush 87%' } as any } });
    await report('Keyin', tx);
    const sum = await tx.ddsLink.aggregate({ where: { ddsTransactionId: mine[0].ddsTransactionId }, _sum: { amount: true } });
    console.log('TX-2762 bog\'langan jami', fmt(Number(sum._sum.amount)), '| foyda', fmt(Number(deal.profit)), '->', fmt(profit));
    if (!APPLY) throw new Error('SINOV — orqaga qaytarildi');
  }, { timeout: 90_000, maxWait: 20_000 });
  console.log('YOZILDI. Kassa', JSON.stringify(await getAccountBalances()));
})()
  .catch((e) => { console.log(String(e?.message || e).slice(-600)); if (APPLY) process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
