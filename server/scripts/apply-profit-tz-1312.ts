/**
 * TZ «прибыль по чекам» (13.12.2026) — BIR MARTALIK sozlash. Standart DRY-RUN, `--apply` bilan yozadi.
 *   1) Provayder sxemalari spravochnigi (ProviderScheme) — TZ jadvali bo'yicha, sanalari bilan (bo'sh bo'lsa).
 *   2) Kontragentlar: Hamroh, Birzum (yo'q bo'lsa).
 *   3) Agent foizi: Asadbek va Nazirbek dekabrdan — Trust 10%, Uzum 7%.
 *   4) Qodir aka, Green Bazar — nofaol (yangi chek yozilmaydi; eski cheklar joyida).
 *   5) Xaridorlar: umirzoq, Umarzoq, izzat → "Umirzoq" ga birlashtiriladi, nomi "Умирзок" bo'ladi.
 * Keyin: `recalc-deals.ts --from=2026-11-01 --rescheme` (dry-run → --apply --skip-store-ledger) — "было/стало".
 * Qo'lda qoladi: #8157, #8270 Saloxiddinga sotuv (3 500 000 / 7 000 000) — tovar omborga qabul qilingach Sotuvlar orqali;
 * Gorkiy texnikasi Omonga (narxi keyin); #8549 agent 0% — tekshirish.
 */
import 'dotenv/config';
import { prisma } from '../src/lib/prisma';

const APPLY = process.argv.includes('--apply');
const D = (ymd: string) => new Date(`${ymd}T00:00:00+05:00`);
const out = (s = '') => console.log(s);

type Seed = { store?: string; provider?: string; kind: 'PERCENT' | 'MINUS' | 'GOODS' | 'DAFTAR'; value?: number; cp?: string | null; from?: string; note: string };
const SEEDS: Seed[] = [
  // Rebus 87% (do'kon bo'yicha) — provayder qoidasidan ustun bo'lishi kerak bo'lgan juftliklar alohida
  { store: 'Variant RB', kind: 'PERCENT', value: 0.87, cp: 'Rebus', note: 'Rebus 87%' },
  { store: 'Alif RB', kind: 'PERCENT', value: 0.87, cp: 'Rebus', note: 'Rebus 87%' },
  { store: 'Alif RB', provider: 'Imanum', kind: 'PERCENT', value: 0.87, cp: 'Rebus', note: "Rebus 87% (Imanum emas — do'kon RB)" },
  { store: 'Split RB', kind: 'PERCENT', value: 0.87, cp: 'Rebus', note: 'Rebus 87%' },
  // Imanum: 16.11 gacha tovar, 16.11 dan Iman 85%
  { provider: 'Imanum', kind: 'GOODS', cp: null, note: 'Imanum — 16.11 gacha tovar sxemasi' },
  { provider: 'Imanum', kind: 'PERCENT', value: 0.85, cp: 'Iman', from: '2026-11-16', note: 'Iman 85%' },
  // limit − komissiya
  { provider: 'Trust 1', kind: 'MINUS', value: 0.015, cp: 'Trust', note: 'Trust: limit − 1.5%' },
  { store: 'Trust', kind: 'MINUS', value: 0.015, cp: 'Trust', note: 'Trust: limit − 1.5%' },
  { provider: 'Uzum Bank', kind: 'MINUS', value: 0.015, cp: 'Uzum', note: 'Uzum: limit − 1.5%' },
  { provider: 'Hamroh Nasiya', kind: 'MINUS', value: 0.015, cp: 'Hamroh', note: 'Hamroh: limit − 1.5%' },
  { provider: 'Birzum', kind: 'MINUS', value: 0.05, cp: 'Birzum', note: 'Birzum: limit − 5%' },
  { store: 'Planet Phone', kind: 'MINUS', value: 0.03, cp: 'Planet Phone', note: 'Planet Phone: limit − 3% (har qanday provayder)' },
  { store: 'Planet Phone', provider: 'Imanum', kind: 'MINUS', value: 0.03, cp: 'Planet Phone', note: 'Planet Phone: limit − 3%' },
  { store: 'Planet Phone', provider: 'Birzum', kind: 'MINUS', value: 0.03, cp: 'Planet Phone', note: 'Planet Phone: limit − 3%' },
  // Tovar: D = sotuv narxi (sotilguncha D = L, "baho")
  ...['Angren', 'Media park Angren', 'Media park Gorkiy', 'Media park Samarqand', 'Media park qoratosh', 'Media park Chilonzor', 'Chilonzor Media park', 'Маргилон Медиа парк'].map(
    (store): Seed => ({ store, kind: 'GOODS', cp: null, note: 'Tovar sxemasi' })
  ),
  // Daftar: ro'yxat summasi cheklarga L nisbatida
  { store: 'Denov', kind: 'DAFTAR', cp: 'Daftar Denov', note: 'Daftar' },
  { store: 'Denov', provider: 'Imanum', kind: 'DAFTAR', cp: 'Daftar Denov', note: 'Daftar' },
  { store: 'Jizzax', kind: 'DAFTAR', cp: 'Daftar Jizzax', note: 'Daftar' },
  { store: 'Jizzax', provider: 'Imanum', kind: 'DAFTAR', cp: 'Daftar Jizzax', note: 'Daftar' },
];

