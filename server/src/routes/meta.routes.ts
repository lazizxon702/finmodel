/**
 * TZ Meta Ads (15.12.2026): "Target" bo'limi.
 *   Ochiq (tokensiz):  GET/POST /api/meta/webhook (Meta leadgen; imzo META_APP_SECRET), GET /api/meta/cron (Bearer CRON_SECRET)
 *   Hisobotlar:        GET /summary | /agent/:agentId | /ads | /losses   (?from&to&mode=lead|deal&agentId&providerId&storeId&campaignId; ?format=xlsx)
 *   Lidlar:            GET /leads, GET /leads/:id, POST /leads, PUT /leads/:id/status, PUT /leads/:id/agent, GET /lead-options
 *   Sozlamalar (ADMIN): GET/PUT /settings, POST/PUT/DELETE /accounts, GET /bindings, PUT /ads/:adId/agent, PUT /campaigns/:id/split, POST /sync, GET/PUT /fx
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest, authenticateToken } from '../middleware/auth.middleware';
import { AD_LEAD_STATUSES, META_SPLIT_MODES, formatTashkentDateTime, normalizeLeadPhone, tashkentDayRange, tashkentYmd } from '../services/calculation.service';
import { buildWorkbook, SheetDef } from '../services/incomeReport.service';
import {
  MetaScope,
  bindAdsByName,
  changeLeadStatus,
  checkTokenExpiry,
  createManualLead,
  getMetaSettings,
  ingestLeadgenId,
  loadMetaAgents,
  maybeRunMetaSync,
  metaScopeFor,
  relinkRecent,
  runMetaSync,
  saveMetaSettings,
  sendDailyAlerts,
  setManualFxRate,
} from '../services/meta.service';
import { META_SECRET_KINDS, MetaApiError, MetaSecretKind, debugToken, loadMetaSecrets, maskedToken, metaSecret, metaSecretSource, metaToken, saveMetaSecret, verifyWebhookSignature } from '../services/metaApi';
import { AdReportFilters, buildAdReport, funnelSteps } from '../services/metaReport.service';

const router = Router();
const YMD = /^\d{4}-\d{2}-\d{2}$/;

// ─────────────────────────── Ochiq yo'llar (Meta va cron) ───────────────────────────
router.get('/webhook', async (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  await loadMetaSecrets();
  const expected = metaSecret('verify_token');
  if (mode === 'subscribe' && expected && token === expected) return res.status(200).send(String(challenge ?? ''));
  return res.sendStatus(403);
});

router.post('/webhook', async (req: Request, res: Response) => {
  await loadMetaSecrets();
  const ok = verifyWebhookSignature((req as any).rawBody, req.get('x-hub-signature-256') || undefined, metaSecret('app_secret') || undefined);
  if (!ok) return res.sendStatus(401);
  const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
  let created = 0;
  for (const e of entries) {
    for (const ch of Array.isArray(e?.changes) ? e.changes : []) {
      if (ch?.field !== 'leadgen' || !ch?.value?.leadgen_id) continue;
      try {
        if ((await ingestLeadgenId(String(ch.value.leadgen_id), ch.value.page_id ? String(ch.value.page_id) : e?.id ? String(e.id) : null)).created) created++;
      } catch (err: any) {
        // Lid yo'qolmaydi: kechki solishtiruv uni formadan baribir oladi
        console.warn('Meta webhook lid xatosi:', err?.message || err);
      }
    }
  }
  return res.json({ ok: true, created });
});

router.get('/cron', async (req: Request, res: Response) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get('authorization') !== `Bearer ${secret}`) return res.sendStatus(401);
  const result = await runMetaSync({ full: true });
  const alerts = await sendDailyAlerts().catch(() => ({ lines: 0 }));
  if (metaToken()) await checkTokenExpiry().catch(() => undefined);
  return res.json({ ...result, alerts });
});

// ─────────────────────────── Tokenli yo'llar ───────────────────────────
router.use(authenticateToken);

async function scopeOr403(req: AuthRequest, res: Response): Promise<MetaScope | null> {
  const scope = await metaScopeFor(req.user!);
  if (!scope) {
    res.status(403).json({ error: "Target bo'limi sizga ochilmagan" });
    return null;
  }
  return scope;
}
function adminOnly(req: AuthRequest, res: Response): boolean {
  if (req.user?.role !== 'ADMIN') {
    res.status(403).json({ error: 'Faqat admin' });
    return false;
  }
  return true;
}
function sendErr(res: Response, e: any, fallback: string) {
  if (e instanceof MetaApiError) return res.status(e.code === 'NOT_FOUND' ? 404 : 400).json({ error: e.message, code: e.code });
  console.error(fallback, e);
  return res.status(500).json({ error: fallback });
}

function currentMonth(): { from: string; to: string } {
  const today = tashkentYmd(new Date());
  return { from: `${today.slice(0, 8)}01`, to: today };
}
function readFilters(req: Request, res: Response): AdReportFilters | null {
  const q = req.query as Record<string, string | undefined>;
  const def = currentMonth();
  const from = q.from || q.startDate || def.from;
  const to = q.to || q.endDate || def.to;
  if (!YMD.test(from) || !YMD.test(to) || from > to) {
    res.status(400).json({ error: "Davr noto'g'ri (YYYY-MM-DD)" });
    return null;
  }
  return {
    from,
    to,
    mode: q.mode === 'deal' ? 'deal' : 'lead',
    agentId: q.agentId || undefined,
    providerId: q.providerId || undefined,
    storeId: q.storeId || undefined,
    campaignId: q.campaignId || undefined,
  };
}

const n = (v: number | null | undefined) => (v == null ? '—' : v);
async function sendXlsx(res: Response, name: string, sheets: SheetDef[]) {
  const wb = buildWorkbook(sheets);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

const SUMMARY_HEADERS = [
  'Agent', "Xarajat ($)", "Xarajat (so'm)", "Ko'rishlar", 'Bosishlar', 'CTR %', 'Lidlar', 'Lid narxi', 'Arizalar', 'Tasdiqlangan', 'Muvaffaqiyatli mijoz',
  'Lid → mijoz %', 'Tasdiqlangan ariza narxi', 'Mijoz narxi (CAC)', 'Bizning foyda', 'Agent ulushi', 'Reklamadan keyingi foyda', 'ROMI %', 'Javob tezligi (soat)',
];
function summaryRow(r: Awaited<ReturnType<typeof buildAdReport>>['total']) {
  const c = r.counts;
  return [
    r.agentName, r.spendCur.USD ?? 0, c.spend, c.impressions, c.clicks, n(r.metrics.ctr), c.leads, n(r.metrics.cpl), c.applications, c.approved, c.success,
    n(r.metrics.convLeadClient), n(r.metrics.costPerApproved), n(r.metrics.cac), c.profit, c.agentShare, r.metrics.profitAfterAds, n(r.metrics.romi), n(r.avgResponseHours),
  ];
}

// GET /summary — agentlar jadvali (TZ 1-ekran)
router.get('/summary', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    const f = readFilters(req, res);
    if (!f) return;
    const rep = await buildAdReport(f, scope);
    if (req.query.format === 'xlsx') {
      return sendXlsx(res, `target-agentlar-${f.from}_${f.to}`, [
        { name: 'Agentlar', headers: SUMMARY_HEADERS, rows: [...rep.rows, ...(rep.noAgent ? [rep.noAgent] : [])].map(summaryRow), total: summaryRow(rep.total) },
      ]);
    }
    return res.json({ filters: rep.filters, rows: rep.rows, noAgent: rep.noAgent, total: rep.total, daily: rep.daily(null), missingFx: rep.missingFx, accounts: rep.accounts, tokenConfigured: rep.tokenConfigured, scope: { all: scope.all, manage: scope.manage, pii: scope.pii } });
  } catch (e) {
    return sendErr(res, e, 'Target hisobotida xatolik');
  }
});

// GET /agent/:agentId — agent kartochkasi (TZ 2-ekran)
router.get('/agent/:agentId', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    const f = readFilters(req, res);
    if (!f) return;
    const agentId = req.params.agentId === 'none' ? '' : req.params.agentId;
    if (!scope.all && !scope.agentIds.includes(agentId)) return res.status(403).json({ error: "Bu agent sizga ochilmagan" });
    const rep = await buildAdReport(agentId ? { ...f, agentId } : f, scope);
    const row = agentId ? rep.rows.find((r) => r.agentId === agentId) : rep.noAgent;
    if (!row) return res.status(404).json({ error: 'Agent topilmadi' });
    const leads = await prisma.adLead.findMany({
      where: { agentId: agentId || null, leadAt: (() => { const r = tashkentDayRange(f.from, f.to); return { gte: r.start, lte: r.end }; })() },
      include: { deal: { select: { id: true, dealNumber: true, agent: { select: { name: true } }, agentId: true } } },
      orderBy: { leadAt: 'desc' },
      take: 300,
    });
    return res.json({
      row,
      funnel: funnelSteps(row.counts as any),
      daily: rep.daily(agentId),
      ads: rep.ads.filter((a) => (a.agentId || '') === agentId),
      leads: leads.map((l) => leadView(l, scope)),
    });
  } catch (e) {
    return sendErr(res, e, 'Agent kartochkasida xatolik');
  }
});

// GET /ads — kampaniyalar va reklamalar (TZ 3-ekran)
router.get('/ads', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    const f = readFilters(req, res);
    if (!f) return;
    const rep = await buildAdReport(f, scope);
    if (req.query.format === 'xlsx') {
      return sendXlsx(res, `target-reklamalar-${f.from}_${f.to}`, [
        {
          name: 'Reklamalar',
          headers: ['Kampaniya', 'Guruh', 'Reklama', 'Agent', 'Holat', "Xarajat ($)", "Xarajat (so'm)", "Ko'rishlar", 'Bosishlar', 'Lidlar (Meta)', 'Lidlar (sayt)', 'Arizalar', 'Tasdiqlangan', 'Mijozlar', 'Foyda', 'Lid narxi', 'CAC', 'ROMI %', 'Belgi'],
          rows: rep.ads.map((a) => [a.campaignName || '', a.adsetName || '', a.name, a.agentName || 'Agentsiz', a.status || '', a.spendCur.USD ?? 0, a.spend, a.impressions, a.clicks, a.metaLeads, a.leads, a.applications, a.approved, a.success, a.profit, n(a.cpl), n(a.cac), n(a.romi), a.flag === 'CAC_HIGH' ? 'CAC yuqori' : a.flag === 'NO_AGENT' ? 'Agentsiz' : a.flag === 'NO_RESULT' ? 'Natija yo\'q' : '']),
        },
      ]);
    }
    const campaigns = await prisma.metaCampaign.findMany({ orderBy: { name: 'asc' }, select: { campaignId: true, name: true, status: true, splitMode: true } });
    return res.json({ ads: rep.ads, campaigns: scope.all ? campaigns : campaigns.filter((c) => rep.ads.some((a) => a.campaignId === c.campaignId)) });
  } catch (e) {
    return sendErr(res, e, 'Reklamalar hisobotida xatolik');
  }
});

// GET /losses — yo'qotish sabablari (TZ 5-ekran)
router.get('/losses', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    const f = readFilters(req, res);
    if (!f) return;
    const rep = await buildAdReport(f, scope);
    const L = rep.losses;
    if (req.query.format === 'xlsx') {
      return sendXlsx(res, `target-yoqotishlar-${f.from}_${f.to}`, [
        { name: 'Agentlar', headers: ['Agent', 'Lidlar', 'Holatsiz', 'Javob bermadi', 'Mijoz rad etdi', 'Provayder rad etdi', 'Dubl', 'Mos, chek yo\'q', 'Chek bor, natija yo\'q'], rows: L.byAgent.map((r) => [r.agentName, r.leads, r.noAction, r.noAnswer, r.clientRefused, r.providerRefused, r.duplicate, r.qualifiedNoDeal, r.dealNotSuccess]) },
        { name: 'Kampaniyalar', headers: ['Kampaniya', 'Lidlar', "Yo'qotilgan", 'Javob bermadi', 'Mijoz rad etdi', 'Provayder rad etdi', 'Dubl'], rows: L.byCampaign.map((r) => [r.campaignName, r.leads, r.lost, r.noAnswer, r.clientRefused, r.providerRefused, r.duplicate]) },
        { name: 'Sabablar', headers: ['Holat', 'Sabab', 'Soni'], rows: L.reasons.map((r) => [r.status === 'CLIENT_REFUSED' ? 'Mijoz rad etdi' : 'Provayder rad etdi', r.reason, r.count]) },
      ]);
    }
    return res.json({ ...L, total: rep.total.counts });
  } catch (e) {
    return sendErr(res, e, "Yo'qotishlar hisobotida xatolik");
  }
});

// ─────────────────────────── Lidlar ───────────────────────────
function maskName(s: string | null) {
  if (!s) return s;
  return s.split(' ').map((w) => (w ? `${w[0]}***` : w)).join(' ');
}
function leadView(l: any, scope: MetaScope) {
  const pii = scope.pii;
  const cross = l.deal && l.deal.agentId && l.agentId && l.deal.agentId !== l.agentId;
  return {
    id: l.id,
    leadNumber: l.leadNumber,
    source: l.source,
    channel: l.channel,
    adId: l.adId,
    adName: l.ad?.name ?? undefined,
    campaignId: l.campaignId,
    agentId: l.agentId,
    agentName: l.agent?.name ?? undefined,
    fullName: pii ? l.fullName : maskName(l.fullName),
    phone: l.phone ? (pii ? l.phone : `${l.phone.slice(0, 5)}*****${l.phone.slice(-2)}`) : null,
    leadAt: l.leadAt,
    leadAtLabel: formatTashkentDateTime(l.leadAt),
    status: l.status,
    rejectReason: l.rejectReason,
    note: l.note,
    duplicateOfId: l.duplicateOfId,
    firstActionAt: l.firstActionAt,
    deal: l.deal ? { id: l.deal.id, dealNumber: l.deal.dealNumber, agentName: l.deal.agent?.name || null } : null,
    crossAgent: cross ? `Lid: ${l.agent?.name || 'agent'}, chek: ${l.deal.agent?.name || 'boshqa agent'}` : null,
  };
}

async function leadInScope(leadId: string, scope: MetaScope) {
  const lead = await prisma.adLead.findUnique({ where: { id: leadId } });
  if (!lead) return null;
  if (scope.all) return lead;
  return lead.agentId && scope.agentIds.includes(lead.agentId) ? lead : null;
}

// GET /leads?from&to&status&agentId&q&source&campaignId&page
router.get('/leads', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    await maybeRunMetaSync();
    const q = req.query as Record<string, string | undefined>;
    const where: any = {};
    if (q.from || q.to) {
      const r = tashkentDayRange(q.from, q.to);
      where.leadAt = { ...(r.start ? { gte: r.start } : {}), ...(r.end ? { lte: r.end } : {}) };
    }
    if (q.status && (AD_LEAD_STATUSES as readonly string[]).includes(q.status)) where.status = q.status;
    if (q.source) where.source = q.source;
    if (q.campaignId) where.campaignId = q.campaignId;
    if (!scope.all) where.agentId = q.agentId && scope.agentIds.includes(q.agentId) ? q.agentId : { in: scope.agentIds };
    else if (q.agentId) where.agentId = q.agentId === 'none' ? null : q.agentId;
    if (q.q && q.q.trim()) {
      const s = q.q.trim();
      const digits = s.replace(/\D/g, '');
      where.OR = [{ fullName: { contains: s, mode: 'insensitive' } }, ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])];
    }
    const page = Math.max(1, Number(q.page) || 1);
    const take = req.query.format === 'xlsx' ? 10000 : 100;
    const include = { agent: { select: { name: true } }, deal: { select: { id: true, dealNumber: true, agentId: true, agent: { select: { name: true } } } } };
    const [total, leads, counts] = await Promise.all([
      prisma.adLead.count({ where }),
      prisma.adLead.findMany({ where, include, orderBy: { leadAt: 'desc' }, skip: (page - 1) * take, take }),
      prisma.adLead.groupBy({ by: ['status'], where: { ...where, status: undefined }, _count: { _all: true } }),
    ]);
    const adIds = [...new Set(leads.map((l) => l.adId).filter(Boolean) as string[])];
    const ads = adIds.length ? await prisma.metaAd.findMany({ where: { adId: { in: adIds } }, select: { adId: true, name: true } }) : [];
    const adName = new Map(ads.map((a) => [a.adId, a.name]));
    const items = leads.map((l) => leadView({ ...l, ad: l.adId ? { name: adName.get(l.adId) } : null }, scope));
    if (req.query.format === 'xlsx') {
      return sendXlsx(res, 'target-lidlar', [
        { name: 'Lidlar', headers: ['№', 'Sana', 'Agent', 'Manba', 'Reklama', 'Ism', 'Telefon', 'Holat', 'Sabab', 'Chek №', 'Izoh'], rows: items.map((l) => [l.leadNumber, l.leadAtLabel, l.agentName || 'Agentsiz', l.channel || l.source, l.adName || '', l.fullName || '', l.phone || '', l.status, l.rejectReason || '', l.deal?.dealNumber ?? '', l.crossAgent || l.note || '']) },
      ]);
    }
    return res.json({ total, page, pageSize: take, items, statusCounts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])), canEdit: scope.manage || !scope.all });
  } catch (e) {
    return sendErr(res, e, 'Lidlarni yuklashda xatolik');
  }
});

// GET /leads/:id — lid va holatlar tarixi
router.get('/leads/:id', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    if (!(await leadInScope(req.params.id, scope))) return res.status(404).json({ error: 'Lid topilmadi' });
    const l = await prisma.adLead.findUnique({
      where: { id: req.params.id },
      include: { agent: { select: { name: true } }, deal: { select: { id: true, dealNumber: true, agentId: true, agent: { select: { name: true } } } }, statusLog: { orderBy: { at: 'asc' } } },
    });
    const users = await prisma.user.findMany({ where: { id: { in: l!.statusLog.map((s) => s.byId).filter(Boolean) as string[] } }, select: { id: true, fullName: true } });
    const uName = new Map(users.map((u) => [u.id, u.fullName]));
    return res.json({ ...leadView(l, scope), log: l!.statusLog.map((s) => ({ from: s.fromStatus, to: s.toStatus, reason: s.reason, by: s.byId ? uName.get(s.byId) || '—' : 'Avtomatik', at: formatTashkentDateTime(s.at) })) });
  } catch (e) {
    return sendErr(res, e, 'Lidni yuklashda xatolik');
  }
});

/** Lidni o'zgartira oladiganlar: admin yoki lid agenti / agentlik rahbari (COO, CFO, VIEWER — faqat ko'radi) */
function canEditScope(scope: MetaScope) {
  return scope.manage || !scope.all;
}

