/**
 * Uzum Bank: kompaniya ulushi 10%, diskontning qolgani — agent foydasiga (egasi, 09.12.2026).
 * Spravochnikdagi "Uzum Bank" provayderi qoidalarining ratePercent'ini 0.10 qiladi (profitPercent bo'shatiladi = ulush).
 * Cheklarni qayta hisoblash ALOHIDA: shundan keyin `recalc-deals.ts` (dry-run → --apply).
 *   tsrun scripts/apply-uzum-bank-rate-0912.ts            (DRY-RUN: qoida va cheklar — hozir / 10% bilan)
 *   tsrun scripts/apply-uzum-bank-rate-0912.ts --apply    (faqat qoidani yozadi)
 */
import { prisma } from '../src/lib/prisma';
import { appProviderOf } from '../src/services/calculation.service';

const APPLY = process.argv.includes('--apply');
const RATE = 0.1;
const fmt = (n: number) => Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/ | /g, ' ');
const pct = (n: number) => `${Math.round((Number(n) || 0) * 1000) / 10}%`;
const day = (d: Date) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);

(async () => {
  const providers = (await prisma.provider.findMany({ select: { id: true, name: true } })).filter((p) => appProviderOf(p.name) === 'Uzum Bank');
  if (!providers.length) throw new Error('"Uzum Bank" provayderi topilmadi');
  const ids = providers.map((p) => p.id);
  console.log(`${APPLY ? 'APPLY' : 'DRY-RUN'} — provayder: ${providers.map((p) => p.name).join(', ')}`);

  const rules = await prisma.commissionRule.findMany({
    where: { providerId: { in: ids } },
    include: { store: { select: { name: true } }, agency: { select: { name: true } } },
  });
  console.log(`\nQoidalar: ${rules.length} ta`);
  for (const r of rules) {
    console.log(`  "${r.name}" do'kon=${r.store?.name || '—'} agentlik=${r.agency?.name || '—'} ulush ${pct(Number(r.ratePercent))}` +
      ` foyda ${r.profitPercent === null ? '(=ulush)' : pct(Number(r.profitPercent))} faol=${r.isActive} → ulush ${pct(RATE)}`);
  }

  const deals = await prisma.deal.findMany({
    where: { providerId: { in: ids } },
    orderBy: { dealNumber: 'asc' },
    select: {
      dealNumber: true, date: true, approvalStatus: true, withdrawnLimit: true, calculatedAmount: true, purchaseDiscountPct: true,
      agentAmount: true, profit: true, store: { select: { name: true } }, agency: { select: { name: true } },
    },
  });
  console.log(`\nCheklar: ${deals.length} ta`);
  console.log('  chek | sana | agentlik | limit | diskont | agent: hozir → yangi | foyda: hozir → yangi');
  let a0 = 0, a1 = 0, p0 = 0, p1 = 0;
  for (const d of deals) {
    const limit = Number(d.withdrawnLimit);
    const disc = limit > 0 ? 1 - Number(d.calculatedAmount) / limit : 0;
    const agentNew = Math.max(0, Math.round(limit * (disc - RATE) * 100) / 100);
    const profitNew = Math.round((limit - Number(d.calculatedAmount) - agentNew) * 100) / 100;
    a0 += Number(d.agentAmount); a1 += agentNew; p0 += Number(d.profit); p1 += profitNew;
    console.log(`  #${d.dealNumber} | ${day(d.date)} | ${d.agency?.name || '—'} | ${fmt(limit)} | ${pct(disc)} | ${fmt(Number(d.agentAmount))} → ${fmt(agentNew)} | ${fmt(Number(d.profit))} → ${fmt(profitNew)}${d.approvalStatus !== 'APPROVED' ? '  (' + d.approvalStatus + ')' : ''}`);
  }
  console.log(`  JAMI agent ${fmt(a0)} → ${fmt(a1)}; foyda ${fmt(p0)} → ${fmt(p1)}`);

  if (APPLY) {
    const todo = rules.filter((r) => Math.abs(Number(r.ratePercent) - RATE) > 1e-9 || r.profitPercent !== null);
    for (const r of todo) await prisma.commissionRule.update({ where: { id: r.id }, data: { ratePercent: RATE, profitPercent: null } });
    console.log(`\nyozildi: ${todo.length} ta qoida`);
  }
  await prisma.$disconnect();
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
