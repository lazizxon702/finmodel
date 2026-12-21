/**
 * BIR MARTALIK (21.12.2026): #9076 (Iroda, Hamroh Nasiya, Umida) limit 1000 marta katta kiritilgan:
 * 18 432 000 000 → 18 432 000. Hamma pul maydonlari ÷1000, DDS TX chek chiqimi ÷1000, kassa (CASH) qoldig'i,
 * do'kon daftari yozuvi ÷1000. Nisbat maydonlari (foizlar) tegilmaydi.
 *   DRY-RUN: node --env-file=... ts-node --transpile-only scripts/fix-9076-limit-2112.ts
 *   YOZISH:  ... --apply
 */
import { prisma } from '../src/lib/prisma';
const APPLY = process.argv.includes('--apply');
const MONEY = ['withdrawnLimit', 'agentAmount', 'totalPurchaseCost', 'calculatedAmount', 'differenceAmount',
  'extraDaftar', 'qodirDebt', 'qodirBalance', 'greenBazarBalance', 'trustBalance', 'totalExtraBalance', 'salePrice', 'profit',
  'receivedFromBuyer', 'debtRemainder', 'trustDebtAmount', 'actualPaidAmount', 'shareAmount', 'daftarShareAmount'];
const div = (v: any) => Math.round(Number(v) / 1000);
(async () => {
  const d: any = await prisma.deal.findFirst({ where: { dealNumber: 9076 } });
  if (!d) throw new Error('#9076 yo\'q');
  if (Number(d.withdrawnLimit) !== 18432000000) throw new Error(`Kutilmagan limit ${d.withdrawnLimit} — allaqachon tuzatilganmi?`);
  const data: Record<string, number> = {};
  for (const k of MONEY) if (d[k] !== null && d[k] !== undefined && Number(d[k]) !== 0) data[k] = div(d[k]);
  // Mijoz limiti to'g'ri kiritilgan (18 432 000) — qolgan limit = mijoz limiti − yechilgan
  data.remainingLimit = Number(d.customerLimit) - data.withdrawnLimit;
  for (const k of Object.keys(data)) console.log(`deal.${k}: ${Number(d[k]).toLocaleString('ru')} → ${data[k].toLocaleString('ru')}`);
  const txs = await prisma.ddsTransaction.findMany({ where: { dealId: d.id } });
  const sls = await prisma.storeLedgerEntry.findMany({ where: { dealId: d.id } });
  let cashDelta = 0;
  for (const t of txs as any[]) {
    const nv = div(t.amount);
    const delta = (t.type === 'EXPENSE' ? 1 : -1) * (Number(t.amount) - nv);
    if (t.account === 'CASH') cashDelta += delta; else throw new Error('Kutilmagan hisob ' + t.account);
    console.log(`DDS ${t.txNumber} ${t.type} ${t.account}: ${Number(t.amount).toLocaleString('ru')} → ${nv.toLocaleString('ru')}`);
  }
  for (const s of sls as any[]) console.log(`Do'kon daftari ${s.type}: ${Number(s.amount).toLocaleString('ru')} → ${div(s.amount).toLocaleString('ru')}`);
  const ab: any = await prisma.accountBalance.findUnique({ where: { account: 'CASH' } as any });
  console.log(`AccountBalance CASH: ${Number(ab.balance).toLocaleString('ru')} → ${(Number(ab.balance) + cashDelta).toLocaleString('ru')}`);
  if (!APPLY) { console.log('DRY-RUN — yozilmadi'); await prisma.$disconnect(); return; }
  await prisma.$transaction(async (tx) => {
    await tx.deal.update({ where: { id: d.id }, data });
    for (const t of txs as any[]) await tx.ddsTransaction.update({ where: { id: t.id }, data: { amount: div(t.amount) } });
    for (const s of sls as any[]) await tx.storeLedgerEntry.update({ where: { id: s.id }, data: { amount: div(s.amount) } });
    await tx.accountBalance.update({ where: { account: 'CASH' } as any, data: { balance: { increment: cashDelta } } });
    await tx.auditLog.create({ data: { entity: 'Deal', entityId: d.id, action: 'UPDATE', oldValues: Object.fromEntries(Object.keys(data).map((k) => [k, String(d[k])])), newValues: { ...data, _reason: "Limit 1000 marta katta kiritilgan (18 432 000 000 → 18 432 000), egasi tasdig'i bilan skript fix-9076-limit-2112" } } as any });
  });
  console.log('YOZILDI');
  await prisma.$disconnect();
})().catch((e) => { console.error('ERR', e?.message); process.exit(1); });
