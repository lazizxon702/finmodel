/**
 * BIR MARTALIK (24.12.2026, egasi: "это самый правильный вариант, в сайте тоже должен быть так"): Rebus dekabr cheklari ulushi
 * egasining jadvalidagi foizlarga tenglashtiriladi (12–15.12 dagi farqlar), foyda faqat ulushdan hisoblangan cheklarda shu
 * farqqa o'zgaradi (eski usulda yozilgani saqlanadi — planRateApply kabi); TX-1951 bog'lanishi yangi ulushga moslanadi, umumiy
 * to'lovlar qayta taqsimlanadi; TX-2509 (16 440 000) sanasi jadvaldagidek 11.12. Kassa summasi o'zgarmaydi.
 *   Standart — sinov (tranzaksiya orqaga qaytariladi). YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { allocateOldestFirst, inPayPeriod } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { getAccountBalances } from '../src/services/ledger.service';
import { redistributeLumpMonth } from '../src/services/providerMonths.service';

const APPLY = process.argv.includes('--apply');
const YM = '2026-12', STORES = ['Novza RB', 'Alif RB', 'Iman'];
const TOTAL = 1_407_543_800, PAID = 1_281_012_250, LEFT = 126_531_550;
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');
const ymd = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
// chek, do'kon, limit, mijozga, foiz — egasining jadvali
const TABLE: [number, string, number, number, number][] = [
  [8337, 'Alif RB', 4000000, 2800000, 87], [8346, 'Alif RB', 12400000, 8804000, 87], [8354, 'Alif RB', 7900000, 5688000, 87],
  [8360, 'Iman', 6900000, 4830000, 85], [8365, 'Iman', 7500000, 5100000, 85], [8366, 'Alif RB', 7500000, 5400000, 87],
  [8367, 'Iman', 7500000, 5250000, 85], [8377, 'Iman', 9500000, 6650000, 85], [8382, 'Iman', 12000000, 8160000, 85],
  [8385, 'Iman', 6500000, 4550000, 85], [8391, 'Iman', 11000000, 7700000, 85], [8392, 'Iman', 5900000, 4130000, 85],
  [8400, 'Alif RB', 2000000, 1400000, 87], [8401, 'Iman', 5000000, 3500000, 85], [8408, 'Iman', 12500000, 9000000, 85],
  [8411, 'Alif RB', 32000000, 23360000, 87], [8418, 'Iman', 5800000, 4176000, 85], [8423, 'Alif RB', 9500000, 6840000, 87],
  [8430, 'Alif RB', 7500000, 5250000, 87], [8431, 'Alif RB', 14400000, 10368000, 87], [8433, 'Iman', 14700000, 10290000, 85],
  [8434, 'Iman', 6500000, 4420000, 85], [8436, 'Iman', 6200000, 4216000, 85], [8437, 'Iman', 12500000, 8750000, 85],
  [8438, 'Iman', 14900000, 10430000, 85], [8474, 'Alif RB', 2000000, 1400000, 87], [8475, 'Alif RB', 9500000, 6840000, 87],
  [8478, 'Iman', 5000000, 3500000, 85], [8479, 'Iman', 12000000, 8640000, 85], [8480, 'Iman', 7700000, 5400780, 85],
  [8483, 'Iman', 4000000, 2920000, 85], [8485, 'Iman', 12000000, 8400000, 85], [8491, 'Iman', 6500000, 4680000, 85],
  [8535, 'Novza RB', 19500000, 13650000, 85], [8547, 'Novza RB', 11000000, 7810000, 85], [8549, 'Novza RB', 11000000, 8250000, 85],
  [8558, 'Novza RB', 12000000, 8640000, 85], [8559, 'Novza RB', 4600000, 3312000, 85], [8561, 'Novza RB', 12000000, 8640000, 85],
  [8564, 'Novza RB', 11000000, 7920000, 85], [8573, 'Novza RB', 12000000, 8400000, 85], [8574, 'Novza RB', 5000000, 3500000, 85],
  [8586, 'Novza RB', 21600000, 15552000, 85], [8590, 'Novza RB', 11400000, 8094000, 85], [8592, 'Novza RB', 11400000, 7980000, 85],
  [8600, 'Novza RB', 16200000, 11664000, 85], [8606, 'Novza RB', 5900000, 4130000, 85], [8608, 'Novza RB', 4000000, 2800000, 85],
  [8626, 'Novza RB', 11000000, 8030000, 84], [8631, 'Novza RB', 7200000, 5112000, 84], [8632, 'Novza RB', 6500000, 4680000, 84],
  [8642, 'Alif RB', 14900000, 10728000, 87], [8643, 'Novza RB', 11000000, 8030000, 84], [8646, 'Novza RB', 7700000, 5544000, 84],
  [8649, 'Novza RB', 5000000, 3075000, 84], [8654, 'Novza RB', 14200000, 10082000, 84], [8655, 'Alif RB', 8300000, 5893000, 87],
  [8657, 'Alif RB', 4000000, 2800000, 87], [8662, 'Novza RB', 3500000, 2415000, 84], [8665, 'Novza RB', 7700000, 5390000, 84],
  [8666, 'Novza RB', 17500000, 12250000, 84], [8667, 'Novza RB', 11000000, 7920000, 84], [8668, 'Alif RB', 2000000, 1400000, 87],
  [8669, 'Alif RB', 9500000, 6745000, 87], [8673, 'Novza RB', 8400000, 5964000, 84], [8675, 'Novza RB', 3500000, 2450000, 84],
  [8680, 'Novza RB', 11000000, 7700000, 84], [8683, 'Alif RB', 6000000, 4320000, 87], [8693, 'Alif RB', 7100000, 4970000, 86],
  [8694, 'Alif RB', 4000000, 2800000, 86], [8697, 'Novza RB', 9000000, 6480000, 86], [8698, 'Novza RB', 10900000, 7630000, 86],
  [8704, 'Novza RB', 10000000, 7000000, 86], [8705, 'Alif RB', 3400000, 2380000, 86], [8706, 'Alif RB', 3400000, 2380000, 86],
  [8714, 'Alif RB', 8000000, 5680000, 86], [8716, 'Novza RB', 3500000, 2450000, 86], [8726, 'Alif RB', 5700000, 4104000, 86],
  [8728, 'Novza RB', 12000000, 8640000, 86], [8730, 'Alif RB', 10000000, 7200000, 86], [8732, 'Novza RB', 9700000, 6887000, 86],
  [8733, 'Novza RB', 6400000, 4480000, 86], [8734, 'Alif RB', 12500000, 9000000, 86], [8738, 'Alif RB', 2000000, 1400000, 86],
  [8749, 'Alif RB', 5000000, 3500000, 86], [8750, 'Alif RB', 5700000, 3990000, 86], [8753, 'Novza RB', 16600000, 11952000, 86],
  [8754, 'Alif RB', 8000000, 5760000, 86], [8757, 'Novza RB', 15000000, 10800000, 86], [8777, 'Novza RB', 6500000, 4615000, 85],
  [8793, 'Alif RB', 3500000, 2590000, 85], [8795, 'Novza RB', 3500000, 2450000, 85], [8797, 'Alif RB', 7500000, 5550000, 85],
  [8799, 'Novza RB', 10000000, 7100000, 85], [8806, 'Novza RB', 4500000, 3150000, 85], [8807, 'Novza RB', 12500000, 9000000, 85],
  [8812, 'Novza RB', 9000000, 6390000, 85], [8813, 'Alif RB', 7900000, 5530000, 85], [8833, 'Novza RB', 3500000, 2450000, 85],
  [8834, 'Alif RB', 3500000, 2450000, 85], [8835, 'Novza RB', 5500000, 3850000, 85], [8842, 'Novza RB', 7000000, 4900000, 85],
  [8844, 'Alif RB', 29000000, 21750000, 85], [8846, 'Novza RB', 9000000, 6390000, 85], [8849, 'Alif RB', 7000000, 5040000, 85],
  [8850, 'Novza RB', 5300000, 3710000, 85], [8851, 'Novza RB', 9000000, 6480000, 85], [8856, 'Alif RB', 3400000, 2380000, 85],
  [8858, 'Novza RB', 7000000, 5040000, 85], [8869, 'Alif RB', 14300000, 10296000, 85], [8870, 'Alif RB', 3400000, 2380000, 85],
  [8885, 'Alif RB', 19200000, 13824000, 85], [8886, 'Novza RB', 12000000, 8640000, 85], [8895, 'Alif RB', 15000000, 10800000, 85],
  [8896, 'Alif RB', 20300000, 14616000, 85], [8898, 'Alif RB', 3500000, 2450000, 85], [8901, 'Novza RB', 7000000, 5040000, 85],
  [8902, 'Alif RB', 13700000, 9864000, 85], [8904, 'Alif RB', 13900000, 10286000, 85], [8907, 'Alif RB', 4500000, 3195000, 85],
  [8911, 'Alif RB', 14900000, 10728000, 85], [8914, 'Novza RB', 3500000, 2502500, 85], [8927, 'Alif RB', 9400000, 6580000, 85],
  [8930, 'Novza RB', 5100000, 3570000, 85], [8931, 'Novza RB', 13600000, 9792000, 85], [8933, 'Novza RB', 5500000, 3850000, 85],
  [8934, 'Novza RB', 9600000, 6912000, 85], [8938, 'Novza RB', 4200000, 3024000, 85], [8939, 'Alif RB', 14900000, 10728000, 85],
  [8940, 'Alif RB', 8750000, 6125000, 85], [8942, 'Novza RB', 4500000, 3150000, 85], [8947, 'Alif RB', 8750000, 6300000, 85],
  [8948, 'Alif RB', 6400000, 4608000, 85], [8949, 'Alif RB', 8750000, 6125000, 85], [8952, 'Novza RB', 15000000, 10800000, 85],
  [8989, 'Novza RB', 12000000, 8496000, 85], [8992, 'Alif RB', 9500000, 6840000, 85], [8993, 'Novza RB', 10700000, 7704000, 85],
  [8996, 'Novza RB', 8200000, 5576000, 85], [9000, 'Alif RB', 16400000, 11808000, 85], [9001, 'Novza RB', 5100000, 3417000, 85],
  [9008, 'Alif RB', 5990000, 4252900, 85], [9009, 'Novza RB', 3000000, 2160000, 85], [9011, 'Alif RB', 8200000, 5904000, 85],
  [9012, 'Novza RB', 3000000, 2100000, 85], [9014, 'Alif RB', 12000000, 8640000, 85], [9022, 'Alif RB', 29998000, 21898540, 85],
  [9032, 'Alif RB', 11200000, 8064000, 85], [9038, 'Alif RB', 20600000, 15244000, 85], [9055, 'Novza RB', 6500000, 4550000, 85],
  [9056, 'Novza RB', 3500000, 2450000, 85], [9057, 'Novza RB', 13900000, 10008000, 85], [9060, 'Alif RB', 14900000, 10728000, 85],
  [9066, 'Novza RB', 5000000, 3500000, 85], [9067, 'Novza RB', 5000000, 3500000, 85], [9071, 'Novza RB', 5000000, 3500000, 85],
  [9073, 'Alif RB', 14900000, 10430000, 85], [9075, 'Alif RB', 10500000, 7560000, 85], [9081, 'Alif RB', 24000000, 17760000, 85],
  [9109, 'Novza RB', 3500000, 2450000, 85], [9111, 'Novza RB', 5000000, 3500000, 85], [9113, 'Alif RB', 5000000, 3500000, 85],
  [9114, 'Novza RB', 3500000, 2450000, 85], [9115, 'Alif RB', 5500000, 3850000, 85], [9116, 'Novza RB', 5000000, 3500000, 85],
  [9117, 'Novza RB', 15000000, 10500000, 85], [9120, 'Alif RB', 9800000, 7056000, 85], [9139, 'Novza RB', 6000000, 4260000, 85],
  [9140, 'Novza RB', 15000000, 10800000, 85], [9145, 'Novza RB', 9500000, 6745000, 85], [9151, 'Novza RB', 14900000, 10728000, 85],
  [9154, 'Novza RB', 9400000, 6768000, 85], [9175, 'Novza RB', 5000000, 3600000, 85], [9188, 'Novza RB', 12000000, 8640000, 85],
  [9191, 'Novza RB', 12000000, 8520000, 85], [8404, 'Novza RB', 12500000, 9125000, 87], [9200, 'Novza RB', 14900000, 10728000, 85],
  [9208, 'Alif RB', 7990000, 5832700, 85]
];

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });
  const deals = await prisma.deal.findMany({ where: { dealNumber: { in: TABLE.map((t) => t[0]) } } });
  const report = async (label: string, db: any) => {
    const dec = (await providerDebt(cp, [], db)).deals.filter((d) => inPayPeriod(d.date, YM));
    const three = dec.filter((d) => STORES.includes(d.storeName));
    const s = (a: typeof dec, k: 'expected' | 'paid' | 'left') => a.reduce((x, d) => x + d[k], 0);
    console.log(`${label}: ${three.length} chek, kerak ${fmt(s(three, 'expected'))}, to'langan ${fmt(s(three, 'paid'))}, QARZ ${fmt(s(three, 'left'))}; ${STORES.map((n) => `${n} ${fmt(s(three.filter((d) => d.storeName === n), 'left'))}`).join(', ')}; jami dekabr ${fmt(s(dec, 'left'))}; ortiqcha ${dec.filter((d) => d.left < -0.5).length}`);
    return { three, dec, expected: s(three, 'expected'), paid: s(three, 'paid'), left: s(three, 'left') };
  };
  const now = await report('Hozir', prisma);
  console.log('Kassa', JSON.stringify(await getAccountBalances()));
  const bad: string[] = [];
  for (const d of now.three) if (!TABLE.some((t) => t[0] === d.dealNumber)) bad.push(`saytda ortiqcha #${d.dealNumber}`);
  const changes: { d: (typeof deals)[number]; pct: number; from: number; to: number; profit: number }[] = [];
  for (const [no, store, limit, client, pct] of TABLE) {
    const d = deals.find((x) => x.dealNumber === no), v = now.three.find((x) => x.dealNumber === no);
    if (!d || !v) { bad.push(`saytda yo'q #${no}`); continue; }
    if (v.storeName !== store || Number(d.withdrawnLimit) !== limit || Number(d.calculatedAmount) !== client) bad.push(`#${no} do'kon/limit/mijoz mos emas`);
    const to = Math.round((limit * pct) / 100);
    if (Math.abs(v.expected - to) < 0.5) continue;
    if (d.saleId || d.shareAmount === null || Math.abs(Number(d.shareAmount) - v.expected) > 0.5) bad.push(`#${no} sotilgan yoki ulush boshqacha`);
    const own = Math.abs(Number(d.profit) - (v.expected - client - Number(d.agentAmount))) < 1;
    changes.push({ d, pct, from: v.expected, to, profit: own ? Number(d.profit) + to - v.expected : Number(d.profit) });
  }
  const sum = (f: (c: (typeof changes)[number]) => number) => changes.reduce((x, c) => x + f(c), 0);
  console.log(changes.map((c) => `#${c.d.dealNumber} ${ymd(c.d.date)} ${c.d.shareScheme} ${c.d.shareValue} -> ${c.pct}% ${fmt(c.from)} -> ${fmt(c.to)}`).join('\n'));
  console.log(`O'zgaradi ${changes.length} chek, ulush ${fmt(sum((c) => c.to - c.from))}; foyda ${fmt(sum((c) => c.profit - Number(c.d.profit)))} (${changes.filter((c) => c.profit !== Number(c.d.profit)).length} chekda), foydasi tegilmaydigan ${changes.filter((c) => c.profit === Number(c.d.profit)).length} ta — ulush bo'yicha hisoblansa ${fmt(sum((c) => c.profit === Number(c.d.profit) ? c.to - Number(c.d.calculatedAmount) - Number(c.d.agentAmount) - c.profit : 0))}; zarar ${changes.filter((c) => c.profit < 0).length}`);
  // Cheklar bo'yicha to'lov (TX-1951): yangi ulushdan ortig'i shu to'lovning kam qolgan eng eski cheklariga o'tadi
  const picked = await prisma.ddsLink.findMany({ where: { kind: 'DEAL', dealId: { in: changes.map((c) => c.d.id) }, ddsTransaction: { counterpartyId: cp.id, lump: false } }, include: { ddsTransaction: { select: { txNumber: true } } } });
  const relink = picked.map((l) => { const c = changes.find((x) => x.d.id === l.dealId)!; return { l, c, amount: Math.min(Number(l.amount), c.to) }; });
  const over = picked.reduce((x, l) => x + Number(l.amount), 0) - relink.reduce((x, p) => x + p.amount, 0);
  const moved = allocateOldestFirst(over, relink.filter((p) => p.c.to - p.amount > 0.5).map((p) => ({ id: p.l.id, date: p.c.d.date, left: p.c.to - p.amount })));
  for (const m of moved.parts) relink.find((p) => p.l.id === m.id)!.amount += m.amount;
  console.log(`Cheklar bo'yicha: ${[...new Set(picked.map((l) => l.ddsTransaction!.txNumber))].join(', ')} — ${picked.length} chek, ko'chadi ${fmt(over)}, ortib qoladi ${fmt(moved.rest)}`);
  if (moved.rest > 0.5 || new Set(picked.map((l) => l.ddsTransactionId)).size !== 1 || new Set(picked.map((l) => l.dealId)).size !== picked.length) bad.push("TX-1951 bog'lanishi kutilganidan boshqa");
  const tx0 = await prisma.ddsTransaction.findUniqueOrThrow({ where: { txNumber: 'TX-2509' }, include: { links: true } });
  const NEW_DATE = new Date(tx0.dateTime.getTime() - 24 * 3600_000);
  const closed = await prisma.cashDayClose.findMany({ where: { ymd: { gte: '2026-12-11' } }, select: { ymd: true } });
  console.log('TX-2509', ymd(tx0.dateTime), '->', ymd(NEW_DATE), fmt(Number(tx0.amount)), tx0.account, "| 11.12 dan yopilgan kunlar:", closed.map((c) => c.ymd).join(', ') || "yo'q");
  if (ymd(tx0.dateTime) !== '2026-12-12' || Number(tx0.amount) !== 16_440_000) bad.push('TX-2509 boshqacha');
  if (closed.some((c) => c.ymd === '2026-12-11' || c.ymd === '2026-12-12')) bad.push('11–12.12 kassa kuni yopilgan');
  const rates = await prisma.counterpartyRate.findMany({ where: { counterpartyId: cp.id } });
  console.log('Foiz qoidalari:', JSON.stringify(rates));
  if (bad.length) throw new Error('TO\'XTADI: ' + bad.join('; '));

  let file = '';
  if (APPLY) {
    const links = await prisma.ddsLink.findMany({ where: { kind: 'DEAL', ddsTransaction: { counterpartyId: cp.id } } });
    file = path.join(__dirname, '..', '..', 'backups', `rebus-table-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify({ deals: changes.map((c) => c.d), tx: tx0, links }, null, 2));
    console.log('Nusxa:', path.basename(file));
  }
  await prisma.$transaction(async (tx) => {
    for (const c of changes) {
      await tx.deal.update({ where: { id: c.d.id }, data: { shareScheme: 'PERCENT', shareValue: c.pct / 100, shareAmount: c.to, profit: c.profit, marginPct: c.profit / Number(c.d.withdrawnLimit) } });
    }
    await tx.auditLog.createMany({ data: changes.map((c) => ({ entity: 'Deal', entityId: c.d.id, action: 'UPDATE', oldValues: { shareAmount: c.from, shareValue: Number(c.d.shareValue), profit: Number(c.d.profit) } as any, newValues: { shareAmount: c.to, shareValue: c.pct / 100, profit: c.profit, backup: path.basename(file), _reason: "Egasi 24.12: Rebus dekabr jadvali bo'yicha" } as any })) });
    await tx.ddsTransaction.update({ where: { id: tx0.id }, data: { dateTime: NEW_DATE } });
    await tx.auditLog.create({ data: { entity: 'DdsTransaction', entityId: tx0.id, action: 'UPDATE', oldValues: { dateTime: tx0.dateTime } as any, newValues: { dateTime: NEW_DATE, _reason: "Egasi 24.12: Rebus dekabr jadvali bo'yicha" } as any } });
    for (const p of relink) if (Math.abs(p.amount - Number(p.l.amount)) > 0.004) await tx.ddsLink.update({ where: { id: p.l.id }, data: { amount: p.amount } });
    const r = await redistributeLumpMonth(tx, cp, YM, { write: true });
    console.log(`Umumiy to'lovlar ${r.payments} ta ${fmt(r.amount)}, avans ${fmt(r.advance)}`);
    const after = await report('Keyin', tx);
    if (after.dec.some((d) => d.left < -0.5) || r.advance > 0.5) throw new Error("TO'XTADI: ortiqcha to'langan chek yoki avans");
    if (Math.abs(after.expected - TOTAL) > 1 || Math.abs(after.paid - PAID) > 1 || Math.abs(after.left - LEFT) > 1) throw new Error('TO\'XTADI: jadval jami bilan mos emas');
    console.log('JADVAL BILAN MOS');
    if (!APPLY) throw new Error('SINOV — orqaga qaytarildi');
  }, { timeout: 120_000, maxWait: 20_000 });
  console.log('YOZILDI. Kassa', JSON.stringify(await getAccountBalances()));
})()
  .catch((e) => { console.log(String(e?.message || e).slice(-900)); if (APPLY) process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