// POST /leads — xabar/qo'ng'iroqdan kelgan lidni qo'lda qo'shish
router.post('/leads', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    if (!canEditScope(scope)) return res.status(403).json({ error: "Lid qo'shish huquqi yo'q" });
    const b = req.body || {};
    let agentId: string | null = b.agentId || null;
    if (!scope.all) {
      if (scope.userAgentId) agentId = scope.userAgentId;
      else if (!agentId || !scope.agentIds.includes(agentId)) return res.status(400).json({ error: 'Agentni tanlang' });
    }
    const lead = await createManualLead({ fullName: b.fullName, phone: b.phone, channel: b.channel, adId: b.adId || null, agentId, note: b.note, leadAt: b.leadAt }, req.user!.id);
    return res.status(201).json(lead);
  } catch (e) {
    return sendErr(res, e, "Lid qo'shishda xatolik");
  }
});

// PUT /leads/:id/status {status, reason}
router.put('/leads/:id/status', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    if (!canEditScope(scope) || !(await leadInScope(req.params.id, scope))) return res.status(403).json({ error: "Bu lidni o'zgartira olmaysiz" });
    const updated = await changeLeadStatus(req.params.id, String(req.body?.status || ''), req.body?.reason ? String(req.body.reason) : null, req.user!.id);
    return res.json(updated);
  } catch (e) {
    return sendErr(res, e, "Lid holatini o'zgartirishda xatolik");
  }
});

