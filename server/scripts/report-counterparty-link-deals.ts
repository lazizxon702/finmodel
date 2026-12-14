// Faqat o'qiydi: kontragent (masalan Rebus) uchun kirim formasida qaysi cheklar chiqadi va qaysilari nega chiqmaydi.
// Ishlatish: tsrun scripts/report-counterparty-link-deals.ts "Rebus"
import { prisma } from '../src/lib/prisma';
import { linkOptions, providerDeals, INCOME_LINK_START_YMD } from '../src/services/incomeLink.service';

async function main() {
  const name = process.argv[2] || 'Rebus';
  const cp = await prisma.counterparty.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
  if (!cp) throw new Error(`Kontragent topilmadi: ${name}`);
  console.log('Kontragent:', cp.name, '| foiz:', cp.returnPct?.toString() ?? '-', '| mos nomlar:', cp.matchNames ?? '-');

  const shown = (await linkOptions(cp as any, 'PROVIDER_RETURN')).deals;
  const all = await providerDeals(cp as any, {});
  const from = new Date(`${INCOME_LINK_START_YMD}T00:00:00+05:00`);
  const shownIds = new Set(shown.map((d) => d.dealId));
  const why = new Map<string, number>();
  for (const d of all) {
    if (shownIds.has(d.dealId)) continue;
    const r = d.date < from ? `${INCOME_LINK_START_YMD} dan oldin` : d.sold ? 'sotilgan' : d.left <= 0.5 ? "to'liq to'langan" : 'boshqa';
    why.set(r, (why.get(r) || 0) + 1);
  }
  console.log('Formada chiqadi:', shown.length, '| tasdiqlangan mos cheklar jami:', all.length);
  console.log('Chiqmaganlari sababi:', Object.fromEntries(why));

  const byStore = new Map<string, number>();
  for (const d of shown) byStore.set(`${d.storeName} / ${d.providerName}`, (byStore.get(`${d.storeName} / ${d.providerName}`) || 0) + 1);
  console.log("Chiqadiganlar do'kon/provayder bo'yicha:", Object.fromEntries(byStore));

  // Tasdiqlanmagan (tasdiq kutayotgan) mos cheklar — formada umuman chiqmaydi
  const names = [cp.name, ...String(cp.matchNames || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)];
  const pending = await prisma.deal.count({
    where: {
      approvalStatus: { not: 'APPROVED' },
      date: { gte: from },
      OR: names.flatMap((n) => [
        { store: { name: { equals: n, mode: 'insensitive' as const } } },
        { provider: { name: { equals: n, mode: 'insensitive' as const } } },
        { shareCounterparty: { equals: n, mode: 'insensitive' as const } },
      ]),
    },
  });
  console.log('Tasdiqlanmagan (kutayotgan/rad) mos cheklar:', pending);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
