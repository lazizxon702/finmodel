/**
 * TZ Meta Ads (15.12.2026): sinxronlash, lidlarni qabul qilish, lid ↔ chek bog'lash, ogohlantirishlar, Conversions API.
 * Sof qoidalar — calculation.service.ts (matchAgentByName, splitSpend, pickLeadForDeal, autoLeadStatus ...).
 * Jadval/cron yo'q (Vercel): sinxronlash hisobot ochilganda soatiga bir marta, kechasi to'liq — kuniga bir marta
 * (maybeRunMetaSync), yoki /api/meta/cron (CRON_SECRET) va admin "Yangilash" tugmasi.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import {
  META_DEFAULTS,
  addDaysYmd,
  autoLeadStatus,
  formatTashkentDateTime,
  lastDaysAbove,
  matchAgentByName,
  metaLeadCount,
  normalizeLeadPhone,
  pickLeadForDeal,
  tashkentClock,
  tashkentYmd,
} from './calculation.service';
import {
  MetaApiError,
  debugToken,
  fetchAccountInfo,
  fetchAds,
  fetchCbuRate,
  fetchInsights,
  fetchLead,
  fetchPageLeads,
  fetchPageToken,
  metaToken,
  parseLeadFields,
  sendConversionEvent,
  loadMetaSecrets,
} from './metaApi';
import { notifyAdmins, notifyUser } from './notification.service';

// ─────────────────────────── Sozlamalar ───────────────────────────
export interface MetaSettings {
  agencyName: string;
  linkWindowDays: number;
  duplicateDays: number;
  cplThresholdUzs: number;
  graphVersion: string;
  pixelId: string | null;
  synonyms: Record<string, string>;
}

const KEYS = {
  agencyName: 'meta.agency',
  linkWindowDays: 'meta.link_window_days',
  duplicateDays: 'meta.duplicate_days',
  cplThresholdUzs: 'meta.cpl_threshold_uzs',
  graphVersion: 'meta.graph_version',
  pixelId: 'meta.pixel_id',
  synonyms: 'meta.synonyms',
};

export async function getMetaSettings(): Promise<MetaSettings> {
  const rows = await prisma.appSetting.findMany({ where: { key: { startsWith: 'meta.' } } });
  const m = new Map(rows.map((r) => [r.key, r.value]));
  let synonyms: Record<string, string> = {};
  try {
    const raw = JSON.parse(m.get(KEYS.synonyms) || '{}');
    if (raw && typeof raw === 'object') synonyms = raw;
  } catch {
    synonyms = {};
  }
  const num = (k: string, d: number) => {
    const v = Number(m.get(k));
    return Number.isFinite(v) && v >= 0 ? v : d;
  };
  return {
    agencyName: (m.get(KEYS.agencyName) || META_DEFAULTS.agencyName).trim(),
    linkWindowDays: num(KEYS.linkWindowDays, META_DEFAULTS.linkWindowDays) || META_DEFAULTS.linkWindowDays,
    duplicateDays: num(KEYS.duplicateDays, META_DEFAULTS.duplicateDays) || META_DEFAULTS.duplicateDays,
    cplThresholdUzs: num(KEYS.cplThresholdUzs, META_DEFAULTS.cplThresholdUzs),
    graphVersion: (m.get(KEYS.graphVersion) || process.env.META_GRAPH_VERSION || META_DEFAULTS.graphVersion).trim(),
    pixelId: (m.get(KEYS.pixelId) || '').trim() || null,
    synonyms,
  };
}

export async function saveMetaSettings(patch: Partial<MetaSettings>, userId: string): Promise<MetaSettings> {
  const writes: [string, string][] = [];
  if (patch.agencyName !== undefined) writes.push([KEYS.agencyName, String(patch.agencyName).trim() || META_DEFAULTS.agencyName]);
  if (patch.linkWindowDays !== undefined) writes.push([KEYS.linkWindowDays, String(Math.min(365, Math.max(1, Math.round(Number(patch.linkWindowDays) || 30))))]);
  if (patch.duplicateDays !== undefined) writes.push([KEYS.duplicateDays, String(Math.min(365, Math.max(1, Math.round(Number(patch.duplicateDays) || 30))))]);
  if (patch.cplThresholdUzs !== undefined) writes.push([KEYS.cplThresholdUzs, String(Math.max(0, Math.round(Number(patch.cplThresholdUzs) || 0)))]);
  if (patch.graphVersion !== undefined) {
    const v = String(patch.graphVersion).trim();
    if (!/^v\d+\.\d+$/.test(v)) throw new MetaApiError("Graph API versiyasi 'v24.0' ko'rinishida bo'lsin", 'BAD_INPUT');
    writes.push([KEYS.graphVersion, v]);
  }
  if (patch.pixelId !== undefined) writes.push([KEYS.pixelId, String(patch.pixelId || '').replace(/\D/g, '')]);
  if (patch.synonyms !== undefined) {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch.synonyms || {})) if (String(k).trim() && String(v).trim()) clean[String(k).trim()] = String(v).trim();
    writes.push([KEYS.synonyms, JSON.stringify(clean)]);
  }
  for (const [key, value] of writes) {
    await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  if (writes.length) {
    await prisma.auditLog
      .create({ data: { userId, action: 'UPDATE', entity: 'MetaSettings', entityId: 'meta', newValues: Object.fromEntries(writes) as any } })
      .catch(() => undefined);
  }
  const { resetGraphVersionCache } = await import('./metaApi');
  resetGraphVersionCache();
  return getMetaSettings();
}

async function getFlag(key: string): Promise<string | null> {
  const r = await prisma.appSetting.findUnique({ where: { key } });
  return r?.value ?? null;
}
async function setFlag(key: string, value: string) {
  await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** Agentlik (sozlamadagi nom) va uning agentlari (operatorlari) */