// PUT /leads/:id/agent {agentId} — admin yoki agentlik rahbari lidni boshqa agentga beradi
router.put('/leads/:id/agent', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    const isHead = !scope.all && !scope.userAgentId;
    if (!scope.manage && !isHead) return res.status(403).json({ error: 'Faqat admin yoki agentlik rahbari' });
    const lead = await leadInScope(req.params.id, scope);
    if (!lead && !scope.manage) return res.status(404).json({ error: 'Lid topilmadi' });
    const agentId = req.body?.agentId ? String(req.body.agentId) : null;
    const { agents } = await loadMetaAgents();
    if (agentId && !agents.some((a) => a.id === agentId)) return res.status(400).json({ error: 'Agent topilmadi' });
    if (isHead && (!agentId || !scope.agentIds!.includes(agentId))) return res.status(400).json({ error: 'Agentni tanlang' });
    const updated = await prisma.adLead.update({ where: { id: req.params.id }, data: { agentId } });
    await prisma.adLeadStatusLog.create({ data: { leadId: updated.id, fromStatus: updated.status, toStatus: updated.status, byId: req.user!.id, reason: `Agent: ${agents.find((a) => a.id === agentId)?.name || 'olib tashlandi'}` } });
    return res.json(updated);
  } catch (e) {
    return sendErr(res, e, "Lid agentini o'zgartirishda xatolik");
  }
});

