/**
 * BIR MARTALIK (24.12.2026, egasi: "надо удалить сумму 24 000 000 (2000$) я ошибочно написал его"): TX-2762 mutlaq o'chiriladi,
 * naqd −24 000 000; #8404 holati oldingisiga (PENDING) qaytadi, 87% ulushi qoladi; umumiy to'lovlar dekabr cheklariga qayta taqsimlanadi.
 *   Standart — sinov (tranzaksiya orqaga qaytariladi). YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { inPayPeriod } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { deleteDdsInTx, getAccountBalances } from '../src/services/ledger.service';
import { redistributeLumpMonth } from '../src/services/providerMonths.service';

const APPLY = process.argv.includes('--apply');
const YM = '2026-12', STORES = ['Novza RB', 'Alif RB', 'Iman'];
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });
  const row = await prisma.ddsTransaction.findFirst({ where: { txNumber: 'TX-2762' }, include: { links: true, attachments: { select: { id: true } }, trustEntry: true, storeEntry: true, salePayment: true, carries: true } });
  if (!row) return console.log('TX-2762 yo\'q — allaqachon o\'chirilgan');
  const deal = await prisma.deal.findFirstOrThrow({ where: { dealNumber: 8404 } });
  const linked = await prisma.deal.findMany({ where: { id: { in: row.links.map((l) => l.dealId!) } }, select: { id: true, dealNumber: true, status: true } });
  console.log(row.txNumber, row.dateTime.toISOString(), row.type, row.account, fmt(Number(row.amount)), row.description);
  console.log('Cheklar:', row.links.map((l) => { const d = linked.find((x) => x.id === l.dealId)!; return `#${d.dealNumber} ${fmt(Number(l.amount))} ${d.status}`; }).join(', '), '| #8404', deal.status, fmt(Number(deal.shareAmount)));
  if (Number(row.amount) !== 24_000_000 || row.type !== 'INCOME' || row.account !== 'CASH' || row.counterpartyId !== cp.id || row.stornedAt || row.dealId || row.salePayment || row.storeEntry || row.trustEntry || row.carries.length || row.attachments.length || deal.saleId || deal.status !== 'MONEY_RECEIVED') throw new Error('Kutilganidan boshqa holat');
  const links = await prisma.ddsLink.findMany({ where: { kind: 'DEAL', ddsTransaction: { counterpartyId: cp.id } } });
  const report = async (label: string, db: any) => {
    const dec = (await providerDebt(cp, [], db)).deals.filter((d) => inPayPeriod(d.date, YM));
    const three = dec.filter((d) => STORES.includes(d.storeName));
    const s = (a: typeof dec, k: 'expected' | 'paid' | 'left') => a.reduce((x, d) => x + d[k], 0);
    const me = dec.find((d) => d.dealNumber === 8404);
    console.log(`${label}: ${three.length} chek, kerak ${fmt(s(three, 'expected'))}, to'langan ${fmt(s(three, 'paid'))}, QARZ ${fmt(s(three, 'left'))}; ${STORES.map((n) => `${n} ${fmt(s(three.filter((d) => d.storeName === n), 'left'))}`).join(', ')}; jami dekabr ${fmt(s(dec, 'left'))}; ortiqcha ${dec.filter((d) => d.left < -0.5).length}; #8404 ${me && [me.expected, me.paid, me.left].map(fmt).join(' / ')}`);
  };
  await report('Hozir', prisma);
  console.log('Kassa', JSON.stringify(await getAccountBalances()));
  let file = '';
  if (APPLY) {
    file = path.join(__dirname, '..', '..', 'backups', `dds-delete-TX-2762-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify({ row, deal, links }, null, 2));
    console.log('Nusxa:', path.basename(file));
  }
  await prisma.$transaction(async (tx) => {
    await deleteDdsInTx(tx, row.id, { role: 'ADMIN', reason: 'Egasi: xato yozilgan kirim' } as any);
    await tx.deal.update({ where: { id: deal.id }, data: { status: 'PENDING', statusChangeReason: 'Omborga qabul qilish kutilmoqda' } });
    const r = await redistributeLumpMonth(tx, cp, YM, { write: true });
    await tx.auditLog.create({ data: { entity: 'DdsTransaction', entityId: row.id, action: 'DELETE', oldValues: { txNumber: row.txNumber, amount: 24_000_000, dealNumber: 8404, backup: path.basename(file) } as any, newValues: { reason: 'Egasi 24.12: 2000$ xato yozilgan' } as any } });
    console.log(`Umumiy to'lovlar ${r.payments} ta ${fmt(r.amount)}, avans ${fmt(r.advance)}`);
    await report('Keyin', tx);
    if (!APPLY) throw new Error('SINOV — orqaga qaytarildi');
  }, { timeout: 90_000, maxWait: 20_000 });
  console.log('YOZILDI. Kassa', JSON.stringify(await getAccountBalances()));
})()
  .catch((e) => { console.log(String(e?.message || e).slice(-600)); if (APPLY) process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
