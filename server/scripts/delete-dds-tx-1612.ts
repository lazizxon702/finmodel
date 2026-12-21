/**
 * DDS yozuvlarini MUTLAQ o'chirish (storno yozuvlari bilan birga) — egasi buyrug'i bilan.
 *   tsrun scripts/delete-dds-tx-1612.ts --tx=TX-1980[,TX-...]          — dry-run
 *   tsrun scripts/delete-dds-tx-1612.ts --tx=TX-1980 --apply
 * Yozishdan oldin yozuvlar nusxasi backups/ ga saqlanadi. Sotuv/Trust/do'kon/o'tkazma/chekka bog'langan yozuv o'chirilmaydi.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { deleteDdsInTx, getAccountBalances, getCashOpening, saveCashOpening } from '../src/services/ledger.service';
import { revertLinksInTx } from '../src/services/incomeLink.service';

const txArg = process.argv.find((a) => a.startsWith('--tx='));
const TX = txArg ? txArg.slice(5).split(',').map((x) => x.trim().toUpperCase()).filter(Boolean) : [];
if (!TX.length) throw new Error('--tx=TX-.... bering');
const APPLY = process.argv.includes('--apply');
const OPENING_CASH: number | null = null;
// Yangi "extra" ustuni jonli bazada hali bo'lmasligi mumkin — faqat kerakli ustunlar o'qiladi
const BASE = {
  id: true, txNumber: true, dateTime: true, type: true, account: true, amount: true, categoryName: true, description: true,
  sourcePerson: true, source: true, dealId: true, transferPairId: true, stornoOfId: true, stornedAt: true, incomeType: true,
  counterpartyId: true, createdAt: true,
} as const;
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/,/g, ' ');

(async () => {
  const originals = await prisma.ddsTransaction.findMany({
    where: { txNumber: { in: TX } },
    select: {
      ...BASE,
      links: true,
      attachments: { select: { id: true, fileName: true } },
      trustEntry: { select: { id: true } },
      storeEntry: { select: { id: true } },
      salePayment: { select: { id: true } },
    },
  });
  if (originals.length !== TX.length) throw new Error(`Topildi ${originals.length}/${TX.length}: ${originals.map((o) => o.txNumber).join(', ')}`);
  const stornos = await prisma.ddsTransaction.findMany({ where: { stornoOfId: { in: originals.map((o) => o.id) } }, select: BASE });
  for (const o of originals) {
    if (o.salePayment || o.trustEntry || o.storeEntry || o.transferPairId || (o.dealId && o.source !== 'DEAL_CHECK' && o.source !== 'DEAL_ROUNDING')) {
      throw new Error(`${o.txNumber} boshqa hujjatga bog'langan (sotuv/Trust/do'kon/o'tkazma/chek) — to'xtatildi`);
    }
  }

  console.log(APPLY ? '=== YOZISH ===' : '=== DRY-RUN (yozilmaydi) ===');
  let cashEffect: Record<string, number> = {};
  const add = (acc: string, type: string, amount: number, sign: number) => {
    // o'chirish: kirim qoldiqni kamaytiradi, chiqim — oshiradi
    cashEffect[acc] = (cashEffect[acc] || 0) + sign * (type === 'INCOME' ? -amount : amount);
  };
  for (const o of originals) {
    const st = stornos.find((s) => s.stornoOfId === o.id);
    console.log(
      `${o.txNumber}  ${o.dateTime.toISOString().slice(0, 10)}  ${o.type}  ${o.account}  ${fmt(Number(o.amount))}  "${o.categoryName}" — ${o.description || ''}` +
        `  | bog'lanish: ${o.links.length}, fayl: ${o.attachments.length}` +
        (st ? `  | storno yozuvi ${st.txNumber} (${st.type} ${fmt(Number(st.amount))}) ham o'chadi` : '  | storno qilinmagan')
    );
    add(o.account, o.type, Number(o.amount), 1);
    if (st) add(st.account, st.type, Number(st.amount), 1);
  }
  console.log("Qoldiqqa ta'siri:", Object.fromEntries(Object.entries(cashEffect).map(([k, v]) => [k, fmt(v)])));
  const ymds = Array.from(new Set(originals.map((o) => new Date(o.dateTime.getTime() + 5 * 3600_000).toISOString().slice(0, 10))));
  const closed = await prisma.cashDayClose.findMany({ where: { ymd: { in: ymds } }, select: { ymd: true } });
  if (closed.length) console.log('DIQQAT: yopilgan kunlar:', closed.map((c) => c.ymd).join(', '));
  console.log('Oy boshidagi qoldiq hozir:', await getCashOpening(), OPENING_CASH !== null ? `→ naqd ${fmt(OPENING_CASH)}` : '(o\'zgarmaydi)');

  if (!APPLY) {
    await prisma.$disconnect();
    return;
  }
  if (OPENING_CASH !== null && !(OPENING_CASH >= 0)) throw new Error("--opening-cash noto'g'ri");

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(__dirname, '..', '..', 'backups', `dds-delete-${TX.join('_')}-before-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify({ originals, stornos, opening: await getCashOpening() }, null, 2));
  console.log('Nusxa:', file);

  await prisma.$transaction(async (tx) => {
    for (const s of stornos) await deleteDdsInTx(tx, s.id, { role: 'ADMIN', reason: "Egasi buyrug'i: mutlaq o'chirish" });
    for (const o of originals) {
      if (!o.stornedAt) await revertLinksInTx(tx, { id: o.id, incomeType: o.incomeType });
      await deleteDdsInTx(tx, o.id, { role: 'ADMIN', reason: "Egasi buyrug'i: mutlaq o'chirish" });
    }
  }, { timeout: 120_000, maxWait: 30_000 });
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  await prisma.auditLog.create({
    data: {
      userId: admin?.id || null,
      entity: 'DdsTransaction',
      entityId: TX.join(','),
      action: 'DELETE',
      oldValues: { txNumbers: [...TX, ...stornos.map((s) => s.txNumber)], backup: path.basename(file) },
      newValues: { reason: "Egasi buyrug'i: DDS'dan mutlaq o'chirish" },
    },
  });
  if (OPENING_CASH !== null && admin) {
    await saveCashOpening({ CASH: OPENING_CASH }, admin.id, "Egasi (15.12.2026): dekabr boshidagi depozit puli");
  }
  console.log("O'chirildi. Yangi qoldiqlar:", await getAccountBalances());
  console.log('Oy boshidagi qoldiq:', await getCashOpening());
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error('XATO:', e.message);
  await prisma.$disconnect();
  process.exit(1);
});