// GET /lead-options?phone=&dealId= — chek formasi: bo'sh lidlar ro'yxati (o'z doirasidagi, oxirgi N kun)
router.get('/lead-options', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await metaScopeFor(req.user!);
    // Chek kiritadigan boshqa rollar (registrator, kassir) ham telefon bo'yicha qidira oladi — faqat telefon to'liq yozilganda
    const settings = await getMetaSettings();
    const phone = normalizeLeadPhone(req.query.phone);
    const since = new Date(Date.now() - (settings.linkWindowDays + 1) * 86400_000);
    const where: any = { leadAt: { gte: since }, OR: [{ deal: null }, ...(req.query.dealId ? [{ deal: { id: String(req.query.dealId) } }] : [])] };
    if (phone) where.phone = phone;
    else if (!scope) return res.json({ items: [] });
    if (scope && !scope.all) where.agentId = { in: scope.agentIds };
    const leads = await prisma.adLead.findMany({ where, include: { agent: { select: { name: true } }, deal: { select: { id: true, dealNumber: true, agentId: true, agent: { select: { name: true } } } } }, orderBy: { leadAt: 'desc' }, take: 50 });
    const full: MetaScope = scope || { all: true, pii: !!phone, manage: false };
    return res.json({ items: leads.map((l) => leadView(l, phone ? { ...full, pii: true } : full)) });
  } catch (e) {
    return sendErr(res, e, 'Lidlar ro\'yxatida xatolik');
  }
});

