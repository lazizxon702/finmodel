/**
 * BIR MARTALIK (egasi ko'rsatmasi, 12.12.2026): 01–10.12 dagi HAMMA kirimlar o'chiriladi, faqat TX-1578 va TX-1624 qoladi.
 * Storno qilingan kirimning storno yozuvi (teskari chiqim) ham birga o'chiriladi — aks holda ortiqcha chiqim qoladi.
 *   tsrun scripts/delete-dec-incomes-0110.ts [--apply]
 * Himoya: kutilgan soni 40 va summasi 1 344 187 600; sotuv/chek/o'tkazma/bog'lanishli kirim bo'lsa to'xtaydi.
 */
import { prisma } from '../src/lib/prisma';
import { deleteDdsInTx } from '../src/services/ledger.service';

const APPLY = process.argv.includes('--apply');
const KEEP = ['TX-1578', 'TX-1624'];
const EXPECT_COUNT = 40;
const EXPECT_SUM = 1_344_187_600;
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/\s/g, ' ');
class DryRun extends Error {}

(async () => {
  const actor = { role: 'ADMIN', reason: "egasi ko'rsatmasi 12.12: 01–10.12 kirimlari o'chirildi" };
  const from = new Date('2026-12-01T00:00:00+05:00');
  const to = new Date('2026-12-11T00:00:00+05:00');
  const balBefore = await prisma.accountBalance.findMany();
  try {
    await prisma.$transaction(async (tx) => {
      const rows = await tx.ddsTransaction.findMany({
        where: { type: 'INCOME', dateTime: { gte: from, lt: to }, txNumber: { notIn: KEEP } } as any,
        include: { salePayment: { select: { id: true } }, links: { select: { id: true } } },
        orderBy: { dateTime: 'asc' },
      });
      const sum = rows.reduce((s, x) => s + Number(x.amount), 0);
      if (rows.length !== EXPECT_COUNT || Math.round(sum) !== EXPECT_SUM) throw new Error(`Kutilmagan: ${rows.length} ta, ${fmt(sum)} — to'xtatildi`);
      for (const r of rows) {
        if (r.salePayment || r.dealId || r.transferPairId || r.links.length || r.stornoOfId) throw new Error(`${r.txNumber} bog'langan yozuv — to'xtatildi`);
      }
      const stornos = await tx.ddsTransaction.findMany({ where: { stornoOfId: { in: rows.map((r) => r.id) } } });
      for (const s of stornos) {
        await deleteDdsInTx(tx, s.id, actor as any);
        console.log(`- storno yozuvi ${s.txNumber}: ${s.type} ${fmt(Number(s.amount))} ${s.account} — ${s.description}`);
      }
      for (const r of rows) await deleteDdsInTx(tx, r.id, actor as any);
      const byAcc: Record<string, number> = {};
      for (const r of rows) byAcc[r.account] = (byAcc[r.account] || 0) + Number(r.amount);
      console.log(`- kirimlar: ${rows.length} ta, ${fmt(sum)} (${Object.entries(byAcc).map(([a, s]) => `${a} ${fmt(s)}`).join(', ')})`);
      const kept = await tx.ddsTransaction.findMany({ where: { type: 'INCOME', dateTime: { gte: from, lt: to } } });
      console.log(`  01–10.12 da qolgan kirimlar: ${kept.map((k) => `${k.txNumber} ${fmt(Number(k.amount))}`).join(', ')}`);
      const balAfter = await tx.accountBalance.findMany();
      for (const b of balAfter) {
        const old = Number(balBefore.find((x) => x.account === b.account)?.balance || 0);
        console.log(`  hisob ${b.account}: ${fmt(old)} → ${fmt(Number(b.balance))} (${fmt(Number(b.balance) - old)})`);
      }
      if (!APPLY) throw new DryRun();
    }, { timeout: 120000 });
    console.log(APPLY ? 'YOZILDI' : '');
  } catch (e) {
    if (e instanceof DryRun) console.log('DRY-RUN — hech narsa yozilmadi');
    else { console.error('XATO:', (e as Error).message); process.exitCode = 1; }
  }
  await prisma.$disconnect();
})();
