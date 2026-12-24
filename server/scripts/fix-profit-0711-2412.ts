/**
 * BIR MARTALIK (24.12.2026, egasi "Да, пересчитай"): 07, 10, 11.12 dagi 22 Rebus chekida foyda to'liq limitdan hisoblangan edi —
 * endi foyda = Rebus ulushi (providerDebt expected) − mijozga − agent. Ulush, kassa va Rebus qarzi o'zgarmaydi.
 *   Standart — faqat o'qiydi. YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { inPayPeriod } from '../src/services/calculation.service';
import { providerDebt } from '../src/services/incomeLink.service';

const APPLY = process.argv.includes('--apply');
const COUNT = 22, EXPECTED = -30_940_000, STORES = ['Novza RB', 'Alif RB', 'Iman'], DAYS = ['2026-12-07', '2026-12-10', '2026-12-11'];
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');
const ymd = (d: Date) => new Date(+d + 5 * 3600_000).toISOString().slice(0, 10);

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cp = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });
  const v = (await providerDebt(cp, [], prisma)).deals.filter((d) => inPayPeriod(d.date, '2026-12') && STORES.includes(d.storeName));
  const deals = await prisma.deal.findMany({ where: { id: { in: v.map((d) => d.id) } }, orderBy: { dealNumber: 'asc' } });
  console.log(`Hammasi ${deals.length} chek, foyda ${fmt(deals.reduce((s, d) => s + Number(d.profit), 0))}, qarz ${fmt(v.reduce((s, d) => s + d.left, 0))}`);
  const rows = deals
    .map((d) => { const e = v.find((x) => x.id === d.id)!.expected; return { d, e, old: Number(d.profit), profit: Math.round((e - Number(d.calculatedAmount) - Number(d.agentAmount)) * 100) / 100 }; })
    .filter((r) => Math.abs(r.profit - r.old) > 1);
  const diff = rows.reduce((s, r) => s + r.profit - r.old, 0);
  for (const r of rows) console.log(`#${r.d.dealNumber} ${ymd(r.d.date)} ulush ${fmt(r.e)} − ${fmt(Number(r.d.calculatedAmount))} − ${fmt(Number(r.d.agentAmount))}: foyda ${fmt(r.old)} -> ${fmt(r.profit)}`);
  console.log(`Mos emas ${rows.length} chek, farq ${fmt(diff)}, zararga chiqadigan ${rows.filter((r) => r.profit < 0).length}`);
  if (!APPLY) return;
  if (rows.length !== COUNT || Math.abs(diff - EXPECTED) > 1 || rows.some((r) => r.d.saleId || !DAYS.includes(ymd(r.d.date)))) throw new Error('Kutilganidan boshqa holat — yozilmadi');
  const file = path.join(__dirname, '..', '..', 'backups', `profit-0711-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(rows.map((r) => r.d), null, 2));
  await prisma.$transaction([
    ...rows.map((r) => prisma.deal.update({ where: { id: r.d.id }, data: { profit: r.profit, marginPct: r.profit / Number(r.d.withdrawnLimit) } })),
    prisma.auditLog.createMany({ data: rows.map((r) => ({ entity: 'Deal', entityId: r.d.id, action: 'UPDATE', oldValues: { profit: r.old } as any, newValues: { profit: r.profit, backup: path.basename(file), _reason: "Egasi 24.12: foyda ulush bo'yicha qayta hisoblandi" } as any })) }),
  ]);
  console.log('YOZILDI. Nusxa:', path.basename(file));
})()
  .catch((e) => { console.log(String(e?.message || e).slice(-600)); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
