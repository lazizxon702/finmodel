/**
 * BIR MARTALIK (24.12.2026, egasi "Да, пересчитай"): 12–13.12 dagi 19 Rebus chekida foyda eski usulda yozilgan edi —
 * endi foyda = ulush − mijozga − agent. Boshqa maydonlar, kassa va Rebus qarzi o'zgarmaydi.
 *   Standart — faqat o'qiydi. YOZISH: --apply
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';

const APPLY = process.argv.includes('--apply');
const NOS = [8626, 8631, 8632, 8642, 8643, 8646, 8654, 8655, 8657, 8662, 8665, 8666, 8667, 8668, 8669, 8673, 8675, 8680, 8683];
const EXPECTED = -18_203_000;
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const deals = await prisma.deal.findMany({ where: { dealNumber: { in: NOS } }, orderBy: { dealNumber: 'asc' } });
  const rows = deals.map((d) => ({ d, old: Number(d.profit), profit: Math.round((Number(d.shareAmount) - Number(d.calculatedAmount) - Number(d.agentAmount)) * 100) / 100 }));
  const diff = rows.reduce((s, r) => s + r.profit - r.old, 0);
  for (const r of rows) console.log(`#${r.d.dealNumber} ulush ${fmt(Number(r.d.shareAmount))} − mijozga ${fmt(Number(r.d.calculatedAmount))} − agent ${fmt(Number(r.d.agentAmount))}: foyda ${fmt(r.old)} -> ${fmt(r.profit)}`);
  console.log(`${rows.length} chek, ${fmt(rows.reduce((s, r) => s + r.old, 0))} -> ${fmt(rows.reduce((s, r) => s + r.profit, 0))}, farq ${fmt(diff)}, zararga chiqadigan ${rows.filter((r) => r.profit < 0).length}`);
  if (!APPLY) return;
  if (rows.length !== NOS.length || Math.abs(diff - EXPECTED) > 1 || deals.some((d) => d.saleId)) throw new Error('Kutilganidan boshqa holat — yozilmadi');
  const file = path.join(__dirname, '..', '..', 'backups', `profit-1213-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(deals, null, 2));
  await prisma.$transaction([
    ...rows.map((r) => prisma.deal.update({ where: { id: r.d.id }, data: { profit: r.profit, marginPct: r.profit / Number(r.d.withdrawnLimit) } })),
    prisma.auditLog.createMany({ data: rows.map((r) => ({ entity: 'Deal', entityId: r.d.id, action: 'UPDATE', oldValues: { profit: r.old } as any, newValues: { profit: r.profit, backup: path.basename(file), _reason: "Egasi 24.12: foyda ulush bo'yicha qayta hisoblandi" } as any })) }),
  ]);
  console.log('YOZILDI. Nusxa:', path.basename(file));
})()
  .catch((e) => { console.log(String(e?.message || e).slice(-600)); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
