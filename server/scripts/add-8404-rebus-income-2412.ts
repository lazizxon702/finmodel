/**
 * BIR MARTALIK (24.12.2026, egasi: "#8404 — оплатил Умирзок, но приход как взяли от Ребуса", "2000$", "03.12, наличными"):
 * yangi Rebus kirimi 2000$ × 12 000 = 24 000 000 naqd, 03.12: 12 500 000 → #8404 (holati "Pul tushdi"), qolgani — uch do'konning
 * (Novza RB, Alif RB, Iman) eng eski ochiq dekabr cheklariga. #8404 dagi eski umumiy to'lov puli boshqa cheklarga qayta taqsimlanadi.
 *   Standart — sinov: hammasi tranzaksiyada bajarilib, ORQAGA qaytariladi. YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { allocateOldestFirst, incomeCategoryFor, incomeTypeOf, inPayPeriod } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { createDdsInTx, getAccountBalances } from '../src/services/ledger.service';
import { redistributeLumpMonth } from '../src/services/providerMonths.service';

const APPLY = process.argv.includes('--apply');
const YM = '2026-12', AMOUNT = 24_000_000, SUB = 'Rebus, Iman, Alif RB, Novza RB';
const STORES = ['Novza RB', 'Alif RB', 'Iman'];
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });
  const deal = await prisma.deal.findFirstOrThrow({ where: { dealNumber: 8404 }, include: { store: true } });
  const report = async (label: string, db: any) => {
    const dec = (await providerDebt(cp, [], db)).deals.filter((d) => inPayPeriod(d.date, YM));
    const three = dec.filter((d) => STORES.includes(d.storeName));
    const s = (a: typeof dec, k: 'expected' | 'paid' | 'left') => a.reduce((x, d) => x + d[k], 0);
    const me = dec.find((d) => d.dealNumber === 8404);
    console.log(`${label}: ${three.length} chek, kerak ${fmt(s(three, 'expected'))}, to'langan ${fmt(s(three, 'paid'))}, QARZ ${fmt(s(three, 'left'))}; jami dekabr qarz ${fmt(s(dec, 'left'))}; ortiqcha to'langan chek ${dec.filter((d) => d.left < -0.5).length}; #8404 ${me && [me.expected, me.paid, me.left].map(fmt).join(' / ')}`);
    return dec;
  };
  if (await prisma.ddsTransaction.findFirst({ where: { description: { contains: 'chek #8404' }, counterpartyId: cp.id } })) return console.log('Allaqachon yozilgan');
  if (deal.saleId || deal.status !== 'PENDING' || Number(deal.shareAmount) !== 12_500_000) throw new Error('Kutilganidan boshqa holat');
  await report('Hozir', prisma);
  console.log('Kassa', JSON.stringify(await getAccountBalances()));
  const links = await prisma.ddsLink.findMany({ where: { kind: 'DEAL', ddsTransaction: { counterpartyId: cp.id } } });
  let file = '';
  if (APPLY) {
    file = path.join(__dirname, '..', '..', 'backups', `deal8404-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ deal, links }, null, 2));
    console.log('Nusxa:', path.basename(file));
  }
  await prisma.$transaction(async (tx) => {
    const row = await createDdsInTx(tx, {
      type: 'INCOME', account: 'CASH', amount: AMOUNT, dateTime: new Date('2026-12-03T12:00:00+05:00'), expenseType: 'INCOME_TRANSFER',
      categoryName: incomeCategoryFor(incomeTypeOf('PROVIDER_RETURN')!, SUB, false), incomeType: 'PROVIDER_RETURN', incomeSubtype: SUB, counterpartyId: cp.id, sourcePerson: 'Rebus',
      currency: 'USD', amountCurrency: 2000, rate: 12000, description: "Rebus to'lovi 2000$ (Умирзок orqali): chek #8404 va eng eski cheklar",
    });
    await tx.ddsTransaction.update({ where: { id: row.id }, data: { payMonth: YM } });
    const open = (await providerDebt(cp, [], tx)).deals.filter((d) => inPayPeriod(d.date, YM) && STORES.includes(d.storeName) && d.dealNumber !== 8404 && d.left > 0.5);
    const rest = allocateOldestFirst(AMOUNT - 12_500_000, open.map((d) => ({ id: d.id, date: d.date, left: d.left })));
    if (rest.rest > 0.5) throw new Error(`Ortib qoldi ${rest.rest}`);
    await tx.ddsLink.deleteMany({ where: { dealId: deal.id, kind: 'DEAL', ddsTransaction: { counterpartyId: cp.id } } });
    await tx.ddsLink.createMany({ data: [{ id: deal.id, amount: 12_500_000 }, ...rest.parts].map((l) => ({ ddsTransactionId: row.id, kind: 'DEAL', dealId: l.id, amount: l.amount, fromYm: YM })) });
    await tx.deal.update({ where: { id: deal.id }, data: { status: 'MONEY_RECEIVED', statusChangeReason: `Pul Rebus'dan olindi (${row.txNumber})` } });
    const r = await redistributeLumpMonth(tx, cp, YM, { write: true });
    await tx.auditLog.create({ data: { entity: 'DdsTransaction', entityId: row.id, action: 'CREATE', newValues: { txNumber: row.txNumber, amount: AMOUNT, dealNumber: 8404, backup: path.basename(file), _reason: 'Egasi 24.12: 2000$ naqd, 03.12, Rebus kirimi' } as any } });
    console.log(row.txNumber, fmt(Number(row.amount)), `bog'lanish: #8404 + ${rest.parts.length} chek; umumiy to'lovlar ${r.payments} ta ${fmt(r.amount)}, avans ${r.advance}`);
    await report('Keyin', tx);
    const sum = await tx.ddsLink.groupBy({ by: ['ddsTransactionId'], where: { ddsTransaction: { counterpartyId: cp.id } }, _sum: { amount: true } });
    const t = await tx.ddsTransaction.findMany({ where: { id: { in: sum.map((x) => x.ddsTransactionId) } }, select: { id: true, txNumber: true, amount: true } });
    console.log("To'liq bog'lanmagan yoki ortiqcha:", JSON.stringify(t.map((x) => [x.txNumber, +x.amount - Number(sum.find((s) => s.ddsTransactionId === x.id)!._sum.amount)]).filter((x) => Math.abs(x[1] as number) > 0.5)));
    if (!APPLY) throw new Error('SINOV — orqaga qaytarildi');
  }, { timeout: 90_000, maxWait: 20_000 });
  console.log('YOZILDI. Kassa', JSON.stringify(await getAccountBalances()));
})()
  .catch((e) => console.log(String(e?.message || e).slice(-500)))
  .finally(() => prisma.$disconnect());
