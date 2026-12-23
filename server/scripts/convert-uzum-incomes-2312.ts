/**
 * BIR MARTALIK (23.12.2026, egasi: "ha, shu summalar bo'yicha to'g'ri kirim qil"):
 * 13 ta Uzum kirimi "Boshqa kirim" (OTHER) turida kiritilgan → "Provayder qaytargan pul: Uzum" va Uzum qarzidan ayriladi
 * (umumiy summa qoidasi, eng eski chekdan). Sana, summa, hisob, asos fayllari o'zgarmaydi.
 *   DRY-RUN: ... scripts/convert-uzum-incomes-2312.ts      YOZISH: ... --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { allocateLump, incomeCategoryFor, incomeTypeOf } from '../src/services/calculation.service';
import { counterpartyAdvances, INCOME_LINK_START_YMD, providerDeals } from '../src/services/incomeLink.service';
import { getAccountBalances } from '../src/services/ledger.service';

const APPLY = process.argv.includes('--apply');
const TX = [2663, 2665, 2666, 2667, 2669, 2670, 2671, 2672, 2673, 2674, 2675, 2676, 2677].map((n) => `TX-${n}`);
const TOTAL = 327_100_000;
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

(async () => {
  const cp = await prisma.counterparty.findFirstOrThrow({ where: { name: 'Uzum' } });
  const rows = await prisma.ddsTransaction.findMany({ where: { txNumber: { in: TX } }, include: { links: true }, orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }] });
  const deals = (await providerDeals(cp, { onlyUnpaid: true, from: new Date(`${INCOME_LINK_START_YMD}T00:00:00+05:00`) })).filter((d) => !d.sold);
  const adv = await counterpartyAdvances(cp.id);
  const debt = deals.reduce((s, d) => s + d.left, 0) - adv.total;
  const done = rows.filter((r) => r.incomeType === 'PROVIDER_RETURN');
  console.log(`Uzum qarzi: ${fmt(debt)} (${deals.length} chek, avans ${fmt(adv.total)}); o'tkazilgan: ${done.length}/${rows.length}`);
  console.log('Qoldiq:', JSON.stringify(await getAccountBalances()));
  const others = await prisma.ddsTransaction.findMany({ where: { counterpartyId: cp.id, txNumber: { notIn: TX } }, select: { txNumber: true, amount: true, incomeType: true } });
  if (others.length) console.log('Boshqa Uzum yozuvlari:', others.map((o) => `${o.txNumber} ${o.incomeType} ${fmt(Number(o.amount))}`).join('; '));
  if (done.length === TX.length) return console.log('Hammasi allaqachon o\'tkazilgan');
  const sum = rows.reduce((s, r) => s + Number(r.amount), 0);
  const bad = rows.filter((r) => r.incomeType !== 'OTHER' || r.type !== 'INCOME' || r.counterpartyId !== cp.id || r.stornedAt || r.stornoOfId || r.links.length || r.source !== 'MANUAL');
  if (rows.length !== TX.length || sum !== TOTAL || bad.length) throw new Error(`Kutilganidan boshqa holat: ${rows.length} ta, ${fmt(sum)}, mos emas: ${bad.map((b) => b.txNumber)}`);

  const category = incomeCategoryFor(incomeTypeOf('PROVIDER_RETURN')!, 'Uzum', false);
  const plan = allocateLump(0, [...adv.rows, ...rows.map((r) => ({ id: r.id, free: Number(r.amount) }))], deals.map((d) => ({ id: d.dealId, left: d.left, date: d.date })));
  console.log(`Kategoriya: "${category}"; ${plan.advanceLinks.length} bog'lanish, ${fmt(plan.advanceLinks.reduce((s, l) => s + l.amount, 0))}; keyin qarz ${fmt(plan.debtLeft)}, oldindan to'lov ${fmt(plan.prepaid)}`);
  if (!APPLY) return console.log('DRY-RUN — yozilmadi');

  const file = path.join(__dirname, '..', '..', 'backups', `uzum-incomes-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(rows, null, 2));
  console.log('Nusxa:', path.basename(file));
  await prisma.$transaction(
    async (tx) => {
      const u = await tx.ddsTransaction.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, incomeType: 'OTHER', stornedAt: null },
        data: { incomeType: 'PROVIDER_RETURN', incomeSubtype: 'Uzum', categoryName: category, needsReview: false, reviewReason: null },
      });
      if (u.count !== TX.length) throw new Error(`Yangilandi ${u.count}/${TX.length} — bekor`);
      await tx.ddsLink.createMany({ data: plan.advanceLinks.map((l) => ({ ...l, kind: 'DEAL' })) });
      await tx.auditLog.create({
        data: {
          entity: 'DdsTransaction', entityId: TX.join(','), action: 'UPDATE',
          oldValues: { incomeType: 'OTHER', categories: rows.map((r) => r.categoryName), backup: path.basename(file) } as any,
          newValues: { incomeType: 'PROVIDER_RETURN', incomeSubtype: 'Uzum', categoryName: category, _reason: "Egasi 23.12: Uzum kirimlari qarzdan ayrilsin" } as any,
        },
      });
    },
    { timeout: 60_000, maxWait: 20_000 }
  );
  console.log('YOZILDI');
})()
  .catch((e) => { console.log('XATO:', String(e?.message || e).split('\n').filter(Boolean).slice(-2).join(' | ').slice(0, 300)); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
