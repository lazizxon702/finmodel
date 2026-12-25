/**
 * BIR MARTALIK (25.12.2026, egasi ro'yxati "надо удалить TX-..."): 17 ta DDS yozuvi mutlaq o'chiriladi.
 * TX-2733 — Uzum umumiy to'lovi: qolgan Uzum to'lovlari dekabr cheklariga qayta taqsimlanadi.
 * TX-2507, TX-2527 — sotuv to'lovlari: SalePayment ham o'chadi, sotuv qarzi qaytadi. Qolgani — bog'lanmagan chiqimlar.
 *   Standart — sinov (tranzaksiya orqaga qaytariladi). YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { inPayPeriod } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { deleteDdsInTx, getAccountBalances } from '../src/services/ledger.service';
import { redistributeLumpMonth } from '../src/services/providerMonths.service';
import { applySaleToDeals, lockSale } from '../src/services/sale.service';

const APPLY = process.argv.includes('--apply');
const TX = '2733,1553,1560,1612,1617,1685,1793,2167,2255,2258,2270,2275,2294,2313,2377,2507,2527'.split(',').map((x) => `TX-${x}`);
const EXPECT = { income: 34_949_425, expense: 51_779_000 };
const fmt = (n: any) => Math.round(Number(n)).toLocaleString('ru-RU');
(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const rows = await prisma.ddsTransaction.findMany({ where: { txNumber: { in: TX } }, include: { links: true, attachments: true, carries: true, trustEntry: true, storeEntry: true, salePayment: true } });
  if (rows.length !== TX.length) throw new Error(`Topildi ${rows.length}/${TX.length}`);
  const sum = (t: string, acc?: string) => rows.filter((r) => r.type === t && (!acc || r.account === acc)).reduce((a, r) => a + Number(r.amount), 0);
  console.log(`Kirim ${fmt(sum('INCOME'))}, chiqim ${fmt(sum('EXPENSE'))} (naqd ${fmt(sum('EXPENSE', 'CASH'))}, karta ${fmt(sum('EXPENSE', 'BANK_CARD'))}); fayllar: ${rows.filter((r) => r.attachments.length).map((r) => `${r.txNumber}:${r.attachments.length}`).join(', ') || "yo'q"}`);
  if (sum('INCOME') !== EXPECT.income || sum('EXPENSE') !== EXPECT.expense) throw new Error('Summalar boshqa');
  for (const r of rows) if (r.dealId || r.transferPairId || r.stornedAt || r.stornoOfId || r.trustEntry || r.storeEntry || r.carries.length || (r.links.length && r.txNumber !== 'TX-2733')) throw new Error(`${r.txNumber}: kutilmagan bog'lanish`);
  const uz = rows.find((r) => r.txNumber === 'TX-2733')!;
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { id: uz.counterpartyId! } });
  const ym = uz.payMonth || '2026-12';
  console.log('TX-2733:', cp.name, 'umumiy:', uz.lump, 'davr:', uz.payMonth);
  const twins = await prisma.ddsTransaction.findMany({ where: { counterpartyId: cp.id, type: 'INCOME', dateTime: { gte: new Date('2026-11-30T19:00:00Z') } }, select: { txNumber: true, amount: true, dateTime: true, account: true, lump: true, payMonth: true }, orderBy: { dateTime: 'asc' } });
  console.log('Uzum kirimlari:', twins.map((t) => `${t.txNumber} ${t.dateTime.toISOString().slice(5, 10)} ${fmt(t.amount)} ${t.account}${t.lump ? ' umumiy' : ' chek'} ${t.payMonth || ''}`).join(' | '));
  const saleIds = [...new Set(rows.filter((r) => r.salePayment).map((r) => r.salePayment!.saleId))];
  const report = async (l: string, db: any) => {
    const p = await providerDebt(cp, [], db);
    const d = p.deals.filter((x: any) => inPayPeriod(x.date, '2026-12'));
    const s = (k: 'expected' | 'paid' | 'left') => fmt(d.reduce((a: number, x: any) => a + x[k], 0));
    console.log(`${l}: ${cp.name} dekabr ${d.length} chek, kerak ${s('expected')}, to'langan ${s('paid')}, QARZ ${s('left')}`);
    for (const x of await db.sale.findMany({ where: { id: { in: saleIds } }, include: { buyer: true, payments: true, deals: { select: { dealNumber: true } } } })) console.log(`${l}: sotuv №${x.saleNumber} ${x.buyer.name} cheklar ${x.deals.map((q: any) => q.dealNumber)} narx ${fmt(x.totalPrice)} olingan ${fmt(x.receivedAmount)} QARZ ${fmt(x.debtRemainder)} to'lovlar ${x.payments.map((q: any) => fmt(q.amount)).join(' + ')} ${x.paymentType}`);
  };
  await report('Hozir', prisma);
  const bal = await getAccountBalances();
  const delta = (acc: string) => sum('EXPENSE', acc) - sum('INCOME', acc);
  console.log(`Naqd ${fmt((bal as any).CASH)} -> ${fmt((bal as any).CASH + delta('CASH'))}; karta ${fmt((bal as any).BANK_CARD)} -> ${fmt((bal as any).BANK_CARD + delta('BANK_CARD'))}`);
  let file = '';
  if (APPLY) {
    const allLinks = await prisma.ddsLink.findMany({ where: { kind: 'DEAL', ddsTransaction: { counterpartyId: cp.id } } });
    const sales = await prisma.sale.findMany({ where: { id: { in: saleIds } }, include: { payments: true, deals: true } });
    file = path.join(__dirname, '..', '..', 'backups', `dds-delete-17-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ rows, allLinks, sales }, (_k, v) => (v?.type === 'Buffer' ? Buffer.from(v.data).toString('base64') : v), 2));
    console.log('Nusxa:', path.basename(file));
  }
  await prisma.$transaction(async (tx) => {
    for (const id of saleIds) await lockSale(tx, id);
    for (const r of rows) {
      if (r.salePayment) await tx.salePayment.delete({ where: { id: r.salePayment.id } });
      await deleteDdsInTx(tx, r.id, { role: 'ADMIN', reason: "Egasi buyrug'i: ro'yxat bo'yicha o'chirish" } as any);
    }
    for (const id of saleIds) await applySaleToDeals(tx, id);
    if (uz.lump) await redistributeLumpMonth(tx, cp, ym, { write: true });
    await tx.auditLog.create({ data: { entity: 'DdsTransaction', entityId: TX.join(','), action: 'DELETE', oldValues: { txNumbers: TX, backup: path.basename(file) } as any, newValues: { reason: "Egasi 25.12: ro'yxat bo'yicha o'chirish" } as any } });
    await report('Keyin', tx);
    if (!APPLY) throw new Error('SINOV — orqaga qaytarildi');
  }, { timeout: 240_000, maxWait: 20_000 });
  console.log("YOZILDI. Qolgani", await prisma.ddsTransaction.count({ where: { txNumber: { in: TX } } }), 'Kassa', JSON.stringify(await getAccountBalances()));
})().catch((e) => { console.log(String(e?.message || e).slice(-600)); process.exitCode = 1; }).finally(() => prisma.$disconnect());