// GET /options — filtrlar: agentlar (doira bo'yicha), kampaniyalar
router.get('/options', async (req: AuthRequest, res: Response) => {
  try {
    const scope = await scopeOr403(req, res);
    if (!scope) return;
    const { agents } = await loadMetaAgents();
    const campaigns = await prisma.metaCampaign.findMany({ orderBy: { name: 'asc' }, select: { campaignId: true, name: true } });
    const ads = await prisma.metaAd.findMany({ where: scope.all ? {} : { agentId: { in: scope.agentIds } }, orderBy: { name: 'asc' }, select: { adId: true, name: true, agentId: true } });
    return res.json({
      agents: agents.filter((a) => scope.all || scope.agentIds.includes(a.id)),
      campaigns,
      ads,
      statuses: AD_LEAD_STATUSES,
      scope: { all: scope.all, manage: scope.manage, pii: scope.pii, ownAgentId: scope.userAgentId || null, canEdit: canEditScope(scope), isHead: !scope.all && !scope.userAgentId },
    });
  } catch (e) {
    return sendErr(res, e, 'Xatolik');
  }
});

// ─────────────────────────── Sozlamalar (ADMIN) ───────────────────────────
router.get('/settings', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    await loadMetaSecrets();
    const [settings, accounts, flags] = await Promise.all([
      getMetaSettings(),
      prisma.metaAccount.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.appSetting.findMany({ where: { key: { in: ['meta.token_expires_at', 'meta.token_valid', 'meta.last_sync_ms'] } } }),
    ]);
    const f = new Map(flags.map((x) => [x.key, x.value]));
    const { agents } = await loadMetaAgents(settings);
    return res.json({
      settings,
      accounts,
      agents,
      token: {
        configured: !!metaToken(),
        masked: maskedToken(),
        source: metaSecretSource('access_token'),
        expiresAt: f.get('meta.token_expires_at') || null,
        valid: f.has('meta.token_valid') ? f.get('meta.token_valid') === '1' : null,
      },
      webhook: {
        appSecret: !!metaSecret('app_secret'),
        verifyToken: !!metaSecret('verify_token'),
        cronSecret: !!process.env.CRON_SECRET,
        path: '/api/meta/webhook',
        appSecretSource: metaSecretSource('app_secret'),
        verifyTokenSource: metaSecretSource('verify_token'),
      },
      secrets: Object.fromEntries(META_SECRET_KINDS.map((k) => [k, { source: metaSecretSource(k), masked: maskedToken(k) }])),
      lastSyncAt: f.get('meta.last_sync_ms') ? new Date(Number(f.get('meta.last_sync_ms'))).toISOString() : null,
    });
  } catch (e) {
    return sendErr(res, e, 'Sozlamalarni yuklashda xatolik');
  }
});

