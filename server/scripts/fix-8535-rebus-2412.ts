/**
 * BIR MARTALIK (24.12.2026, egasi: "сумма которое пришло от умирзока должно делать приход как ребус, проданного товар считать
 * как не проданно, не на склад, а как получил деньги"): #8535 — sotuv №68 bekor, TX-2509 (16 440 000) Rebus kirimi bo'lib
 * shu chekka bog'lanadi, chek holati "Pul tushdi". Kassa, sana, summa o'zgarmaydi.
 *   DRY-RUN: ... scripts/fix-8535-rebus-2412.ts      YOZISH: ... --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { calcShareAmount, incomeCategoryFor, incomeTypeOf, resolveShareScheme } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { getAccountBalances } from '../src/services/ledger.service';
import { loadShareSchemes } from '../src/services/profitRules.service';

const APPLY = process.argv.includes('--apply');
const PARTS = ['Rebus', 'Novza RB', 'Iman', 'Alif RB'];
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });
  const report = async (label: string) => {
    const [debt, bal] = await Promise.all([providerDebt(cp, PARTS), getAccountBalances()]);
    const from = new Date('2026-12-01T00:00:00+05:00');
    const dec = debt.deals.filter((d) => new Date(d.date) >= from);
    const three = dec.filter((d) => ['Novza RB', 'Alif RB', 'Iman'].includes(d.storeName));
    const s = (a: typeof dec, k: 'expected' | 'paid' | 'left') => fmt(a.reduce((x, d) => x + d[k], 0));
    console.log(`${label}: uch do'kon ${three.length} chek, kerak ${s(three, 'expected')}, to'langan ${s(three, 'paid')}, QARZ ${s(three, 'left')}; jami dekabr ${dec.length} chek, qarz ${s(dec, 'left')}; kassa ${JSON.stringify(bal)}`);
    console.log('  #8535:', JSON.stringify(dec.filter((d) => d.dealNumber === 8535).map((d) => ({ expected: d.expected, paid: d.paid, left: d.left }))));
  };
  const deal = await prisma.deal.findFirstOrThrow({ where: { dealNumber: 8535 }, include: { store: true, provider: true } });
  const tx0 = await prisma.ddsTransaction.findUniqueOrThrow({ where: { txNumber: 'TX-2509' }, include: { links: true, storeEntry: true, trustEntry: true } });
  await report('Hozir');
  if (!deal.saleId) return console.log("Allaqachon bajarilgan:", deal.status, tx0.incomeType, JSON.stringify(tx0.links));
  const sale = await prisma.sale.findUniqueOrThrow({ where: { id: deal.saleId }, include: { payments: true, deals: { select: { id: true } }, buyer: { select: { name: true } } } });
  const pay = sale.payments[0];
  if (sale.saleNumber !== 68 || sale.deals.length !== 1 || sale.payments.length !== 1 || pay.ddsTransactionId !== tx0.id || Number(tx0.amount) !== 16_440_000 || tx0.links.length || tx0.storeEntry || tx0.trustEntry || tx0.stornedAt || tx0.source !== 'SALE_PAYMENT')
    throw new Error('Kutilganidan boshqa holat — yozilmaydi');

  const scheme = resolveShareScheme(deal.store?.name, deal.provider?.name, await loadShareSchemes(), deal.date)!;
  const share = calcShareAmount(scheme, Number(deal.withdrawnLimit)).amount;
  const cost = Number(deal.totalPurchaseCost);
  const profit = share - cost;
  const category = incomeCategoryFor(incomeTypeOf('PROVIDER_RETURN')!, 'Rebus, Novza RB', false);
  const sample = await prisma.ddsTransaction.findUnique({ where: { txNumber: 'TX-2704' }, select: { categoryName: true, expenseType: true, sourcePerson: true, incomeSubtype: true, currency: true } });
  console.log('Namuna TX-2704:', JSON.stringify(sample), '| TX-2509 hozir:', tx0.categoryName, tx0.expenseType, tx0.currency);
  console.log(`Sxema ${scheme.kind} ${scheme.value} ← ${scheme.counterparty}; ulush ${fmt(share)}; foyda ${fmt(Number(deal.profit))} -> ${fmt(profit)}; chekda qoladigan qarz ${fmt(share - 16_440_000)}; mijoz ismi xaridorniki: ${deal.customerName === sale.buyer.name}`);
  if (!APPLY) return console.log('DRY-RUN — yozilmadi');

  const file = path.join(__dirname, '..', '..', 'backups', `deal8535-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ deal, sale, tx: tx0 }, null, 2));
  console.log('Nusxa:', path.basename(file));
  await prisma.$transaction(async (tx) => {
    await tx.deal.update({
      where: { id: deal.id },
      data: {
        status: 'MONEY_RECEIVED', saleId: null, saleDate: null, buyerId: null, salePrice: 0, receivedFromBuyer: 0, debtRemainder: 0,
        paidCashUzs: 0, paidBank: 0, paidTransfer: 0, debtDueDate: null, paymentStatus: 'PARTIAL',
        statusChangeReason: "Sotilmagan: pul Rebus'dan olindi (TX-2509)",
        shareScheme: scheme.kind, shareValue: scheme.value, shareAmount: share, shareEstimated: false, shareCounterparty: scheme.counterparty, sharePayDays: scheme.payDays,
        profit, marginPct: share > 0 ? profit / share : 0,
      },
    });
    await tx.sale.delete({ where: { id: sale.id } }); // SalePayment kaskad bilan; DDS yozuvi qoladi
    await tx.ddsTransaction.update({
      where: { id: tx0.id },
      data: {
        source: 'MANUAL', incomeType: 'PROVIDER_RETURN', incomeSubtype: 'Rebus, Novza RB', expenseType: 'INCOME_TRANSFER', counterpartyId: cp.id, sourcePerson: 'Rebus', categoryName: category,
        payMonth: '2026-12', lump: false, needsReview: false, reviewReason: null, description: "Rebus to'lovi: chek #8535 (oldin sotuv №68, Умирзок deb yozilgan)",
      },
    });
    await tx.ddsLink.create({ data: { ddsTransactionId: tx0.id, kind: 'DEAL', dealId: deal.id, amount: 16_440_000, fromYm: '2026-12' } });
    for (const [entity, entityId] of [['Deal', deal.id], ['DdsTransaction', tx0.id]])
      await tx.auditLog.create({ data: { entity, entityId, action: 'UPDATE', oldValues: { sale: 68, buyer: sale.buyer.name, status: deal.status, categoryName: tx0.categoryName, backup: path.basename(file) } as any, newValues: { status: 'MONEY_RECEIVED', incomeType: 'PROVIDER_RETURN', counterparty: 'Rebus', _reason: "Egasi 24.12: #8535 sotilmagan, pul Rebus kirimi" } as any } });
  }, { timeout: 60_000, maxWait: 20_000 });
  console.log('YOZILDI');
  await report('Keyin');
})()
  .catch((e) => { console.log('XATO:', String(e?.message || e).slice(-500)); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
