/**
 * Provayder qarzi oyma-oy (TZ 24.12.2026, 6-band): eski to'lovlarga oy qo'yiladi va "umumiy summa" to'lovlari faqat o'z oyi
 * cheklariga qayta taqsimlanadi. "Cheklar bo'yicha" to'lovlar taqsimoti o'zgarmaydi (TX-2022 noyabr cheklariga tanlangan — noyabr).
 * Pul harakati, kassa, sana va summalar o'zgarmaydi. Qayta ishga tushirish xavfsiz (o'zgarish 0 chiqadi).
 *   DRY-RUN (baza sxemasi hali yangilanmagan bo'lsa ham ishlaydi): ... scripts/split-provider-debt-by-month.ts
 *   YOZISH (avval prisma db push): ... --apply
 *   --rebus85 : qo'shimcha "16.12 dan Rebus — 85%" qoidasi va shu davr cheklariga qo'llash (TZ 5-band)
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/lib/prisma';
import { monthRange, tashkentMonthKey } from '../src/services/calculation.service';
import { linkPoolFor, providerDeals } from '../src/services/incomeLink.service';
import { applyRateInTx, planRateApply, redistributeLumpMonth, type LumpTx } from '../src/services/providerMonths.service';

const APPLY = process.argv.includes('--apply');
const REBUS85 = process.argv.includes('--rebus85');
/** "Umumiy summa" bilan kiritilganlar: 23.12 da tuzatilgan 13 ta Uzum, 24.12 dagi 11 ta Rebus va 8 ta Uzum (eski versiyada kiritilgan) */
const LUMP = [2663, 2665, 2666, 2667, 2669, 2670, 2671, 2672, 2673, 2674, 2675, 2676, 2677, 2694, 2695, 2696, 2697, 2698, 2699, 2700, 2701, 2702, 2703, 2704, 2733, 2734, 2735, 2736, 2737, 2738, 2739, 2740].map((n) => `TX-${n}`);
const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');
const RATE = { pct: 0.85, validFrom: new Date('2026-12-16T00:00:00+05:00'), validTo: null };

