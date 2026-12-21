/**
 * Meta Graph API mijozi (TZ Meta Ads, 15.12.2026). Faqat serverda ishlaydi.
 * Token: env META_ACCESS_TOKEN YOKI admin Target → Sozlamalarda kiritgan qiymat (bazada AES-256-GCM bilan SHIFRLANGAN,
 * kalit JWT_SECRET dan; ekranga faqat oxirgi 4 belgi chiqadi). Env bo'lsa — env ustun. Kodda va logda YO'Q.
 * Graph API versiyasi: AppSetting "meta.graph_version" (kodni o'zgartirmasdan yangilanadi).
 */
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { META_DEFAULTS } from './calculation.service';
import { getJwtSecret } from '../lib/security';

export class MetaApiError extends Error {
  constructor(message: string, public code: string, public status?: number) {
    super(message);
  }
}

// ── Shifrlangan sirlar (admin saytdan kiritadi) ──
export const META_SECRET_KINDS = ['access_token', 'app_secret', 'verify_token'] as const;
export type MetaSecretKind = (typeof META_SECRET_KINDS)[number];
const SECRET_PREFIX = 'meta_secret.';
const ENV_OF: Record<MetaSecretKind, string> = { access_token: 'META_ACCESS_TOKEN', app_secret: 'META_APP_SECRET', verify_token: 'META_VERIFY_TOKEN' };

