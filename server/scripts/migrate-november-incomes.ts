/**
 * Kirim TZ, "Перенос ноябрьских данных": eski kirimlarga yangi TUR / KICHIK TUR / KONTRAGENT beradi.
 * Hech narsa o'chirilmaydi, summa/sana/hisob o'zgarmaydi — faqat incomeType, incomeSubtype, counterpartyId
 * (aniq bo'lmagani — needsReview + sababi bilan, moliyachi qo'lda hal qiladi).
 *
 *   tsrun scripts/migrate-november-incomes.ts [--month=2026-11]            # dry-run (standart)
 *   tsrun scripts/migrate-november-incomes.ts --month=2026-11 --apply      # yozadi (zaxira + egasining "ha"sidan keyin)
 *
 * Qoidalar TZ dagi "Автоматическое сопоставление старых категорий" ro'yxatidan; ro'yxatda yo'q kategoriya — "qaror kerak".
 */
import { prisma } from '../src/lib/prisma';
import { COUNTERPARTY_SEED } from '../src/services/calculation.service';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const APPLY = process.argv.includes('--apply');
const MONTH = arg('month') || '2026-11';

const low = (s: unknown) => String(s || '').toLowerCase();
/** Kirill/lotin ism variantlari → spravochnikdagi kontragent nomi */
const PERSON: [RegExp, string][] = [
  [/um[iua]rzo[qk]|умирзо[кқ]|умурзо[кқ]/i, 'Umirzoq'],
  [/izzat|иззат/i, 'Izzat'],
  [/omon|омон/i, 'Omon'],
  [/salo[xh]iddin|салохиддин/i, 'Saloxiddin'],
  [/kochadan|кочадан/i, 'Kochadan'],
  [/media ?park/i, 'Media park'],
  [/qodir|кодир/i, 'Qodir aka'],
];

interface Guess {
  type: string | null;
  subtype?: string | null;
  cp?: string | null;
  why?: string;
}

function guess(row: { categoryName: string | null; sourcePerson: string | null; description: string | null; source: string }): Guess {
  const cat = low(row.categoryName);
  const text = `${low(row.description)} ${low(row.sourcePerson)}`;
  const person = PERSON.find(([re]) => re.test(text) || re.test(cat))?.[1] || null;
  if (row.source === 'DEAL_ROUNDING') return { type: null, why: 'Yaxlitlash farqi — kirim turi kerak emas' };
  if (/ichki o'tkazma/.test(cat) || /^trf-/.test(text)) return { type: 'TRANSFER' };
  if (/trust 1 daromadi/.test(cat)) return { type: 'PROVIDER_RETURN', subtype: 'Trust', cp: 'Trust' };
  if (/novza|rebus|ребус/.test(cat)) return { type: 'PROVIDER_RETURN', subtype: 'Rebus', cp: 'Rebus' };
  if (/qodir aka to'lovi/.test(cat)) return { type: 'PROVIDER_RETURN', subtype: 'Qodir aka', cp: 'Qodir aka' };
  if (/инвестиция хасан/.test(cat)) return { type: 'INVESTMENT', cp: 'Xasan' };
  if (/qarz olindi/.test(cat)) return { type: 'LOAN', cp: person, why: person ? undefined : 'Kimdan qarz olingani aniq emas' };
  if (/дафтар|daftar/.test(cat) || /денов|жиззах|denov|jizzax/.test(text)) return { type: 'DAFTAR', cp: null, why: 'Daftar kontragenti (Denov / Jizzax) qo\'lda tanlanadi' };
  if (/qarzdorlik qaytarilishi|sotuv tushumi/.test(cat)) {
    return { type: 'SALE', subtype: 'Telefonlar', cp: person, why: person ? undefined : 'Xaridor spravochnikda topilmadi' };
  }
  return { type: null, why: `Kategoriya "${row.categoryName}" uchun TZ da qoida yo'q — tur va kontragent qo'lda` };
}

(async () => {
  const [y, m] = MONTH.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1) - 5 * 3600 * 1000);
  const to = new Date(Date.UTC(y, m, 1) - 5 * 3600 * 1000);
  let rows: any[] = [];
  for (let i = 0; i < 6; i++) {
    try {
      rows = await prisma.ddsTransaction.findMany({
        where: { type: 'INCOME', amount: { gt: 0 }, dateTime: { gte: from, lt: to } },
        orderBy: { dateTime: 'asc' },
        select: { id: true, txNumber: true, dateTime: true, amount: true, categoryName: true, sourcePerson: true, description: true, source: true },
      });
      break;
    } catch (e) {
      if (i === 5) throw e;
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
  const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');
  const auto: { row: any; g: Guess }[] = [];
  const manual: { row: any; g: Guess }[] = [];
  for (const row of rows) {
    const g = guess(row);
    (g.type && !g.why ? auto : manual).push({ row, g });
  }
  const line = ({ row, g }: { row: any; g: Guess }) =>
    `${row.txNumber} | ${row.dateTime.toISOString().slice(0, 10)} | ${fmt(Number(row.amount))} | ${row.categoryName} | ${row.sourcePerson || '-'} → ${g.type || '?'}${g.subtype ? '/' + g.subtype : ''} | ${g.cp || '?'}${g.why ? ' | ' + g.why : ''}`;
  console.log(`\n${MONTH}: ${rows.length} ta kirim, jami ${fmt(rows.reduce((s, r) => s + Number(r.amount), 0))}`);
  console.log(`\n— AVTOMATIK (${auto.length} ta, ${fmt(auto.reduce((s, x) => s + Number(x.row.amount), 0))}):`);
  auto.forEach((x) => console.log(line(x)));
  console.log(`\n— QO'LDA QAROR KERAK (${manual.length} ta, ${fmt(manual.reduce((s, x) => s + Number(x.row.amount), 0))}):`);
  manual.forEach((x) => console.log(line(x)));
  const byCp = new Map<string, number>();
  for (const { row, g } of auto) if (g.cp) byCp.set(g.cp, (byCp.get(g.cp) || 0) + Number(row.amount));
  console.log('\n— Kontragent bo\'yicha (avtomatik qism):');
  [...byCp].sort((a, b) => b[1] - a[1]).forEach(([n, s]) => console.log(`${n}: ${fmt(s)}`));

  if (!APPLY) {
    console.log('\nDRY-RUN: hech narsa yozilmadi. Yozish uchun --apply (avval zaxira va egasining tasdig\'i).');
    return;
  }
  if ((await prisma.counterparty.count()) === 0) await prisma.counterparty.createMany({ data: COUNTERPARTY_SEED, skipDuplicates: true });
  const cps = new Map((await prisma.counterparty.findMany()).map((c) => [c.name, c.id]));
  let written = 0;
  for (const { row, g } of [...auto, ...manual]) {
    if (row.source === 'DEAL_ROUNDING') continue;
    await prisma.ddsTransaction.update({
      where: { id: row.id },
      data: {
        incomeType: g.type,
        incomeSubtype: g.subtype || null,
        counterpartyId: g.cp ? cps.get(g.cp) || null : null,
        needsReview: !!g.why || (!!g.cp && !cps.get(g.cp)),
        reviewReason: g.why || (g.cp && !cps.get(g.cp) ? `Kontragent "${g.cp}" spravochnikda yo'q` : null),
      },
    });
    written++;
  }
  console.log(`\nYOZILDI: ${written} ta yozuv (summa, sana va kassa qoldig'i o'zgarmadi).`);
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
