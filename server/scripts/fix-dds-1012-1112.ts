/**
 * BIR MARTALIK (egasi ko'rsatmasi, 12.12.2026): 10–11.12 dagi savdo ↔ moliya farqlarini tuzatish.
 *   tsrun scripts/fix-dds-1012-1112.ts [--apply] [--account8549=CASH|BANK_CARD|SETTLEMENT_ACCOUNT]
 *   1) #8549 — mijozga 8 250 000 berilgan: chek chiqimi chek sanasi bilan yoziladi
 *   2) TX-1754 (#8550 o'chirilgan) va TX-1825 (#8602 o'chirilgan) chiqimlari o'chiriladi
 *   3) TX-1784 (storno qilingan "uzum" kirimi) va uning storno yozuvi TX-1849 o'chiriladi (juft — kassaga ta'siri 0)
 *   4) #8617 — chek 1 327 950 → 1 368 810: farq 40 860 "Yaxlitlash farqi" chiqimi bo'lib yoziladi
 *   5) TX-1771, TX-1787 → "Tushum" (kirim); TX-1775 → "Xasan" (OPEX chiqim) — faqat modda
 * Standart — dry-run (tranzaksiya oxirida bekor qilinadi). Har yozuv ledger orqali — hisob qoldiqlari ham to'g'rilanadi.
 */
import { prisma } from '../src/lib/prisma';
import { adjustCheckExpenseInTx, createCheckExpenseInTx, deleteDdsInTx } from '../src/services/ledger.service';

const APPLY = process.argv.includes('--apply');
const acc8549 = (process.argv.find((a) => a.startsWith('--account8549=')) || '--account8549=CASH').split('=')[1];
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU').replace(/\s/g, ' ');
class DryRun extends Error {}