function secretKey(): Buffer {
  return crypto.createHash('sha256').update('meta-secrets:' + getJwtSecret()).digest();
}
export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}
export function decryptSecret(stored: string): string | null {
  try {
    const [v, iv, tag, data] = stored.split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

let secretCache: { at: number; values: Partial<Record<MetaSecretKind, string>> } | null = null;
/** Bazadagi shifrlangan sirlarni xotiraga yuklaydi (60 s kesh). Sinxron o'quvchilardan oldin chaqiriladi. */
export async function loadMetaSecrets(force = false): Promise<void> {
  if (!force && secretCache && Date.now() - secretCache.at < 60_000) return;
  const rows = await prisma.appSetting.findMany({ where: { key: { startsWith: SECRET_PREFIX } } }).catch(() => []);
  const values: Partial<Record<MetaSecretKind, string>> = {};
  for (const r of rows) {
    const kind = r.key.slice(SECRET_PREFIX.length) as MetaSecretKind;
    if (!META_SECRET_KINDS.includes(kind)) continue;
    const v = decryptSecret(r.value);
    if (v) values[kind] = v;
  }
  secretCache = { at: Date.now(), values };
}
/** Admin saqlaydi (bo'sh — o'chiradi). Qiymat jurnalga YOZILMAYDI. */
export async function saveMetaSecret(kind: MetaSecretKind, value: string | null): Promise<void> {
  const key = SECRET_PREFIX + kind;
  const v = (value || '').trim();
  if (!v) await prisma.appSetting.deleteMany({ where: { key } });
  else await prisma.appSetting.upsert({ where: { key }, create: { key, value: encryptSecret(v) }, update: { value: encryptSecret(v) } });
  await loadMetaSecrets(true);
}
/** Qiymat qayerdan: env (Vercel), saytdan kiritilgan yoki yo'q */
export function metaSecretSource(kind: MetaSecretKind): 'ENV' | 'SITE' | null {
  const e = process.env[ENV_OF[kind]];
  if (e && e.trim()) return 'ENV';
  return secretCache?.values[kind] ? 'SITE' : null;
}
export function metaSecret(kind: MetaSecretKind): string | null {
  const e = process.env[ENV_OF[kind]];
  if (e && e.trim()) return e.trim();
  return secretCache?.values[kind] || null;
}

export function metaToken(): string | null {
  return metaSecret('access_token');
}

/** Admin ekrani uchun: faqat oxirgi 4 belgi */
export function maskedToken(kind: MetaSecretKind = 'access_token'): string | null {
  const t = metaSecret(kind);
  return t ? `••••${t.slice(-4)}` : null;
}

let versionCache: { v: string; at: number } | null = null;
export async function graphVersion(): Promise<string> {
  if (versionCache && Date.now() - versionCache.at < 60_000) return versionCache.v;
  const row = await prisma.appSetting.findUnique({ where: { key: 'meta.graph_version' } }).catch(() => null);
  const v = (row?.value || process.env.META_GRAPH_VERSION || META_DEFAULTS.graphVersion).trim();
  versionCache = { v, at: Date.now() };
  return v;
}
export function resetGraphVersionCache() {
  versionCache = null;
}

/** Xato matnidan tokenni olib tashlaydi (logga/bazaga token tushmasin) */
function scrub(s: string): string {
  const t = metaToken();
  let out = s;
  if (t) out = out.split(t).join('***');
  return out.replace(/access_token=[^&\s"]+/g, 'access_token=***');
}

type FetchLike = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json: () => Promise<any> }>;
let fetchImpl: FetchLike = (url, init) => (globalThis as any).fetch(url, init);
/** Testlar uchun */
export function setMetaFetch(f: FetchLike | null) {
  fetchImpl = f || ((url, init) => (globalThis as any).fetch(url, init));
}

async function call(pathOrUrl: string, params: Record<string, string> = {}, init?: { method?: string; body?: any; token?: string }) {
  await loadMetaSecrets();
  const token = init?.token || metaToken();
  if (!token) throw new MetaApiError('META_ACCESS_TOKEN sozlanmagan', 'NO_TOKEN');
  let url: string;
  if (/^https?:\/\//.test(pathOrUrl)) url = pathOrUrl;
  else {
    const qs = new URLSearchParams({ ...params, access_token: token });
    url = `https://graph.facebook.com/${await graphVersion()}/${pathOrUrl.replace(/^\//, '')}?${qs.toString()}`;
  }
  let res;
  try {
    res = await fetchImpl(url, {
      method: init?.method || 'GET',
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
      body: init?.body ? JSON.stringify(init.body) : undefined,
    });
  } catch (e: any) {
    throw new MetaApiError(scrub(`Meta bilan aloqa yo'q: ${e?.message || e}`), 'NETWORK');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.error) {
    const err = json?.error || {};
    const code = err.code === 190 ? 'TOKEN_INVALID' : err.code === 10 || err.code === 200 || err.code === 100 ? 'PERMISSION' : err.code === 4 || err.code === 17 || err.code === 613 || err.code === 80004 ? 'RATE_LIMIT' : 'API_ERROR';
    throw new MetaApiError(scrub(`Meta API: ${err.message || `HTTP ${res.status}`}`), code, res.status);
  }
  return json;
}

/** Sahifalab hammasini oladi (paging.next) */
async function callAll(path: string, params: Record<string, string>, maxPages = 50): Promise<any[]> {
  const out: any[] = [];
  let page: any = await call(path, params);
  for (let i = 0; i < maxPages; i++) {
    if (Array.isArray(page?.data)) out.push(...page.data);
    const next = page?.paging?.next;
    if (!next) break;
    page = await call(next);
  }
  return out;
}

const actId = (id: string) => (id.startsWith('act_') ? id : `act_${id}`);

/** Meta standart holatda ARXIVLANGAN va O'CHIRILGAN reklamalarni bermaydi, lekin ularning xarajati
 *  insights'da keladi — shuning uchun hamma holatlar aniq so'raladi (aks holda reklama nomsiz/agentsiz qoladi). */
const ALL_AD_STATUSES = [
  'ACTIVE', 'PAUSED', 'DELETED', 'ARCHIVED', 'PENDING_REVIEW', 'DISAPPROVED', 'PREAPPROVED',
  'PENDING_BILLING_INFO', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'IN_PROCESS', 'WITH_ISSUES',
];

/** Kabinet tuzilmasi: reklamalar + guruh + kampaniya (hamma holatlar, arxiv va o'chirilganlar bilan) */
export async function fetchAds(adAccountId: string) {
  return callAll(`${actId(adAccountId)}/ads`, {
    fields: 'id,name,effective_status,adset{id,name,daily_budget},campaign{id,name,effective_status,daily_budget}',
    filtering: JSON.stringify([{ field: 'effective_status', operator: 'IN', value: ALL_AD_STATUSES }]),
    limit: '500',
  });
}

/** Insights: level=ad, kunma-kun */
export async function fetchInsights(adAccountId: string, sinceYmd: string, untilYmd: string) {
  return callAll(`${actId(adAccountId)}/insights`, {
    level: 'ad',
    time_increment: '1',
    time_range: JSON.stringify({ since: sinceYmd, until: untilYmd }),
    fields: 'ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,reach,frequency,clicks,inline_link_clicks,actions,account_currency',
    limit: '500',
  });
}

/** Kabinet valyutasi va nomi */
export async function fetchAccountInfo(adAccountId: string) {
  return call(actId(adAccountId), { fields: 'name,currency,account_status' });
}

const LEAD_FIELDS = 'id,created_time,ad_id,adset_id,campaign_id,form_id,field_data';

/** Bitta lid (webhook leadgen_id bo'yicha) */
export async function fetchLead(leadgenId: string, pageToken?: string) {
  return call(leadgenId, { fields: LEAD_FIELDS }, pageToken ? { token: pageToken } : undefined);
}

/** Sahifa tokeni (system user tokeni orqali). Bo'lmasa null — asosiy token ishlatiladi */
export async function fetchPageToken(pageId: string): Promise<string | null> {
  try {
    const r = await call(pageId, { fields: 'access_token' });
    return r?.access_token || null;
  } catch {
    return null;
  }
}

/** Kechki solishtiruv: sahifa formalaridagi lidlar (sinceUnix dan keyingilari) */
export async function fetchPageLeads(pageId: string, sinceUnix: number) {
  const token = (await fetchPageToken(pageId)) || undefined;
  const forms = await (async () => {
    const out: any[] = [];
    let page: any = await call(`${pageId}/leadgen_forms`, { fields: 'id,name', limit: '100' }, token ? { token } : undefined);
    for (let i = 0; i < 20; i++) {
      if (Array.isArray(page?.data)) out.push(...page.data);
      if (!page?.paging?.next) break;
      page = await call(page.paging.next);
    }
    return out;
  })();
  const leads: any[] = [];
  for (const f of forms) {
    let page: any = await call(
      `${f.id}/leads`,
      { fields: LEAD_FIELDS, limit: '500', filtering: JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: sinceUnix }]) },
      token ? { token } : undefined
    );
    for (let i = 0; i < 50; i++) {
      if (Array.isArray(page?.data)) leads.push(...page.data);
      if (!page?.paging?.next) break;
      page = await call(page.paging.next);
    }
  }
  return leads;
}

/** Token muddati: expiresAt null — muddatsiz; isValid */
export async function debugToken(): Promise<{ isValid: boolean; expiresAt: Date | null }> {
  const t = metaToken();
  if (!t) throw new MetaApiError('META_ACCESS_TOKEN sozlanmagan', 'NO_TOKEN');
  const r = await call('debug_token', { input_token: t });
  const d = r?.data || {};
  const exp = Number(d.expires_at) || 0;
  return { isValid: !!d.is_valid, expiresAt: exp > 0 ? new Date(exp * 1000) : null };
}

/** Conversions API: CRM bosqichi hodisasi (lid tasdiqlandi / sotildi) */
export async function sendConversionEvent(datasetId: string, ev: { eventName: string; eventTime: Date; metaLeadId?: string | null; phone?: string | null; value?: number }) {
  const user_data: Record<string, unknown> = {};
  if (ev.metaLeadId) user_data.lead_id = Number(ev.metaLeadId) || ev.metaLeadId;
  if (ev.phone) user_data.ph = [crypto.createHash('sha256').update(ev.phone).digest('hex')];
  const body = {
    data: [
      {
        event_name: ev.eventName,
        event_time: Math.floor(ev.eventTime.getTime() / 1000),
        action_source: 'system_generated',
        user_data,
        custom_data: { event_source: 'crm', lead_event_source: 'MacMobi ERP', ...(ev.value ? { value: Math.round(ev.value), currency: 'UZS' } : {}) },
      },
    ],
  };
  return call(`${datasetId}/events`, {}, { method: 'POST', body });
}

/** Webhook imzosi (X-Hub-Signature-256 = sha256=HMAC(app secret, raw body)) */
export function verifyWebhookSignature(rawBody: Buffer | undefined, header: string | undefined, secret: string | undefined): boolean {
  if (!rawBody || !header || !secret) return false;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(String(header));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Lid field_data → ism va telefon */
export function parseLeadFields(fieldData: { name?: string; values?: string[] }[] | undefined): { fullName: string | null; phone: string | null } {
  const map = new Map<string, string>();
  for (const f of fieldData || []) if (f?.name) map.set(String(f.name).toLowerCase(), String(f.values?.[0] ?? '').trim());
  const fullName = map.get('full_name') || [map.get('first_name'), map.get('last_name')].filter(Boolean).join(' ') || map.get('name') || null;
  let phone: string | null = null;
  for (const [k, v] of map) if (/phone|telefon|tel|номер/.test(k) && v) { phone = v; break; }
  return { fullName: fullName || null, phone };
}

/** Markaziy bank kursi (1 birlik valyuta = X so'm) */
export async function fetchCbuRate(currency: string, ymd: string): Promise<number | null> {
  try {
    const res = await fetchImpl(`https://cbu.uz/uz/arkhiv-kursov-valyut/json/${encodeURIComponent(currency)}/${ymd}/`);
    if (!res.ok) return null;
    const j = await res.json();
    const r = Array.isArray(j) ? Number(String(j[0]?.Rate || '').replace(',', '.')) : NaN;
    return r > 0 ? r : null;
  } catch {
    return null;
  }
}