async function main() {
  out(`TZ «прибыль по чекам» sozlash — ${APPLY ? 'YOZISH (--apply)' : 'DRY-RUN'}`);
  const [stores, providers] = await Promise.all([prisma.store.findMany(), prisma.provider.findMany()]);
  const byName = <T extends { name: string }>(list: T[], n?: string) => (n ? list.find((x) => x.name.trim().toLowerCase() === n.trim().toLowerCase()) : undefined);

  // 1) Sxemalar
  out('\n── 1) Provayder sxemalari ──');
  const existing = await prisma.providerScheme.count();
  if (existing) out(`  Spravochnikda allaqachon ${existing} ta sxema bor — QO'SHILMAYDI (qo'lda tahrirlang).`);
  const toCreate: any[] = [];
  for (const s of SEEDS) {
    const st = byName(stores, s.store);
    const pr = byName(providers, s.provider);
    if ((s.store && !st) || (s.provider && !pr)) {
      out(`  ! topilmadi: ${s.store || '*'} / ${s.provider || '*'} — o'tkazib yuborildi`);
      continue;
    }
    toCreate.push({ storeId: st?.id || null, providerId: pr?.id || null, kind: s.kind, value: s.value || 0, counterparty: s.cp || null, validFrom: s.from ? D(s.from) : null, note: s.note });
    out(`  + ${(s.store || '*').padEnd(22)} / ${(s.provider || '*').padEnd(14)} ${s.kind.padEnd(7)} ${s.value !== undefined ? (s.value * 100).toFixed(1) + '%' : ''}  ${s.cp || '(xaridor)'}${s.from ? '  ' + s.from + ' dan' : ''}`);
  }
  if (APPLY && !existing) await prisma.providerScheme.createMany({ data: toCreate });

  // 2) Kontragentlar
  out('\n── 2) Kontragentlar ──');
  for (const name of ['Hamroh', 'Birzum', 'Rebus', 'Iman', 'Trust', 'Uzum', 'Planet Phone']) {
    const cp = await prisma.counterparty.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
    if (cp) continue;
    out(`  + ${name} (PROVIDER)`);
    if (APPLY) await prisma.counterparty.create({ data: { name, group: 'PROVIDER' } });
  }

  // 3) Agent foizlari
  out('\n── 3) Agent foizi (dekabrdan) ──');
  const rates: { agency: string; provider: string; pct: number }[] = [
    { agency: 'Asadbek', provider: 'Trust 1', pct: 0.1 },
    { agency: 'Asadbek', provider: 'Uzum Bank', pct: 0.07 },
    { agency: 'Nazirbek', provider: 'Trust 1', pct: 0.1 },
    { agency: 'Nazirbek', provider: 'Uzum Bank', pct: 0.07 },
  ];
  for (const r of rates) {
    const ag = await prisma.agency.findFirst({ where: { name: { equals: r.agency, mode: 'insensitive' } } });
    const pr = byName(providers, r.provider);
    if (!ag || !pr) {
      out(`  ! topilmadi: ${r.agency} / ${r.provider}`);
      continue;
    }
    const dup = await prisma.agentRate.findFirst({ where: { agencyId: ag.id, providerId: pr.id, storeId: null } });
    if (dup) {
      out(`  = ${r.agency} / ${r.provider} allaqachon bor (${Number(dup.pct) * 100}%)`);
      continue;
    }
    out(`  + ${r.agency} / ${r.provider}: ${r.pct * 100}% (01.12.2026 dan)`);
    if (APPLY) await prisma.agentRate.create({ data: { agencyId: ag.id, providerId: pr.id, pct: r.pct, validFrom: D('2026-12-01') } });
  }

  // 4) Nofaol hamkorlar
  out("\n── 4) Nofaol do'konlar ──");
  for (const n of ['Qodir aka', 'Green Bazar']) {
    const st = byName(stores, n);
    if (!st) out(`  ! ${n} topilmadi`);
    else if (!st.isActive) out(`  = ${n} allaqachon nofaol`);
    else {
      out(`  − ${n} → nofaol`);
      if (APPLY) await prisma.store.update({ where: { id: st.id }, data: { isActive: false } });
    }
  }

  // 5) Xaridorlar
  out('\n── 5) Xaridorlar birlashtirish ──');
  const buyers = await prisma.buyer.findMany();
  const main = buyers.find((b) => b.name === 'Umirzoq') || buyers.find((b) => b.name === 'Умирзок');
  if (!main) out('  ! "Umirzoq" topilmadi');
  else {
    for (const n of ['umirzoq', 'Umarzoq', 'izzat', 'Иззат', "A'zam"]) {
      const b = buyers.find((x) => x.name === n && x.id !== main.id);
      if (!b) {
        out(`  ? "${n}" — xaridorlar ro'yxatida yo'q`);
        continue;
      }
      const [s, d] = await Promise.all([prisma.sale.count({ where: { buyerId: b.id } }), prisma.deal.count({ where: { buyerId: b.id } })]);
      out(`  ← "${b.name}": ${s} sotuv, ${d} chek → "${main.name}"; "${b.name}" o'chiriladi`);
      if (APPLY)
        await prisma.$transaction(async (tx) => {
          await tx.sale.updateMany({ where: { buyerId: b.id }, data: { buyerId: main.id } });
          await tx.deal.updateMany({ where: { buyerId: b.id }, data: { buyerId: main.id } });
          await tx.counterparty.updateMany({ where: { buyerId: b.id }, data: { buyerId: main.id } });
          await tx.buyer.delete({ where: { id: b.id } });
        });
    }
    if (main.name !== 'Умирзок') {
      out(`  ✎ "${main.name}" → "Умирзок"`);
      if (APPLY) await prisma.buyer.update({ where: { id: main.id }, data: { name: 'Умирзок' } });
    }
  }

  out('\n── Qo\'lda qoladi ──');
  out('  #8157, #8270 → Saloxiddin 3 500 000 / 7 000 000 (omborga qabul → Sotuvlar); Gorkiy texnikasi → Omon (narx keyin); #8549 agent 0% — tekshirish.');
  out(APPLY ? '\nYOZILDI.' : '\nDRY-RUN — hech narsa yozilmadi. Yozish: --apply');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