export async function loadMetaAgents(settings?: MetaSettings) {
  const s = settings || (await getMetaSettings());
  const agency = await prisma.agency.findFirst({ where: { name: { equals: s.agencyName, mode: 'insensitive' } } });
  if (!agency) return { agency: null, agents: [] as { id: string; name: string; isActive: boolean; priority: number }[] };
  const rows = await prisma.agent.findMany({ where: { agencyId: agency.id }, select: { id: true, name: true, isActive: true, user: { select: { id: true } } }, orderBy: { name: 'asc' } });
  // Ustunlik (nom bo'yicha bog'lashda bir odamning ikki yozuvi bo'lsa): faol > logini bor > lotincha
  const agents = rows.map((a) => ({ id: a.id, name: a.name, isActive: a.isActive, priority: (a.isActive ? 4 : 0) + (a.user ? 2 : 0) + (/^[\x00-\x7F'ʻʼ‘’\s]+$/.test(a.name) ? 1 : 0) }));
  return { agency, agents };
}

// ─────────────────────────── Kirish huquqi ───────────────────────────
export type MetaScope = { all: true; pii: boolean; agentIds?: undefined; manage: boolean; userAgentId?: string | null } | { all: false; pii: true; agentIds: string[]; manage: false; userAgentId?: string | null };

/**
 * TZ: agent — faqat o'z qatori va lidlari; agentlik rahbari (AGENT roli, shu agentlik) — hamma agentlari; admin — hammasi.
 * COO/CFO/MANAGER/VIEWER — raqamlarni ko'radi, lekin lidlarning ism/telefoni yashirin (pii=false).
 */
export async function metaScopeFor(user: { id: string; role: string; agencyId?: string | null }): Promise<MetaScope | null> {
  if (user.role === 'ADMIN') return { all: true, pii: true, manage: true };
  if (['COO', 'CFO', 'MANAGER', 'VIEWER'].includes(user.role)) return { all: true, pii: false, manage: false };
  const settings = await getMetaSettings();
  if (user.role === 'AGENT') {
    const { agency, agents } = await loadMetaAgents(settings);
    if (agency && user.agencyId === agency.id) return { all: false, pii: true, agentIds: agents.map((a) => a.id), manage: false };
    return null;
  }
  const me = await prisma.user.findUnique({ where: { id: user.id }, select: { agentId: true } });
  if (me?.agentId) {
    const { agents } = await loadMetaAgents(settings);
    if (agents.some((a) => a.id === me.agentId)) return { all: false, pii: true, agentIds: [me.agentId], manage: false, userAgentId: me.agentId };
  }
  return null;
}

// ─────────────────────────── Valyuta kursi ───────────────────────────
/** Kurslar xaritasi: `${cur}|${ymd}` → kurs. Kun bo'lmasa — eng yaqin oldingi kun (yo'q bo'lsa keyingi) */
export async function loadFxResolver(currencies: string[], fromYmd: string, toYmd: string) {
  const curs = [...new Set(currencies.filter((c) => c && c !== 'UZS'))];
  const rows = curs.length
    ? await prisma.fxRate.findMany({ where: { currency: { in: curs }, ymd: { gte: addDaysYmd(fromYmd, -40), lte: addDaysYmd(toYmd, 10) } }, orderBy: { ymd: 'asc' } })
    : [];
  const fallbackUsd = curs.includes('USD') ? await prisma.exchangeRate.findMany({ orderBy: { ymd: 'asc' } }) : [];
  const byCur = new Map<string, { ymd: string; rate: number }[]>();
  for (const r of rows) {
    const list = byCur.get(r.currency) || [];
    list.push({ ymd: r.ymd, rate: Number(r.rate) });
    byCur.set(r.currency, list);
  }
  if (curs.includes('USD') && !(byCur.get('USD') || []).length) byCur.set('USD', fallbackUsd.map((r) => ({ ymd: r.ymd, rate: Number(r.rate) })));
  return (currency: string, ymd: string): number | null => {
    if (!currency || currency === 'UZS') return 1;
    const list = byCur.get(currency) || [];
    if (!list.length) return null;
    let best: number | null = null;
    for (const r of list) {
      if (r.ymd <= ymd) best = r.rate;
      else break;
    }
    return best ?? list[0].rate;
  };
}

/** Yetishmagan kunlar kursini MB dan yuklaydi (qo'lda kiritilgan kursga tegmaydi) */
export async function ensureFxRates(currency: string, ymds: string[]) {
  if (!currency || currency === 'UZS') return;
  const uniq = [...new Set(ymds)];
  const have = new Set((await prisma.fxRate.findMany({ where: { currency, ymd: { in: uniq } }, select: { ymd: true } })).map((r) => r.ymd));
  for (const ymd of uniq) {
    if (have.has(ymd)) continue;
    const rate = await fetchCbuRate(currency, ymd);
    if (rate) await prisma.fxRate.upsert({ where: { ymd_currency: { ymd, currency } }, create: { ymd, currency, rate, source: 'CBU' }, update: {} });
  }
}

export async function setManualFxRate(ymd: string, currency: string, rate: number, userId: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new MetaApiError("Sana YYYY-MM-DD bo'lsin", 'BAD_INPUT');
  if (!(rate > 0)) throw new MetaApiError("Kurs musbat son bo'lsin", 'BAD_INPUT');
  const cur = String(currency || 'USD').toUpperCase();
  await prisma.fxRate.upsert({ where: { ymd_currency: { ymd, currency: cur } }, create: { ymd, currency: cur, rate, source: 'MANUAL' }, update: { rate, source: 'MANUAL' } });
  await prisma.auditLog.create({ data: { userId, action: 'UPDATE', entity: 'FxRate', entityId: `${cur}|${ymd}`, newValues: { rate } as any } }).catch(() => undefined);
}

// ─────────────────────────── Reklamalarni agentga bog'lash ───────────────────────────
/** Nom bo'yicha bog'lash (qo'lda bog'langanlarga tegmaydi). Yangi agentsiz reklamalar ro'yxatini qaytaradi */
export async function bindAdsByName(): Promise<{ bound: number; unbound: { adId: string; name: string }[] }> {
  const settings = await getMetaSettings();
  const { agents } = await loadMetaAgents(settings);
  const ads = await prisma.metaAd.findMany({ where: { bindMode: { not: 'MANUAL' } } });
  let bound = 0;
  const unbound: { adId: string; name: string }[] = [];
  for (const ad of ads) {
    const agentId = matchAgentByName([ad.name, ad.adsetName, ad.campaignName], agents, settings.synonyms);
    const bindMode = agentId ? 'NAME' : 'NONE';
    if (agentId !== ad.agentId || bindMode !== ad.bindMode) {
      await prisma.metaAd.update({ where: { adId: ad.adId }, data: { agentId, bindMode } });
      if (agentId) bound++;
    }
    if (!agentId) unbound.push({ adId: ad.adId, name: ad.name });
  }
  return { bound, unbound };
}

// ─────────────────────────── Lidlar ───────────────────────────
async function logStatus(tx: Prisma.TransactionClient | typeof prisma, leadId: string, from: string | null, to: string, byId: string | null, reason?: string | null) {
  await tx.adLeadStatusLog.create({ data: { leadId, fromStatus: from, toStatus: to, byId, reason: reason || null } });
}

/** Lid qaysi agentga tushadi: reklama agenti; kampaniya bo'linadigan bo'lsa — bugun eng kam lid olgan agent (navbat bilan) */
async function agentForAd(adId: string | null | undefined, campaignId: string | null | undefined, at: Date): Promise<string | null> {
  const ad = adId ? await prisma.metaAd.findUnique({ where: { adId } }) : null;
  const campId = campaignId || ad?.campaignId || null;
  const camp = campId ? await prisma.metaCampaign.findUnique({ where: { campaignId: campId } }) : null;
  const split = camp && camp.splitMode !== 'NONE' && Array.isArray(camp.splitAgents) ? (camp.splitAgents as string[]).filter(Boolean) : [];
  if (split.length) {
    const ymd = tashkentYmd(at);
    const start = new Date(`${ymd}T00:00:00+05:00`);
    const counts = await prisma.adLead.groupBy({ by: ['agentId'], where: { campaignId: campId!, leadAt: { gte: start }, agentId: { in: split } }, _count: { _all: true } });
    const c = new Map(counts.map((r) => [r.agentId, r._count._all]));
    return [...split].sort((a, b) => (c.get(a) || 0) - (c.get(b) || 0))[0];
  }
  return ad?.agentId || null;
}

/** Shu telefon `duplicateDays` ichida bormi (dubl) */
async function findDuplicate(phone: string | null, at: Date, days: number, exceptId?: string) {
  if (!phone) return null;
  const from = new Date(at.getTime() - days * 86400_000);
  return prisma.adLead.findFirst({ where: { phone, leadAt: { gte: from, lt: at }, ...(exceptId ? { id: { not: exceptId } } : {}) }, orderBy: { leadAt: 'desc' }, select: { id: true } });
}

/** Meta formasidan kelgan lidni yozadi (webhook va kechki solishtiruv). Takror kelsa — yangilamaydi, faqat mavjudini qaytaradi */
export async function ingestMetaLead(raw: any): Promise<{ id: string; created: boolean }> {
  const metaLeadId = String(raw?.id || '').trim();
  if (!metaLeadId) throw new MetaApiError("Lid id yo'q", 'BAD_INPUT');
  const existing = await prisma.adLead.findUnique({ where: { metaLeadId }, select: { id: true } });
  if (existing) return { id: existing.id, created: false };
  const settings = await getMetaSettings();
  const { fullName, phone: phoneRaw } = parseLeadFields(raw.field_data);
  const phone = normalizeLeadPhone(phoneRaw);
  const leadAt = raw.created_time ? new Date(raw.created_time) : new Date();
  const adId = raw.ad_id ? String(raw.ad_id) : null;
  const campaignId = raw.campaign_id ? String(raw.campaign_id) : null;
  const agentId = await agentForAd(adId, campaignId, leadAt);
  const dup = await findDuplicate(phone, leadAt, settings.duplicateDays);
  const status = dup ? 'DUPLICATE' : 'NEW';
  try {
    const lead = await prisma.adLead.create({
      data: { source: 'FORM', channel: 'Meta forma', metaLeadId, formId: raw.form_id ? String(raw.form_id) : null, adId, campaignId, agentId, fullName, phone, phoneRaw: phoneRaw || null, leadAt, status, duplicateOfId: dup?.id || null },
    });
    await logStatus(prisma, lead.id, null, status, null, dup ? 'Avtomatik: dubl' : 'Meta formasidan');
    if (agentId && !dup) {
      const user = await prisma.user.findFirst({ where: { agentId, isActive: true }, select: { id: true } });
      if (user) await notifyUser(user.id, { title: 'Yangi lid (Meta)', lines: [`${fullName || 'Ism yo\'q'} — ${phone ? `+${phone}` : 'telefon yo\'q'}`, "Target → Lidlar"], type: 'meta_lead' });
    }
    return { id: lead.id, created: true };
  } catch (e: any) {
    if (e?.code === 'P2002') {
      const again = await prisma.adLead.findUnique({ where: { metaLeadId }, select: { id: true } });
      if (again) return { id: again.id, created: false };
    }
    throw e;
  }
}

/** Webhook: leadgen_id bo'yicha lidni Meta'dan olib yozadi */
export async function ingestLeadgenId(leadgenId: string, pageId?: string | null) {
  const token = pageId ? await fetchPageToken(pageId) : null;
  const raw = await fetchLead(leadgenId, token || undefined);
  return ingestMetaLead(raw);
}

/** Agent qo'lda qo'shadigan lid (xabar/qo'ng'iroq) */
export async function createManualLead(
  input: { fullName?: string; phone?: string; channel?: string; adId?: string | null; agentId?: string | null; note?: string; leadAt?: string },
  byId: string
) {
  const settings = await getMetaSettings();
  const phone = normalizeLeadPhone(input.phone);
  if (!phone) throw new MetaApiError("Telefon raqami noto'g'ri (998XXXXXXXXX)", 'BAD_INPUT');
  const leadAt = input.leadAt ? new Date(input.leadAt) : new Date();
  if (isNaN(leadAt.getTime())) throw new MetaApiError("Sana noto'g'ri", 'BAD_INPUT');
  const ad = input.adId ? await prisma.metaAd.findUnique({ where: { adId: input.adId } }) : null;
  if (input.adId && !ad) throw new MetaApiError('Reklama topilmadi', 'BAD_INPUT');
  const agentId = input.agentId || (ad ? await agentForAd(ad.adId, ad.campaignId, leadAt) : null);
  const dup = await findDuplicate(phone, leadAt, settings.duplicateDays);
  const status = dup ? 'DUPLICATE' : 'NEW';
  const lead = await prisma.adLead.create({
    data: {
      source: 'MESSAGE',
      channel: String(input.channel || 'Boshqa').slice(0, 40),
      adId: ad?.adId || null,
      campaignId: ad?.campaignId || null,
      agentId,
      fullName: String(input.fullName || '').trim() || null,
      phone,
      phoneRaw: String(input.phone || ''),
      leadAt,
      status,
      duplicateOfId: dup?.id || null,
      note: String(input.note || '').trim() || null,
      createdById: byId,
    },
  });
  await logStatus(prisma, lead.id, null, status, byId, dup ? 'Avtomatik: dubl' : "Qo'lda qo'shildi");
  return lead;
}

/** Lid holatini o'zgartirish (agent/rahbar/admin). Qoida — calculation.adLeadStatusProblem */
export async function changeLeadStatus(leadId: string, next: string, reason: string | null, byId: string) {
  const { adLeadStatusProblem } = await import('./calculation.service');
  const lead = await prisma.adLead.findUnique({ where: { id: leadId }, include: { deal: { select: { id: true } } } });
  if (!lead) throw new MetaApiError('Lid topilmadi', 'NOT_FOUND');
  const problem = adLeadStatusProblem(next, reason, !!lead.deal);
  if (problem) throw new MetaApiError(problem, 'BAD_INPUT');
  if (lead.status === next && (lead.rejectReason || '') === (reason || '')) return lead;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.adLead.update({
      where: { id: leadId },
      data: { status: next, rejectReason: reason ? String(reason).trim() : null, firstActionAt: lead.firstActionAt || new Date() },
    });
    await logStatus(tx, leadId, lead.status, next, byId, reason);
    return updated;
  });
}

// ─────────────────────────── Lid ↔ chek ───────────────────────────
const dealForStatus = { approvalStatus: true, status: true, provider: { select: { name: true } }, store: { select: { name: true } } } as const;
const flatDeal = (d: any) => (d ? { approvalStatus: d.approvalStatus, status: d.status, providerName: d.provider?.name, storeName: d.store?.name } : null);

/** Lidning avtomatik holatini chekka moslaydi (chek o'chirilsa — "Mos keladi"ga qaytadi) */
async function refreshLeadStatus(leadId: string) {
  const lead = await prisma.adLead.findUnique({ where: { id: leadId }, include: { deal: { select: dealForStatus } } });
  if (!lead) return;
  const auto = autoLeadStatus(flatDeal(lead.deal));
  let next: string | null = auto;
  if (!auto && ['DEAL_CREATED', 'SUCCESS'].includes(lead.status)) next = 'QUALIFIED';
  if (!auto && lead.status === 'PROVIDER_REFUSED' && lead.rejectReason === 'Provayder rad etdi (chek)') next = 'QUALIFIED';
  if (!next || next === lead.status) return;
  await prisma.$transaction(async (tx) => {
    await tx.adLead.update({
      where: { id: leadId },
      data: { status: next!, rejectReason: next === 'PROVIDER_REFUSED' ? 'Provayder rad etdi (chek)' : next === 'QUALIFIED' ? null : lead.rejectReason, firstActionAt: lead.firstActionAt || new Date() },
    });
    await logStatus(tx, leadId, lead.status, next!, null, auto ? 'Avtomatik: chek holati' : "Avtomatik: chek o'chirildi");
  });
}

/** Tashqaridan (chek tahriri) chaqirish uchun */
export async function refreshLeadStatusById(leadId: string) {
  await refreshLeadStatus(leadId).catch(() => undefined);
}

/**
 * Chekni lidga bog'lash. leadId berilsa — o'sha lid (bo'sh bo'lishi shart); berilmasa — telefon bo'yicha avtomatik
 * (manba "o'z mijozi/tavsiya/boshqa" deb tanlangan chek avtomatik bog'lanmaydi). Xato tashlamaydi (chek saqlanishini to'xtatmaydi).
 */
export async function linkDealToLead(dealId: string, explicitLeadId?: string | null): Promise<string | null> {
  try {
    const deal = await prisma.deal.findUnique({ where: { id: dealId }, select: { id: true, leadId: true, clientSource: true, customerPhone1: true, customerPhone2: true, date: true } });
    if (!deal) return null;
    if (deal.leadId) {
      await refreshLeadStatus(deal.leadId);
      return deal.leadId;
    }
    let leadId: string | null = null;
    if (explicitLeadId) {
      leadId = explicitLeadId;
    } else {
      if (deal.clientSource && deal.clientSource !== 'META') return null;
      const settings = await getMetaSettings();
      const phones = [deal.customerPhone1, deal.customerPhone2].map((p) => normalizeLeadPhone(p)).filter(Boolean) as string[];
      if (!phones.length) return null;
      const since = new Date(deal.date.getTime() - (settings.linkWindowDays + 1) * 86400_000);
      const candidates = await prisma.adLead.findMany({ where: { phone: { in: phones }, deal: null, leadAt: { gte: since } }, select: { id: true, phone: true, leadAt: true } });
      leadId = pickLeadForDeal(candidates, { phones, date: deal.date }, settings.linkWindowDays);
    }
    if (!leadId) return null;
    await prisma.deal.update({ where: { id: dealId }, data: { leadId, clientSource: 'META' } });
    await refreshLeadStatus(leadId);
    return leadId;
  } catch (e: any) {
    console.warn('linkDealToLead xatosi:', e?.message || e);
    return null;
  }
}

/** Chek formasi uchun tekshiruv: lid bormi va bo'shmi (yoki shu chekniki) */
export async function leadLinkProblem(leadId: string, dealId?: string | null): Promise<string | null> {
  const lead = await prisma.adLead.findUnique({ where: { id: leadId }, include: { deal: { select: { id: true, dealNumber: true } } } });
  if (!lead) return 'Lid topilmadi';
  if (lead.deal && lead.deal.id !== dealId) return `Bu lid allaqachon №${lead.deal.dealNumber} chekka bog'langan`;
  return null;
}

/** Kechki/soatlik: oxirgi N kundagi bog'lanmagan cheklarni lidlarga bog'lash + lid holatlarini yangilash */
export async function relinkRecent(): Promise<{ linked: number; refreshed: number }> {
  const settings = await getMetaSettings();
  const since = new Date(Date.now() - (settings.linkWindowDays + 1) * 86400_000);
  const leadCount = await prisma.adLead.count({ where: { leadAt: { gte: since } } });
  let linked = 0;
  if (leadCount) {
    const deals = await prisma.deal.findMany({
      where: { leadId: null, date: { gte: since }, OR: [{ clientSource: null }, { clientSource: 'META' }], AND: [{ OR: [{ customerPhone1: { not: null } }, { customerPhone2: { not: null } }] }] },
      select: { id: true },
      orderBy: { date: 'asc' },
    });
    for (const d of deals) if (await linkDealToLead(d.id)) linked++;
  }
  const leads = await prisma.adLead.findMany({
    where: { OR: [{ deal: { isNot: null } }, { status: { in: ['DEAL_CREATED', 'SUCCESS', 'PROVIDER_REFUSED'] } }], leadAt: { gte: new Date(Date.now() - 120 * 86400_000) } },
    select: { id: true },
  });
  for (const l of leads) await refreshLeadStatus(l.id);
  return { linked, refreshed: leads.length };
}

// ─────────────────────────── Sinxronlash ───────────────────────────
export interface SyncResult {
  ok: boolean;
  error?: string;
  accounts: { adAccountId: string; ok: boolean; ads?: number; rows?: number; leads?: number; error?: string }[];
  bound?: number;
  linked?: number;
}

async function syncAccount(acc: { id: string; adAccountId: string; pageId: string | null; currency: string }, days: number, withLeads: boolean) {
  const info = await fetchAccountInfo(acc.adAccountId).catch(() => null);
  const currency = String(info?.currency || acc.currency || 'USD').toUpperCase();
  // Tuzilma
  const ads = await fetchAds(acc.adAccountId);
  for (const a of ads) {
    const camp = a.campaign || {};
    if (camp.id) {
      await prisma.metaCampaign.upsert({
        where: { campaignId: String(camp.id) },
        create: { campaignId: String(camp.id), accountId: acc.adAccountId, name: String(camp.name || camp.id), status: camp.effective_status || null, dailyBudget: camp.daily_budget ? Number(camp.daily_budget) / 100 : null },
        update: { name: String(camp.name || camp.id), status: camp.effective_status || null, dailyBudget: camp.daily_budget ? Number(camp.daily_budget) / 100 : null },
      });
    }
    const base = {
      accountId: acc.adAccountId,
      campaignId: String(camp.id || ''),
      campaignName: camp.name || null,
      adsetId: a.adset?.id ? String(a.adset.id) : null,
      adsetName: a.adset?.name || null,
      name: String(a.name || a.id),
      status: a.effective_status || null,
      dailyBudget: a.adset?.daily_budget ? Number(a.adset.daily_budget) / 100 : null,
    };
    await prisma.metaAd.upsert({ where: { adId: String(a.id) }, create: { adId: String(a.id), ...base }, update: base });
  }
  // Insights: oxirgi `days` kun (Meta orqaga yozadi — har safar ustidan yoziladi)
  const today = tashkentYmd(new Date());
  const since = addDaysYmd(today, -(days - 1));
  const rows = await fetchInsights(acc.adAccountId, since, today);
  const ymds = new Set<string>();
  for (const r of rows) {
    const ymd = String(r.date_start || '').slice(0, 10);
    const adId = String(r.ad_id || '');
    if (!ymd || !adId) continue;
    ymds.add(ymd);
    const data = {
      accountId: acc.adAccountId,
      campaignId: r.campaign_id ? String(r.campaign_id) : null,
      currency: String(r.account_currency || currency).toUpperCase(),
      spend: Number(r.spend) || 0,
      impressions: Math.round(Number(r.impressions) || 0),
      reach: Math.round(Number(r.reach) || 0),
      frequency: Number(r.frequency) || 0,
      clicks: Math.round(Number(r.clicks) || 0),
      linkClicks: Math.round(Number(r.inline_link_clicks) || 0),
      metaLeads: metaLeadCount(r.actions),
    };
    await prisma.metaInsightDaily.upsert({ where: { ymd_adId: { ymd, adId } }, create: { ymd, adId, ...data }, update: data });
    // Tuzilmada yo'q reklama — nomlari insights'dan olinadi (agent nom bo'yicha bog'lanishi uchun).
    // Tuzilmadan kelgan nomlarning ustidan yozilmaydi: faqat bo'sh yoki "Reklama <id>" to'ldirgich bo'lsa.
    const names = {
      name: r.ad_name ? String(r.ad_name) : `Reklama ${adId}`,
      adsetId: r.adset_id ? String(r.adset_id) : null,
      adsetName: r.adset_name ? String(r.adset_name) : null,
      campaignName: r.campaign_name ? String(r.campaign_name) : null,
    };
    if (data.campaignId && names.campaignName) {
      // Arxivdagi kampaniya tuzilmada kelmagan bo'lsa — faqat yaratiladi (mavjudiga tegilmaydi)
      await prisma.metaCampaign.upsert({
        where: { campaignId: data.campaignId },
        create: { campaignId: data.campaignId, accountId: acc.adAccountId, name: names.campaignName },
        update: {},
      });
    }
    const existing = await prisma.metaAd.findUnique({ where: { adId }, select: { name: true, campaignName: true } });
    if (!existing) {
      await prisma.metaAd.create({ data: { adId, accountId: acc.adAccountId, campaignId: data.campaignId || '', ...names } });
    } else if (existing.name === `Reklama ${adId}` || !existing.campaignName) {
      await prisma.metaAd.update({
        where: { adId },
        data: {
          name: existing.name === `Reklama ${adId}` ? names.name : undefined,
          adsetId: names.adsetId || undefined,
          adsetName: names.adsetName || undefined,
          campaignName: existing.campaignName ? undefined : names.campaignName,
          campaignId: data.campaignId || undefined,
        },
      });
    }
  }
  await ensureFxRates(currency, [...ymds]);
  // Kechki solishtiruv: formadagi lidlar (webhook o'tkazib yuborganlari)
  let leads = 0;
  if (withLeads && acc.pageId) {
    const sinceUnix = Math.floor((Date.now() - days * 86400_000) / 1000);
    const list = await fetchPageLeads(acc.pageId, sinceUnix);
    for (const l of list) if ((await ingestMetaLead(l)).created) leads++;
  }
  await prisma.metaAccount.update({ where: { id: acc.id }, data: { currency, name: info?.name ? String(info.name) : undefined } });
  return { ads: ads.length, rows: rows.length, leads };
}

/** To'liq sinxronlash. full: 30 kun + formalar solishtiruvi; aks holda 3 kun */
export async function runMetaSync(opts: { full?: boolean } = {}): Promise<SyncResult> {
  await loadMetaSecrets();
  if (!metaToken()) return { ok: false, error: 'NO_TOKEN', accounts: [] };
  const accounts = await prisma.metaAccount.findMany({ where: { isActive: true } });
  const result: SyncResult = { ok: true, accounts: [] };
  for (const acc of accounts) {
    await prisma.metaAccount.update({ where: { id: acc.id }, data: { lastSyncAt: new Date() } });
    try {
      const r = await syncAccount(acc, opts.full ? 30 : 3, !!opts.full);
      await prisma.metaAccount.update({ where: { id: acc.id }, data: { lastSyncOkAt: new Date(), lastSyncError: null } });
      result.accounts.push({ adAccountId: acc.adAccountId, ok: true, ...r });
    } catch (e: any) {
      const msg = String(e?.message || e).slice(0, 500);
      result.ok = false;
      result.accounts.push({ adAccountId: acc.adAccountId, ok: false, error: msg });
      // Bir xil xato qayta-qayta xabar bo'lib ketmasin
      if (acc.lastSyncError !== msg) {
        await notifyAdmins({ title: `Meta Ads: ${acc.name} yangilanmadi`, lines: [msg, `Oxirgi muvaffaqiyatli: ${acc.lastSyncOkAt ? formatTashkentDateTime(acc.lastSyncOkAt) : "yo'q"}`, "Eski kunlar ma'lumoti o'chirilmadi."] });
      }
      await prisma.metaAccount.update({ where: { id: acc.id }, data: { lastSyncError: msg } });
    }
  }
  const b = await bindAdsByName();
  result.bound = b.bound;
  // Yangi agentsiz reklama → ogohlantirish (har reklamaga bir marta)
  const fresh = await prisma.metaAd.findMany({ where: { agentId: null, alertedAt: null, adId: { in: b.unbound.map((u) => u.adId) } } });
  if (fresh.length) {
    await notifyAdmins({ title: `${fresh.length} ta reklama agentsiz`, lines: [...fresh.slice(0, 15).map((a) => `• ${a.name}`), 'Target → Sozlamalar → Reklama → agent'] });
    await prisma.metaAd.updateMany({ where: { adId: { in: fresh.map((a) => a.adId) } }, data: { alertedAt: new Date() } });
  }
  result.linked = (await relinkRecent()).linked;
  await sendConversions().catch((e) => console.warn('CAPI xatosi:', e?.message || e));
  return result;
}

let running: Promise<unknown> | null = null;
/**
 * Hisobot ochilganda chaqiriladi: oxirgi yangilanishdan 60 daqiqa o'tgan bo'lsa — 3 kunlik, kuniga bir marta — 30 kunlik
 * (kechki to'liq pass), ertalab — ogohlantirishlar va token muddati. Tokensiz faqat lid↔chek bog'lash ishlaydi.
 */
export async function maybeRunMetaSync(): Promise<void> {
  if (running) return void (await running.catch(() => undefined));
  const job = (async () => {
    const now = new Date();
    const clock = tashkentClock(now);
    const last = Number(await getFlag('meta.last_sync_ms')) || 0;
    const fullYmd = await getFlag('meta.last_full_ymd');
    await loadMetaSecrets();
    if (metaToken()) {
      const needFull = fullYmd !== clock.ymd;
      if (needFull || now.getTime() - last > 60 * 60_000) {
        await setFlag('meta.last_sync_ms', String(now.getTime()));
        if (needFull) await setFlag('meta.last_full_ymd', clock.ymd);
        await runMetaSync({ full: needFull });
      }
      if ((await getFlag('meta.token_check_ymd')) !== clock.ymd) {
        await setFlag('meta.token_check_ymd', clock.ymd);
        await checkTokenExpiry().catch(() => undefined);
      }
    } else if (now.getTime() - last > 30 * 60_000) {
      await setFlag('meta.last_sync_ms', String(now.getTime()));
      await relinkRecent();
    }
    // Avtotestda haqiqiy Telegram xabari yuborilmasin
    if (!process.env.VITEST && clock.minutes >= 9 * 60 && (await getFlag('meta.alerts_ymd')) !== clock.ymd) {
      await setFlag('meta.alerts_ymd', clock.ymd);
      await sendDailyAlerts().catch((e) => console.warn('Meta ogohlantirish xatosi:', e?.message || e));
    }
  })();
  running = job;
  try {
    await job;
  } catch (e: any) {
    console.warn('maybeRunMetaSync xatosi:', e?.message || e);
  } finally {
    running = null;
  }
}

/** Token muddati: 7 kundan kam qolsa — adminga */
export async function checkTokenExpiry() {
  const r = await debugToken();
  await setFlag('meta.token_expires_at', r.expiresAt ? r.expiresAt.toISOString() : 'never');
  await setFlag('meta.token_valid', r.isValid ? '1' : '0');
  if (!r.isValid) {
    await notifyAdmins({ title: 'Meta tokeni yaroqsiz', lines: ['Business Manager’da yangi system user tokeni oling va Vercel → server → META_ACCESS_TOKEN ga yozing.'] });
  } else if (r.expiresAt && r.expiresAt.getTime() - Date.now() < 7 * 86400_000) {
    await notifyAdmins({ title: 'Meta tokeni muddati tugayapti', lines: [`Tugash sanasi: ${formatTashkentDateTime(r.expiresAt)}`, 'Yangi token oling va Vercel’ga yozing.'] });
  }
  return r;
}

// ─────────────────────────── Conversions API ───────────────────────────
/** Bog'langan lidlar bo'yicha "approved" va "sold" hodisalarini Meta'ga yuboradi (har biri bir marta) */
export async function sendConversions(): Promise<{ sent: number }> {
  const settings = await getMetaSettings();
  await loadMetaSecrets();
  if (!settings.pixelId || !metaToken()) return { sent: 0 };
  const since = new Date(Date.now() - 60 * 86400_000);
  const leads = await prisma.adLead.findMany({
    where: { leadAt: { gte: since }, deal: { isNot: null }, OR: [{ capiApprovedAt: null }, { capiSoldAt: null }] },
    include: { deal: { select: { ...dealForStatus, approvedAt: true, updatedAt: true, profit: true } } },
    take: 200,
  });
  let sent = 0;
  for (const l of leads) {
    const d: any = l.deal;
    if (!d) continue;
    const { isAdSuccessDeal } = await import('./calculation.service');
    if (d.approvalStatus === 'APPROVED' && !l.capiApprovedAt) {
      await sendConversionEvent(settings.pixelId, { eventName: 'ApprovedApplication', eventTime: d.approvedAt || new Date(), metaLeadId: l.metaLeadId, phone: l.phone });
      await prisma.adLead.update({ where: { id: l.id }, data: { capiApprovedAt: new Date() } });
      sent++;
    }
    if (isAdSuccessDeal(flatDeal(d)!) && !l.capiSoldAt) {
      await sendConversionEvent(settings.pixelId, { eventName: 'Purchase', eventTime: d.updatedAt || new Date(), metaLeadId: l.metaLeadId, phone: l.phone, value: Number(d.profit) || 0 });
      await prisma.adLead.update({ where: { id: l.id }, data: { capiSoldAt: new Date() } });
      sent++;
    }
  }
  return { sent };
}

// ─────────────────────────── Ertalabki ogohlantirishlar ───────────────────────────
export async function sendDailyAlerts(): Promise<{ lines: number }> {
  const settings = await getMetaSettings();
  const { agency, agents } = await loadMetaAgents(settings);
  const nameOf = new Map(agents.map((a) => [a.id, a.name]));
  const today = tashkentYmd(new Date());
  const lines: string[] = [];

  // 1) CPL 3 kun ketma-ket chegaradan yuqori
  if (settings.cplThresholdUzs > 0) {
    const { buildAdReport } = await import('./metaReport.service');
    const daily: Record<string, (number | null)[]> = {};
    for (let i = 3; i >= 1; i--) {
      const ymd = addDaysYmd(today, -i);
      const rep = await buildAdReport({ from: ymd, to: ymd, mode: 'lead' }, { all: true, pii: false, manage: false }, { skipSync: true });
      for (const a of agents) (daily[a.id] = daily[a.id] || []).push(rep.rows.find((r) => r.agentId === a.id)?.metrics.cpl ?? null);
    }
    for (const a of agents) if (lastDaysAbove(daily[a.id] || [], settings.cplThresholdUzs, 3)) lines.push(`• ${a.name}: lid narxi 3 kun ketma-ket ${settings.cplThresholdUzs.toLocaleString('ru-RU')} so'mdan qimmat`);
  }

  // 2) 2 kun xarajat bor, lid yo'q
  const d2 = addDaysYmd(today, -2);
  const spendRows = await prisma.metaInsightDaily.groupBy({ by: ['adId'], where: { ymd: { gte: d2, lt: today } }, _sum: { spend: true, metaLeads: true } });
  const noLead = spendRows.filter((r) => Number(r._sum.spend) > 0 && !(Number(r._sum.metaLeads) > 0));
  if (noLead.length) {
    const own = await prisma.adLead.groupBy({ by: ['adId'], where: { adId: { in: noLead.map((r) => r.adId) }, leadAt: { gte: new Date(`${d2}T00:00:00+05:00`) } }, _count: { _all: true } });
    const has = new Set(own.map((o) => o.adId));
    const ads = await prisma.metaAd.findMany({ where: { adId: { in: noLead.filter((r) => !has.has(r.adId)).map((r) => r.adId) } } });
    for (const a of ads.slice(0, 15)) lines.push(`• Reklama "${a.name}" (${a.agentId ? nameOf.get(a.agentId) : 'agentsiz'}): 2 kun pul ketdi, lid yo'q`);
  }

  // 3) 24 soatdan beri holatsiz lidlar — agentning o'ziga ham
  const stale = await prisma.adLead.findMany({ where: { status: 'NEW', firstActionAt: null, leadAt: { lt: new Date(Date.now() - 24 * 3600_000), gte: new Date(Date.now() - 30 * 86400_000) } }, select: { agentId: true } });
  const byAgent = new Map<string, number>();
  for (const s of stale) byAgent.set(s.agentId || '', (byAgent.get(s.agentId || '') || 0) + 1);
  for (const [agentId, n] of byAgent) {
    lines.push(`• ${agentId ? nameOf.get(agentId) || 'Agent' : 'Agentsiz'}: ${n} ta lid 24 soatdan beri holatsiz`);
    if (agentId) {
      const u = await prisma.user.findFirst({ where: { agentId, isActive: true }, select: { id: true } });
      if (u) await notifyUser(u.id, { title: 'Lidlar kutmoqda', lines: [`${n} ta lidingiz 24 soatdan beri holatsiz.`, 'Target → Lidlar'], type: 'meta_lead' });
    }
  }

  // 4) Agentsiz reklamalar (oxirgi 7 kunda xarajati bor)
  const unbound = await prisma.metaAd.findMany({ where: { agentId: null } });
  if (unbound.length) {
    const spent = await prisma.metaInsightDaily.groupBy({ by: ['adId'], where: { adId: { in: unbound.map((a) => a.adId) }, ymd: { gte: addDaysYmd(today, -7) } }, _sum: { spend: true } });
    const n = spent.filter((s) => Number(s._sum.spend) > 0).length;
    if (n) lines.push(`• ${n} ta reklama agentga bog'lanmagan (Target → Sozlamalar)`);
  }

  if (!lines.length) return { lines: 0 };
  const notice = { title: 'Meta reklama: ertalabki xulosa', lines };
  await notifyAdmins(notice);
  if (agency) {
    const heads = await prisma.user.findMany({ where: { role: 'AGENT', agencyId: agency.id, isActive: true }, select: { id: true } });
    for (const h of heads) await notifyUser(h.id, { ...notice, type: 'meta_alert' });
  }
  return { lines: lines.length };
}