(async () => {
  const admin = await prisma.user.findFirst({ where: { username: 'admin', role: 'ADMIN' } });
  if (!admin) throw new Error('admin topilmadi');
  const actor = { role: 'ADMIN', reason: "egasi ko'rsatmasi 12.12: savdo va moliya farqi tuzatildi" };
  const balBefore = await prisma.accountBalance.findMany();
  try {
    await prisma.$transaction(async (tx) => {
      const log: string[] = [];
      // 1) #8549
      const d8549 = await tx.deal.findFirst({ where: { dealNumber: 8549 } });
      if (!d8549 || d8549.approvalStatus !== 'APPROVED') throw new Error('#8549 tasdiqlangan holatda emas');
      const c = await createCheckExpenseInTx(tx, d8549.id, { account: acc8549, createdById: admin.id, sourcePerson: admin.fullName, dateTime: d8549.date });
      if (!c.created) throw new Error(`#8549: chiqim yozilmadi (${c.skippedReason || 'allaqachon bor'})`);
      log.push(`+ #8549 chek chiqimi ${c.transaction!.txNumber}: ${fmt(Number(c.transaction!.amount))} (${acc8549}), sana 10.12`);

      // 2–3) o'chiriladiganlar (storno avval — asl yozuvga bog'langan)
      const expect: Record<string, { type: string; amount: number; dealNull: boolean }> = {
        'TX-1754': { type: 'EXPENSE', amount: 1_400_000, dealNull: true },
        'TX-1825': { type: 'EXPENSE', amount: 1_327_950, dealNull: true },
        'TX-1849': { type: 'EXPENSE', amount: 2_820_000, dealNull: true },
        'TX-1784': { type: 'INCOME', amount: 2_820_000, dealNull: true },
      };
      for (const txNumber of ['TX-1754', 'TX-1825', 'TX-1849', 'TX-1784']) {
        const row = await tx.ddsTransaction.findFirst({ where: { txNumber } as any });
        const e = expect[txNumber];
        if (!row) throw new Error(`${txNumber} topilmadi`);
        if (row.type !== e.type || Number(row.amount) !== e.amount || (e.dealNull && row.dealId)) throw new Error(`${txNumber} kutilganidek emas — to'xtatildi`);
        await deleteDdsInTx(tx, row.id, actor as any);
        log.push(`- ${txNumber} o'chirildi: ${row.type} ${fmt(Number(row.amount))} ${row.account} — ${row.description}`);
      }

      // 4) #8617
      const d8617 = await tx.deal.findFirst({ where: { dealNumber: 8617 } });
      const chk = d8617 && (await tx.ddsTransaction.findFirst({ where: { dealId: d8617.id, source: 'DEAL_CHECK' } }));
      if (!d8617 || !chk) throw new Error('#8617 yoki uning chek chiqimi topilmadi');
      const paidNow = (await tx.ddsTransaction.findMany({ where: { dealId: d8617.id } })).reduce((s, x) => s + (x.type === 'EXPENSE' ? 1 : -1) * Number(x.amount), 0);
      const delta = Number(d8617.calculatedAmount) - paidNow;
      const adj = await adjustCheckExpenseInTx(tx, d8617.id, delta, { createdById: admin.id, sourcePerson: admin.fullName, actor: actor as any, note: `${fmt(paidNow)} → ${fmt(Number(d8617.calculatedAmount))}, foiz 35% → 33%` });
      log.push(`+ #8617 farq ${adj?.transaction?.txNumber}: ${fmt(delta)} (${chk.account}), sana 11.12`);

      // 5) Moddalar (egasi 12.12): TX-1771, TX-1787 — kirim ("Tushum"); TX-1775 — Xasanga chiqim ("Xasan", OPEX). Summa/hisob o'zgarmaydi.
      const recat: [string, string, string, string][] = [
        ['TX-1771', 'INCOME', 'Tushum', 'INCOME_TRANSFER'],
        ['TX-1787', 'INCOME', 'Tushum', 'INCOME_TRANSFER'],
        ['TX-1775', 'EXPENSE', 'Xasan', 'OPEX'],
      ];
      for (const [txNumber, type, cat, et] of recat) {
        const row = await tx.ddsTransaction.findFirst({ where: { txNumber } as any });
        if (!row || row.type !== type) throw new Error(`${txNumber} kutilganidek emas — to'xtatildi`);
        await tx.ddsTransaction.update({ where: { id: row.id }, data: { categoryName: cat, expenseType: et as any } });
        log.push(`~ ${txNumber} moddasi: "${row.categoryName}" (${row.expenseType}) → "${cat}" (${et}), ${fmt(Number(row.amount))}`);
      }

      console.log((APPLY ? 'YOZILDI' : 'DRY-RUN (hech narsa yozilmadi)') + ':\n' + log.join('\n'));
      const after = await tx.accountBalance.findMany();
      for (const b of after) {
        const was = Number(balBefore.find((x) => x.account === b.account)?.balance || 0);
        console.log(`  hisob ${b.account}: ${fmt(was)} → ${fmt(Number(b.balance))} (${Number(b.balance) - was >= 0 ? '+' : ''}${fmt(Number(b.balance) - was)})`);
      }
      const day = async (a: string, b: string) => {
        const r = await tx.ddsTransaction.groupBy({ by: ['type'], _sum: { amount: true }, where: { dateTime: { gte: new Date(a), lt: new Date(b) } } });
        return r.map((x) => `${x.type} ${fmt(Number(x._sum.amount))}`).join(', ');
      };
      console.log('  10.12 jami:', await day('2026-12-09T19:00:00Z', '2026-12-10T19:00:00Z'));
      console.log('  11.12 jami:', await day('2026-12-10T19:00:00Z', '2026-12-11T19:00:00Z'));
      console.log('  12.12 jami:', await day('2026-12-11T19:00:00Z', '2026-12-12T19:00:00Z'));
      if (!APPLY) throw new DryRun();
    }, { timeout: 120_000, maxWait: 30_000 });
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  }
  await prisma.$disconnect();
})().catch((e) => { console.error('XATO:', e?.message || e); process.exit(1); });
