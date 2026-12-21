/**
 * DDS yozuvini MUTLAQ o'chirish (egasining aniq buyrug'i bilan; kirim saytda faqat storno qilinadi).
 *   tsrun scripts/delete-dds-tx.ts --tx=TX-1973            — dry-run (faqat ko'rsatadi)
 *   tsrun scripts/delete-dds-tx.ts --tx=TX-1973 --apply    — nusxa backups/ ga, keyin o'chiradi
 *
 * Birga o'chadi: storno yozuvi (bo'lsa), chek bog'lanishlari (DdsLink — qarz kartochkasi ta'siri orqaga qaytariladi),
 * do'kon/Trust daftaridagi to'lov yozuvi (cascade — do'kon qarzi qaytadi), asos fayllari.
 * To'xtaydi: sotuv to'lovi, chek chiqimi (dealId), ichki o'tkazma — ular o'z bo'limidan qaytariladi.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { deleteDdsInTx, getAccountBalances } from '../src/services/ledger.service';
import { revertLinksInTx } from '../src/services/incomeLink.service';

const APPLY = process.argv.includes('--apply');
const TX = (process.argv.find((a) => a.startsWith('--tx=')) || '').slice(5).split(',').map((s) => s.trim()).filter(Boolean);
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/[,\s]/g, ' ');

(async () => {
  if (!TX.length) throw new Error('--tx=TX-.... kerak');
  const rows = await prisma.ddsTransaction.findMany({
    where: { txNumber: { in: TX } },
    include: {
      links: true,
      attachments: { select: { id: true, fileName: true } },
      trustEntry: true,
      storeEntry: true,
      salePayment: { select: { id: true } },
    },
  });
  if (rows.length !== TX.length) throw new Error(`Topildi ${rows.length}/${TX.length}`);
  for (const r of rows) {
    if (r.salePayment) throw new Error(`${r.txNumber}: sotuv to'lovi — Sotuvlar bo'limidan qaytariladi`);
    if (r.dealId) throw new Error(`${r.txNumber}: chek yozuvi — o'chirilmaydi`);
    if (r.transferPairId) throw new Error(`${r.txNumber}: ichki o'tkazma`);
  }
  const stornos = await prisma.ddsTransaction.findMany({ where: { stornoOfId: { in: rows.map((r) => r.id) } } });
  const dealIds = [...new Set(rows.flatMap((r) => r.links.map((l: any) => l.dealId).filter(Boolean)))];
  const deals = dealIds.length ? await prisma.deal.findMany({ where: { id: { in: dealIds } }, select: { id: true, dealNumber: true } }) : [];
  const store = rows.find((r) => r.storeEntry)?.storeEntry as any;
  const storeName = store?.storeId ? (await prisma.store.findUnique({ where: { id: store.storeId }, select: { name: true } }))?.name : null;

  console.log(APPLY ? '=== YOZISH ===' : '=== DRY-RUN (hech narsa yozilmaydi) ===');
  for (const r of rows) {
    console.log(`${r.txNumber}  ${r.dateTime.toISOString().slice(0, 16)}  ${r.type}  ${r.account}  ${fmt(Number(r.amount))}  "${r.categoryName}"  ${r.sourcePerson || ''}  ${r.description || ''}`);
    console.log(`  cheklar: ${r.links.map((l: any) => (l.dealId ? `#${deals.find((d) => d.id === l.dealId)?.dealNumber ?? '?'}` : `${l.kind || 'link'}${l.debtCardId ? ' (qarz kartochkasi)' : ''}`) + ` ${fmt(Number(l.amount || 0))}`).join(', ') || "yo'q"}`);
    console.log(`  do'kon daftari: ${r.storeEntry ? `${storeName || '?'} ${(r.storeEntry as any).type} ${fmt(Number((r.storeEntry as any).amount))} — o'chadi (do'kon qarzi qaytadi)` : "yo'q"}`);
    console.log(`  Trust daftari: ${r.trustEntry ? "bor — o'chadi" : "yo'q"};  fayllar: ${r.attachments.map((a) => a.fileName).join(', ') || "yo'q"}`);
    const st = stornos.find((s) => s.stornoOfId === r.id);
    console.log(`  storno: ${st ? `${st.txNumber} ${st.type} ${fmt(Number(st.amount))} — birga o'chadi` : "yo'q"}`);
  }
  const before = await getAccountBalances();
  console.log('Hozirgi qoldiq:', Object.fromEntries(Object.entries(before).map(([k, v]) => [k, fmt(Number(v))])));
  const eff: Record<string, number> = {};
  for (const r of [...rows, ...stornos]) eff[r.account] = (eff[r.account] || 0) + (r.type === 'INCOME' ? -1 : 1) * Number(r.amount);
  console.log("O'chirilgach o'zgarish:", Object.fromEntries(Object.entries(eff).map(([k, v]) => [k, fmt(v)])));
  if (!APPLY) return;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(__dirname, '..', '..', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `dds-delete-${TX.join('_')}-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify({ rows, stornos, deals }, null, 2));
  console.log('Nusxa:', file);

  const reason = "Egasi buyrug'i: DDS'dan mutlaq o'chirish";
  await prisma.$transaction(
    async (tx) => {
      for (const s of stornos) await deleteDdsInTx(tx, s.id, { role: 'ADMIN', reason } as any);
      for (const r of rows) {
        if (!r.stornedAt) await revertLinksInTx(tx, { id: r.id, incomeType: r.incomeType });
        await deleteDdsInTx(tx, r.id, { role: 'ADMIN', reason } as any);
      }
    },
    { timeout: 120_000, maxWait: 30_000 }
  );
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  await prisma.auditLog.create({
    data: { userId: admin?.id || null, entity: 'DdsTransaction', entityId: TX.join(','), action: 'DELETE', oldValues: { txNumbers: [...TX, ...stornos.map((s) => s.txNumber)], backup: path.basename(file) } as any, newValues: { reason } as any },
  });
  const left = await prisma.ddsTransaction.count({ where: { txNumber: { in: TX } } });
  console.log(`O'chirildi (qolgani: ${left}). Yangi qoldiq:`, Object.fromEntries(Object.entries(await getAccountBalances()).map(([k, v]) => [k, fmt(Number(v))])));
})()
  .catch((e) => {
    console.error('XATO:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