router.put('/settings', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    const s = await saveMetaSettings(req.body || {}, req.user!.id);
    await bindAdsByName();
    return res.json(s);
  } catch (e) {
    return sendErr(res, e, 'Sozlamalarni saqlashda xatolik');
  }
});

/**
 * Admin sirlarni saytdan kiritadi (Vercel'siz): { kind: access_token|app_secret|verify_token, value } — bo'sh value o'chiradi.
 * Bazaga SHIFRLANGAN holda yoziladi; javobda va jurnalda qiymat YO'Q (faqat oxirgi 4 belgi).
 * Env (Vercel) qiymati bo'lsa — u ustun, saytdagi qiymat ishlatilmaydi.
 */
router.put('/secrets', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    const kind = String(req.body?.kind || '') as MetaSecretKind;
    if (!META_SECRET_KINDS.includes(kind)) return res.status(400).json({ error: "Noto'g'ri tur" });
    const value = String(req.body?.value ?? '').trim();
    if (value && (value.length < 8 || value.length > 1000 || /\s/.test(value))) {
      return res.status(400).json({ error: "Qiymat noto'g'ri ko'rinadi (bo'sh joysiz, kamida 8 belgi)" });
    }
    await saveMetaSecret(kind, value || null);
    await prisma.auditLog.create({
      data: { userId: req.user!.id, action: value ? 'UPDATE' : 'DELETE', entity: 'MetaSecret', entityId: kind, newValues: { kind, set: !!value, last4: value ? value.slice(-4) : null } as any },
    }).catch(() => undefined);
    let check: { isValid: boolean; expiresAt: string | null; error?: string } | null = null;
    if (kind === 'access_token' && value) {
      try {
        const r = await debugToken();
        check = { isValid: r.isValid, expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null };
        await prisma.appSetting.upsert({ where: { key: 'meta.token_valid' }, create: { key: 'meta.token_valid', value: r.isValid ? '1' : '0' }, update: { value: r.isValid ? '1' : '0' } });
        const exp = r.expiresAt ? r.expiresAt.toISOString() : '';
        await prisma.appSetting.upsert({ where: { key: 'meta.token_expires_at' }, create: { key: 'meta.token_expires_at', value: exp }, update: { value: exp } });
      } catch (e: any) {
        check = { isValid: false, expiresAt: null, error: e instanceof MetaApiError ? e.code : 'API_ERROR' };
        await prisma.appSetting.upsert({ where: { key: 'meta.token_valid' }, create: { key: 'meta.token_valid', value: '0' }, update: { value: '0' } });
      }
    }
    return res.json({ kind, source: metaSecretSource(kind), masked: maskedToken(kind), check });
  } catch (e) {
    return sendErr(res, e, 'Saqlashda xatolik');
  }
});

