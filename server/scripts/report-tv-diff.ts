/** TV reytingi farqini tekshirish (faqat o'qiydi): joriy oy bo'yicha operator kesimida TV hisobi, tasdiqlangan va biriktirilmagan cheklar */
import { prisma } from '../src/lib/prisma';
import { tvAgentOf, tvPeriods } from '../src/services/tv.service';
import { dealDisplayDate } from '../src/routes/deals.routes';
import { personNameKey } from '../src/services/calculation.service';

(async () => {
  const p = tvPeriods(new Date());
  const from = new Date(p.months[4]);
  const rows = await prisma.deal.findMany({
    where: { date: { gte: new Date(from.getTime() - 86_400_000) } },
    orderBy: { dealNumber: 'asc' },
    select: {
      id: true, dealNumber: true, date: true, createdAt: true, approvalStatus: true, withdrawnLimit: true, sellerName: true, agentId: true,
      agency: { select: { name: true } }, provider: { select: { name: true } },
      agent: { select: { id: true, name: true, agency: { select: { name: true } } } },
      createdBy: { select: { id: true, fullName: true, username: true, role: true, agency: { select: { name: true } }, agentRecord: { select: { id: true, name: true, agency: { select: { name: true } } } } } },
    } as any,
  }) as any[];
  const ref = (a: any, fb = '') => (a ? { id: a.id, name: a.name, agency: a.agency?.name || fb } : null);
  const known = (await prisma.agent.findMany({ select: { id: true, name: true, agency: { select: { name: true } } } })).map((a) => ref(a)!);
  const n = (v: any) => Number(v) || 0;
  const f = (v: number) => Math.round(v).toLocaleString('ru-RU').replace(/\s/g, ' ');
  type S = { tv: number; appr: number; pend: number; rej: number; cnt: number; viaCreator: number };
  const m = new Map<string, S>();
  const none: any[] = [], mism: any[] = [], edge: any[] = [];
  for (const d of rows) {
    const at = dealDisplayDate(d);
    if (at < from) { continue; }
    if (at.getTime() >= p.day + 86_400_000) edge.push(d);
    const a = tvAgentOf(ref(d.agent, d.agency?.name), d.createdBy && { ...d.createdBy, agency: d.createdBy.agency?.name || '', agent: ref(d.createdBy.agentRecord) }, known);
    const key = a ? `${a.agency} / ${a.name}` : '— operatorsiz';
    const s = m.get(key) || { tv: 0, appr: 0, pend: 0, rej: 0, cnt: 0, viaCreator: 0 };
    const w = n(d.withdrawnLimit);
    if (d.approvalStatus === 'REJECTED') s.rej += w;
    else { s.tv += w; s.cnt++; if (d.approvalStatus === 'APPROVED') s.appr += w; else s.pend += w; if (!d.agent) s.viaCreator += w; }
    m.set(key, s);
    if (d.approvalStatus !== 'REJECTED') {
      if (!a) none.push(d);
      const c = d.createdBy;
      if (d.agent && c && c.role === 'OPERATOR' && c.agentRecord && c.agentRecord.id !== d.agent.id) mism.push(d);
      else if (d.agent && c && c.role === 'OPERATOR' && !c.agentRecord && personNameKey(c.fullName) !== personNameKey(d.agent.name)) mism.push(d);
    }
  }
  console.log('oy', p.ym, 'hozir', new Date().toISOString());
  console.log('AGENTLIK / OPERATOR | soni | TV | tasdiqlangan | kutayotgan | rad | kiritgan orqali');
  for (const [k, s] of [...m].sort((a, b) => b[1].tv - a[1].tv)) console.log([k, s.cnt, f(s.tv), f(s.appr), f(s.pend), f(s.rej), f(s.viaCreator)].join(' | '));
  const line = (d: any) => `#${d.dealNumber} ${new Date(d.date).toISOString().slice(0, 16)} ${d.approvalStatus} ${f(n(d.withdrawnLimit))} ${d.provider?.name} | agentlik ${d.agency?.name || '-'} | operator ${d.agent?.agency?.name || ''}/${d.agent?.name || '-'} | kiritgan ${d.createdBy?.username || '-'} (${d.createdBy?.role || ''}) | sotuvchi ${d.sellerName || '-'}`;
  console.log('\nOPERATORSIZ:'); none.forEach((d) => console.log(line(d)));
  console.log('\nKIRITGAN OPERATOR ≠ YOZILGAN OPERATOR:'); mism.forEach((d) => console.log(line(d)));
  console.log('\nKELAJAK SANA:'); edge.forEach((d) => console.log(line(d)));
  console.log('\nAGENTLIK MOS EMAS (chek agentligi ≠ operator agentligi):');
  rows.filter((d) => d.agent && d.agency && d.agent.agency?.name !== d.agency.name && d.approvalStatus !== 'REJECTED' && dealDisplayDate(d) >= from).forEach((d) => console.log(line(d)));
  // Bir nechta yozuv — bir agentlik, bir ism
  const g = new Map<string, string[]>();
  known.forEach((a) => { const k = `${a.agency}|${personNameKey(a.name)}`; g.set(k, [...(g.get(k) || []), a.name]); });
  console.log('\nTAKROR YOZUVLAR:', [...g].filter(([, v]) => v.length > 1));
  await prisma.$disconnect();
  process.exit(0);
})().catch((e) => { console.error(String(e).slice(0, 1500)); process.exit(1); });
