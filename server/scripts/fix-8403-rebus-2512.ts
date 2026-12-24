/**
 * BIR MARTALIK (25.12.2026, egasi: "умирзок помог продать товар к ребус, а не от нашего склада … деньги будет приход как ребус"):
 * #8403 sotuv №106 dan chiqariladi (qolgan 4 chek o'zgarmaydi), uning puli 1 948 360 TX-2668 dan ajratilib Rebus kirimi bo'ladi:
 * 1 914 000 → #8403 ("Pul tushdi"), ortig'i 34 360 → Variant RB ning eng eski ochiq chekiga. Sana va kassa o'zgarmaydi.
 *   Standart — sinov: hammasi tranzaksiyada bajarilib, ORQAGA qaytariladi. YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { allocateOldestFirst, calcShareAmount, incomeCategoryFor, incomeTypeOf, inPayPeriod, resolveShareScheme } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { createDdsInTx, getAccountBalances } from '../src/services/ledger.service';
import { loadShareSchemes } from '../src/services/profitRules.service';
import { applySaleToDeals } from '../src/services/sale.service';

const APPLY = process.argv.includes('--apply');
const YM = '2026-12', NO = 8403, PRICE = 1_948_360, TOTAL = 50_475_000, SUB = 'Rebus, Variant RB';
const fmt = (n: any) => Math.round(Number(n)).toLocaleString('ru-RU');

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });
  const deal = await prisma.deal.findFirstOrThrow({ where: { dealNumber: NO }, include: { store: true, provider: true } });
  if (!deal.saleId) return console.log('Allaqachon bajarilgan:', deal.status);
  const sale = await prisma.sale.findUniqueOrThrow({ where: { id: deal.saleId }, include: { payments: true, deals: { orderBy: { dealNumber: 'asc' } }, buyer: true } });
  const pay = sale.payments[0];
  const tx0 = await prisma.ddsTransaction.findUniqueOrThrow({ where: { txNumber: 'TX-2668' }, include: { links: true, storeEntry: true, trustEntry: true } });
  if (sale.saleNumber !== 106 || sale.deals.length !== 5 || sale.payments.length !== 1 || pay.ddsTransactionId !== tx0.id || Number(pay.amount) !== TOTAL || Number(sale.totalPrice) !== TOTAL ||
      Number(tx0.amount) !== TOTAL || Number(deal.salePrice) !== PRICE || tx0.links.length || tx0.storeEntry || tx0.trustEntry || tx0.stornedAt)
    throw new Error('Kutilganidan boshqa holat — yozilmaydi');
  const scheme = resolveShareScheme(deal.store?.name, deal.provider?.name, await loadShareSchemes(), deal.date)!;
  const share = calcShareAmount(scheme, Number(deal.withdrawnLimit)).amount;
  if (share !== 1_914_000 || scheme.counterparty !== 'Rebus') throw new Error(`Ulush kutilmagan: ${share} ${scheme.counterparty}`);
  const profit = share - Number(deal.totalPurchaseCost);
  const report = async (label: string, db: any) => {
    const dec = (await providerDebt(cp, [], db)).deals.filter((d) => inPayPeriod(d.date, YM));
    const s = (n: string[] | null, k: 'expected' | 'paid' | 'left') => fmt(dec.filter((d) => !n || n.includes(d.storeName)).reduce((x, d) => x + d[k], 0));
    const me = dec.find((d) => d.dealNumber === NO);
    console.log(`${label}: jami ${dec.length} chek, kerak ${s(null, 'expected')}, to'langan ${s(null, 'paid')}, QARZ ${s(null, 'left')}; Variant RB qarz ${s(['Variant RB'], 'left')}; uch do'kon qarz ${s(['Novza RB', 'Alif RB', 'Iman'], 'left')}; #${NO} ${me ? [me.expected, me.paid, me.left].map(fmt).join(' / ') : "yo'q"}`);
    const p = await db.deal.aggregate({ where: { dealNumber: { in: sale.deals.map((d) => d.dealNumber) } }, _sum: { profit: true } });
    console.log('  5 chek foydasi', fmt(p._sum.profit));
  };
  await report('Hozir', prisma);
  console.log('Kassa', JSON.stringify(await getAccountBalances()));
  let file = '';
  if (APPLY) {
    file = path.join(__dirname, '..', '..', 'backups', `deal8403-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ sale, tx: tx0 }, null, 2));
    console.log('Nusxa:', path.basename(file));
  }
  await prisma.$transaction(async (tx) => {
    await tx.deal.update({
      where: { id: deal.id },
      data: {
        status: 'MONEY_RECEIVED', saleId: null, saleDate: null, buyerId: null, salePrice: 0, receivedFromBuyer: 0, debtRemainder: 0,
        paidCashUzs: 0, paidBank: 0, paidTransfer: 0, debtDueDate: null, paymentStatus: 'PARTIAL',
        shareScheme: scheme.kind, shareValue: scheme.value, shareAmount: share, shareEstimated: false, shareCounterparty: scheme.counterparty, sharePayDays: scheme.payDays,
        profit, marginPct: profit / share,
      },
    });
    await tx.sale.update({ where: { id: sale.id }, data: { totalPrice: TOTAL - PRICE } });
    await tx.salePayment.update({ where: { id: pay.id }, data: { amount: TOTAL - PRICE } });
    const rest0 = TOTAL - PRICE;
    await tx.ddsTransaction.update({ where: { id: tx0.id }, data: { amount: rest0, description: `Sotuv №106 - Умирзок dan qarz qaytarilishi (${fmt(rest0)} UZS)` } });
    await tx.accountBalance.update({ where: { account: 'CASH' }, data: { balance: { decrement: PRICE } } });
    await applySaleToDeals(tx, sale.id);
    const row = await createDdsInTx(tx, {
      type: 'INCOME', account: 'CASH', amount: PRICE, dateTime: tx0.dateTime, expenseType: 'INCOME_TRANSFER', categoryName: incomeCategoryFor(incomeTypeOf('PROVIDER_RETURN')!, SUB, false),
      incomeType: 'PROVIDER_RETURN', incomeSubtype: SUB, counterpartyId: cp.id, sourcePerson: 'Rebus', currency: 'UZS', createdById: tx0.createdById,
      description: `Rebus to'lovi (Умирзок orqali): chek #${NO} (oldin sotuv №106, TX-2668 ichida)`,
    });
    await tx.ddsTransaction.update({ where: { id: row.id }, data: { payMonth: YM } });
    await tx.deal.update({ where: { id: deal.id }, data: { statusChangeReason: `Sotilmagan: pul Rebus'dan olindi (${row.txNumber})` } });
    const open = (await providerDebt(cp, [], tx)).deals.filter((d) => inPayPeriod(d.date, YM) && d.storeName === 'Variant RB' && d.dealNumber !== NO && d.left > 0.5);
    const rest = allocateOldestFirst(PRICE - share, open.map((d) => ({ id: d.id, date: d.date, left: d.left })));
    if (rest.rest > 0.5) throw new Error(`Ortib qoldi ${rest.rest}`);
    await tx.ddsLink.createMany({ data: [{ id: deal.id, amount: share }, ...rest.parts].map((l) => ({ ddsTransactionId: row.id, kind: 'DEAL', dealId: l.id, amount: l.amount, fromYm: YM })) });
    for (const [entity, entityId, action] of [['Deal', deal.id, 'UPDATE'], ['Sale', sale.id, 'UPDATE'], ['DdsTransaction', tx0.id, 'UPDATE'], ['DdsTransaction', row.id, 'CREATE']])
      await tx.auditLog.create({ data: { entity, entityId, action, oldValues: { sale: 106, total: TOTAL, status: deal.status, backup: path.basename(file) } as any, newValues: { txNumber: row.txNumber, dealNumber: NO, rebusIncome: PRICE, saleTotal: rest0, _reason: "Egasi 25.12: #8403 ombordan sotilmagan, pul Rebus kirimi" } as any } });
    console.log(row.txNumber, fmt(row.amount), "| ortig'i:", rest.parts.map((p) => `#${open.find((d) => d.id === p.id)!.dealNumber} ${fmt(p.amount)}`).join(', '), '| foyda', fmt(deal.profit), '->', fmt(profit));
    await report('Keyin', tx);
    const after = await tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: { deals: { orderBy: { dealNumber: 'asc' } } } });
    console.log('Sotuv №106:', fmt(after.totalPrice), 'olingan', fmt(after.receivedAmount), 'qarz', fmt(after.debtRemainder));
    for (const d of after.deals) { const o = sale.deals.find((x) => x.id === d.id)!; console.log(`  #${d.dealNumber} narx ${fmt(o.salePrice)} -> ${fmt(d.salePrice)}, foyda ${fmt(o.profit)} -> ${fmt(d.profit)}, ${d.status}`); }
    const cash = await tx.ddsTransaction.aggregate({ where: { id: { in: [tx0.id, row.id] } }, _sum: { amount: true } });
    console.log('Ikki kirim yig\'indisi', fmt(cash._sum.amount), Number(cash._sum.amount) === TOTAL ? '= avvalgi' : 'XATO');
    if (Number(cash._sum.amount) !== TOTAL) throw new Error('Kassa mos emas');
    if (!APPLY) throw new Error('SINOV — orqaga qaytarildi');
  }, { timeout: 90_000, maxWait: 20_000 });
  console.log('YOZILDI. Kassa', JSON.stringify(await getAccountBalances()));
})()
  .catch((e) => { console.log(String(e?.message || e).slice(-500)); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