router.post('/accounts', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    const b = req.body || {};
    const adAccountId = String(b.adAccountId || '').replace(/^act_/, '').replace(/\D/g, '');
    if (!adAccountId) return res.status(400).json({ error: "Reklama kabineti ID raqami kerak (act_ dan keyingi raqamlar)" });
    const acc = await prisma.metaAccount.create({
      data: { adAccountId, pageId: String(b.pageId || '').replace(/\D/g, '') || null, name: String(b.name || `Kabinet ${adAccountId}`).trim(), currency: String(b.currency || 'USD').toUpperCase() },
    });
    return res.status(201).json(acc);
  } catch (e: any) {
    if (e?.code === 'P2002') return res.status(400).json({ error: "Bu kabinet allaqachon qo'shilgan" });
    return sendErr(res, e, "Kabinet qo'shishda xatolik");
  }
});

router.put('/accounts/:id', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    const b = req.body || {};
    const acc = await prisma.metaAccount.update({
      where: { id: req.params.id },
      data: {
        ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
        ...(b.pageId !== undefined ? { pageId: String(b.pageId || '').replace(/\D/g, '') || null } : {}),
        ...(b.currency !== undefined ? { currency: String(b.currency).toUpperCase() } : {}),
        ...(b.isActive !== undefined ? { isActive: !!b.isActive } : {}),
      },
    });
    return res.json(acc);
  } catch (e) {
    return sendErr(res, e, 'Kabinetni saqlashda xatolik');
  }
});

// Kabinet o'chirilmaydi (statistika qoladi) — faqat o'chiriladi (isActive=false)
router.delete('/accounts/:id', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    await prisma.metaAccount.update({ where: { id: req.params.id }, data: { isActive: false } });
    return res.json({ ok: true });
  } catch (e) {
    return sendErr(res, e, 'Xatolik');
  }
});

// GET /bindings — reklama → agent jadvali va kampaniyalar (bo'lish usuli)
router.get('/bindings', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    const [ads, campaigns, { agents }] = await Promise.all([
      prisma.metaAd.findMany({ orderBy: [{ campaignName: 'asc' }, { name: 'asc' }] }),
      prisma.metaCampaign.findMany({ orderBy: { name: 'asc' } }),
      loadMetaAgents(),
    ]);
    const since = tashkentYmd(new Date(Date.now() - 30 * 86400_000));
    const spend = await prisma.metaInsightDaily.groupBy({ by: ['adId'], where: { ymd: { gte: since } }, _sum: { spend: true } });
    const sp = new Map(spend.map((s) => [s.adId, Number(s._sum.spend) || 0]));
    return res.json({ ads: ads.map((a) => ({ ...a, spend30: sp.get(a.adId) || 0 })), campaigns, agents });
  } catch (e) {
    return sendErr(res, e, 'Xatolik');
  }
});

