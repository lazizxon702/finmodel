/**
 * Provayderning bitta davrdagi "umumiy summa" to'lovlarini qayta taqsimlaydi (TZ 24.12.2026, 6-bo'lim): pul faqat to'lovda
 * belgilangan kichik turlar cheklariga yoziladi. To'lov summalari, sanalari va kassa o'zgarmaydi — faqat DdsLink.
 *   ts-node --transpile-only scripts/redistribute-provider-period.ts --cp=Rebus --period=2026-12 [--apply]
 */
import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { inPayPeriod, normalizePayPeriod } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';
import { redistributeLumpMonth } from '../src/services/providerMonths.service';

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1];
const money = (n: number) => Math.round(n).toLocaleString('ru-RU');

(async () => {
  for (let i = 0; i < 6; i++) {
    try {
      await prisma.$queryRaw`select 1`;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const period = normalizePayPeriod(arg('period'));
  const cp = await prisma.counterparty.findUnique({ where: { name: arg('cp') || '' } });
  if (!cp || !period) throw new Error('--cp=<provayder> --period=2026-12 kerak');
  const plan = await redistributeLumpMonth(prisma, cp, period, { write: false });
  const deals = (await providerDebt(cp)).deals.filter((d) => inPayPeriod(d.date, period));
  const next = new Map<string, number>();
  for (const l of plan.links) next.set(l.dealId, (next.get(l.dealId) || 0) + l.amount);
  const by = new Map<string, { count: number; expected: number; before: number; after: number }>();
  for (const d of deals) {
    const g = by.get(d.storeName) || { count: 0, expected: 0, before: 0, after: 0 };
    g.count++;
    g.expected += d.expected;
    g.before += d.left;
    g.after += d.left + (plan.released.get(d.id) || 0) - (next.get(d.id) || 0);
    by.set(d.storeName, g);
  }
  console.log(`${cp.name}, ${period}: to'lov ${plan.payments} ta, ${money(plan.amount)}; bog'lanish ${plan.oldLinks} -> ${plan.links.length}; avans ${money(plan.advance)}`);
  for (const [name, g] of by) console.log(`  ${name}: ${g.count} chek, berishi kerak ${money(g.expected)}, qarz ${money(g.before)} -> ${money(g.after)}`);
  const sum = (k: 'before' | 'after') => [...by.values()].reduce((s, g) => s + g[k], 0);
  console.log(`  JAMI qarz: ${money(sum('before'))} -> ${money(sum('after'))}`);
  if (!process.argv.includes('--apply')) return console.log('DRY-RUN — bazaga yozilmadi');

  const old = await prisma.ddsLink.findMany({ where: { kind: 'DEAL', ddsTransaction: { counterpartyId: cp.id, lump: true } } });
  const dir = path.join(__dirname, '../../backups');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `provider-links-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(old));
  await prisma.$transaction((tx) => redistributeLumpMonth(tx, cp, period, { write: true }), { timeout: 60_000 });
  console.log(`YOZILDI. Nusxa: ${file}`);
})()
  .catch((e) => {
    console.error('XATO', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