(async () => {
  for (let i = 0; i < 6; i++) try { await prisma.$queryRaw`select 1`; break; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  const cols: any[] = await prisma.$queryRaw`select column_name from information_schema.columns where table_name = 'DdsTransaction' and column_name = 'payMonth'`;
  const migrated = cols.length > 0;
  if (APPLY && !migrated) throw new Error('Avval prisma db push');

  // Sxema yangilanmagan bazada: yangi jadval/ustunlarsiz o'qiydigan ko'rinish
  const newShare = new Map<string, number>();
  const patched = (model: any, over: any) => new Proxy(model, { get: (t, k) => over[k] ?? (typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  const dry: any = new Proxy(prisma as any, {
    get: (t, k) => {
      if (k === 'counterpartyRate' && !migrated) return { findMany: async () => [] };
      if (k === 'providerScheme' && !migrated) {
        return patched(t[k], { findMany: () => t[k].findMany({ where: { isActive: true }, select: { kind: true, value: true, counterparty: true, payDays: true, validFrom: true, isActive: true, store: true, provider: true } }) });
      }
      if (k === 'ddsLink') return patched(t[k], { findMany: (a: any) => { const { lump, ...rest } = a.where.ddsTransaction || {}; return t[k].findMany({ ...a, where: { ...a.where, ddsTransaction: { ...rest, ...(lump === false ? { txNumber: { notIn: LUMP } } : {}) } } }); } });
      if (k === 'deal' && newShare.size) return patched(t[k], { findMany: async (a: any) => (await t[k].findMany(a)).map((d: any) => (newShare.has(d.id) ? { ...d, shareAmount: newShare.get(d.id) } : d)) });
      return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
    },
  });

  const rows = await prisma.ddsTransaction.findMany({
    where: { type: 'INCOME', incomeType: { in: ['PROVIDER_RETURN', 'CASH_FOR_GOODS'] }, stornedAt: null, stornoOfId: null },
    orderBy: [{ dateTime: 'asc' }, { txNumber: 'asc' }],
    select: {
      id: true, txNumber: true, dateTime: true, amount: true, incomeSubtype: true, sourcePerson: true, counterpartyId: true,
      ...(migrated ? { payMonth: true, lump: true } : {}),
      links: { where: { kind: 'DEAL' }, select: { id: true, dealId: true, amount: true, createdAt: true } },
    },
  }) as any[];
  const missing = LUMP.filter((n) => !rows.some((r) => r.txNumber === n));
  if (missing.length) throw new Error(`Topilmadi: ${missing}`);
  const dealYm = new Map((await prisma.deal.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => r.links.map((l: any) => l.dealId)))] as string[] } }, select: { id: true, date: true } })).map((d) => [d.id, tashkentMonthKey(d.date)]));
  // Oy: umumiy summa — to'lov sanasining oyi; cheklar bo'yicha — tanlangan cheklar oyi (hammasi bitta oyniki bo'lsa)
  const meta = rows.map((r) => {
    const lump = r.lump || LUMP.includes(r.txNumber);
    const yms = [...new Set(r.links.map((l: any) => dealYm.get(l.dealId)))];
    return { r, lump, payMonth: (r.payMonth || (!lump && yms.length === 1 ? yms[0] : tashkentMonthKey(r.dateTime))) as string };
  });
  console.log("To'lovlar:", meta.map((m) => `${m.r.txNumber}→${m.payMonth}${m.lump ? '' : ' (cheklar)'}`).join(', '));
  const other = meta.filter((m) => m.lump && !LUMP.includes(m.r.txNumber));
  if (other.length) console.log('Yangi umumiy to\'lovlar:', other.map((m) => m.r.txNumber).join(', '));
  // Ro'yxatda yo'q, lekin umumiy usulda kiritilgan bo'lishi mumkin (23.12 dan keyin) — qo'lda tekshirish uchun
  const suspicious = meta.filter((m) => !m.lump && m.r.links.some((l: any) => +l.createdAt > +new Date('2026-12-23T12:00:00Z')));
  if (suspicious.length) throw new Error(`Usuli noma'lum yangi to'lovlar: ${suspicious.map((m) => m.r.txNumber)} — ro'yxatga qo'shing`);

  const cps = await prisma.counterparty.findMany({ where: { id: { in: [...new Set(meta.filter((m) => m.lump).map((m) => m.r.counterpartyId))] as string[] } } });
  const txsOf = (cpId: string): LumpTx[] => meta.filter((m) => m.lump && m.r.counterpartyId === cpId).map((m) => ({ ...m.r, payMonth: m.payMonth, carries: [], links: m.r.links.map((l: any) => ({ ...l, fromYm: m.payMonth })) }));
  const rebus = await prisma.counterparty.findUniqueOrThrow({ where: { name: 'Rebus' } });

  const debts = async (title: string, db: any, after?: Map<string, number>) => {
    for (const cp of cps) {
      const subs = [...new Set(txsOf(cp.id).flatMap((t) => String(t.incomeSubtype || '').split(', ')))].join(', ');
      const pool = (await linkPoolFor(cp, { subtype: subs }, db)).cp;
      for (const ym of ['2026-11', '2026-12']) {
        const { start, end } = monthRange(ym);
        const ds = (await providerDeals(pool, { from: start, to: end }, db)).filter((d) => !d.sold);
        const exp = ds.reduce((s, d) => s + d.expected, 0);
        const left = ds.reduce((s, d) => s + Math.max(0, d.left - (after?.get(d.dealId) || 0)), 0);
        console.log(`  ${title} ${cp.name} ${ym}: ${ds.length} chek, berishi kerak ${fmt(exp)}, to'langan ${fmt(exp - left)}, qarz ${fmt(left)}`);
      }
    }
  };
  await debts('HOZIR ', dry);

  const plan = async (db: any) => {
    const delta = new Map<string, number>();
    const add = (id: string, v: number) => delta.set(id, (delta.get(id) || 0) + v);
    for (const cp of cps) {
      for (const ym of [...new Set(txsOf(cp.id).map((t) => t.payMonth!))]) {
        const r = await redistributeLumpMonth(db, cp, ym, { write: false, txs: txsOf(cp.id) });
        console.log(`  ${cp.name} ${ym}: ${r.payments} to'lov, ${fmt(r.amount)}; bog'lanish ${r.oldLinks} → ${r.links.length}; avans ${fmt(r.advance)}`);
        for (const [id, v] of r.released) add(id, -v);
        for (const l of r.links) add(l.dealId, l.amount);
      }
    }
    return delta;
  };
  const delta = await plan(dry);
  await debts('KEYIN ', dry, delta);
  if (REBUS85) {
    const p = await planRateApply(dry, { counterparty: rebus, ...RATE });
    console.log(`16.12 dan Rebus 85%: ${p.count} chek, ulush ${fmt(p.oldShare)} → ${fmt(p.newShare)}, kompaniya foydasi ${fmt(p.profitDelta)}; to'langani uchun tegilmaydi: ${p.skippedPaid}`);
    if (!APPLY) {
      for (const i of p.items) newShare.set(i.id, i.newShare);
      await debts('85% ', dry, await plan(dry));
    }
  }
  if (!APPLY) return console.log('DRY-RUN — yozilmadi');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(__dirname, '..', '..', 'backups', `provider-months-before-${stamp}.json`);
  const rateDeals = REBUS85 ? await prisma.deal.findMany({ where: { id: { in: (await planRateApply(dry, { counterparty: rebus, ...RATE })).items.map((i) => i.id) } } }) : [];
  const links = await prisma.ddsLink.findMany({ where: { ddsTransactionId: { in: rows.map((r) => r.id) } } });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ rows, links, rateDeals }, null, 1));
  console.log('Nusxa:', path.basename(file));
  await prisma.$transaction(
    async (tx) => {
      for (const m of meta) {
        await tx.ddsTransaction.update({ where: { id: m.r.id }, data: { payMonth: m.payMonth, lump: m.lump } });
      }
      for (const cp of cps) for (const ym of [...new Set(txsOf(cp.id).map((t) => t.payMonth!))]) await redistributeLumpMonth(tx, cp, ym, { write: true });
      if (REBUS85) {
        const has = await tx.counterpartyRate.findFirst({ where: { counterpartyId: rebus.id, isActive: true, validFrom: RATE.validFrom } });
        if (!has) await tx.counterpartyRate.create({ data: { counterpartyId: rebus.id, ...RATE, note: 'TZ 24.12.2026' } });
        const p = await applyRateInTx(tx, { counterparty: rebus, ...RATE });
        console.log(`85% qo'llandi: ${p.count} chek`);
      }
      await tx.auditLog.create({ data: { entity: 'DdsTransaction', entityId: 'provider-months', action: 'UPDATE', oldValues: { backup: path.basename(file) } as any, newValues: { payMonth: meta.map((m) => [m.r.txNumber, m.payMonth]), rebus85: REBUS85, _reason: 'TZ 24.12.2026: provayder qarzi oyma-oy' } as any } });
    },
    { timeout: 120_000, maxWait: 20_000 }
  );
  console.log('YOZILDI');
  await debts('BAZADA', prisma);
})()
  .catch((e) => { console.log('XATO:', String(e?.message || e).split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 500)); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