// PUT /ads/:adId/agent {agentId | null, auto?: true} — qo'lda bog'lash (eng yuqori ustunlik) yoki nom bo'yicha avtomatikka qaytarish
router.put('/ads/:adId/agent', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    const b = req.body || {};
    if (b.auto) {
      await prisma.metaAd.update({ where: { adId: req.params.adId }, data: { bindMode: 'NONE', agentId: null } });
      await bindAdsByName();
    } else {
      const agentId = b.agentId ? String(b.agentId) : null;
      if (agentId) {
        const { agents } = await loadMetaAgents();
        if (!agents.some((a) => a.id === agentId)) return res.status(400).json({ error: 'Agent topilmadi' });
      }
      await prisma.metaAd.update({ where: { adId: req.params.adId }, data: { agentId, bindMode: 'MANUAL' } });
    }
    // Shu reklamadan kelgan agentsiz lidlar ham agentga o'tadi
    const ad = await prisma.metaAd.findUnique({ where: { adId: req.params.adId } });
    if (ad?.agentId) await prisma.adLead.updateMany({ where: { adId: ad.adId, agentId: null }, data: { agentId: ad.agentId } });
    return res.json(ad);
  } catch (e) {
    return sendErr(res, e, 'Xatolik');
  }
});

// PUT /campaigns/:id/split {mode, agentIds, shares}
router.put('/campaigns/:id/split', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    const b = req.body || {};
    const mode = String(b.mode || 'NONE');
    if (!(META_SPLIT_MODES as readonly string[]).includes(mode)) return res.status(400).json({ error: "Bo'lish usuli noto'g'ri" });
    const { agents } = await loadMetaAgents();
    const ids = (Array.isArray(b.agentIds) ? b.agentIds : []).map(String).filter((id: string) => agents.some((a) => a.id === id));
    if (mode !== 'NONE' && ids.length < 2) return res.status(400).json({ error: "Kamida 2 ta agent tanlang" });
    const shares: Record<string, number> = {};
    if (mode === 'MANUAL') {
      for (const id of ids) shares[id] = Math.max(0, Number(b.shares?.[id]) || 0);
      const sum = Object.values(shares).reduce((s, x) => s + x, 0);
      if (Math.abs(sum - 100) > 0.01) return res.status(400).json({ error: `Foizlar yig'indisi 100 bo'lsin (hozir ${sum})` });
    }
    const c = await prisma.metaCampaign.update({ where: { campaignId: req.params.id }, data: { splitMode: mode, splitAgents: mode === 'NONE' ? [] : ids, splitShares: mode === 'MANUAL' ? shares : {} } });
    return res.json(c);
  } catch (e) {
    return sendErr(res, e, 'Xatolik');
  }
});

// POST /sync {full} — qo'lda yangilash
router.post('/sync', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    // Yangi (sovuq) server nusxasida kesh bo'sh — saytdan kiritilgan token avval bazadan o'qiladi
    await loadMetaSecrets();
    if (!metaToken()) {
      const r = await relinkRecent();
      return res.status(400).json({ error: "Meta tokeni sozlanmagan (Vercel → META_ACCESS_TOKEN). Faqat lid ↔ chek bog'lash bajarildi.", code: 'NO_TOKEN', ...r });
    }
    const result = await runMetaSync({ full: !!req.body?.full });
    await prisma.appSetting.upsert({ where: { key: 'meta.last_sync_ms' }, create: { key: 'meta.last_sync_ms', value: String(Date.now()) }, update: { value: String(Date.now()) } });
    return res.json(result);
  } catch (e) {
    return sendErr(res, e, 'Sinxronlashda xatolik');
  }
});

router.get('/fx', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  const rows = await prisma.fxRate.findMany({ orderBy: [{ ymd: 'desc' }], take: 60 });
  return res.json(rows);
});

router.put('/fx', async (req: AuthRequest, res: Response) => {
  if (!adminOnly(req, res)) return;
  try {
    await setManualFxRate(String(req.body?.ymd || ''), String(req.body?.currency || 'USD'), Number(req.body?.rate), req.user!.id);
    return res.json({ ok: true });
  } catch (e) {
    return sendErr(res, e, 'Kursni saqlashda xatolik');
  }
});

export default router;
