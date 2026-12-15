import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Download } from 'lucide-react';
import { Button, cn } from '../ui';
import { formatMoney, formatNumber } from '../../utils/format';

// Target (Meta Ads) bo'limi — umumiy turlar, yuklash va formatlash yordamchilari.
// Server: server/src/routes/meta.routes.ts, hisobot: services/metaReport.service.ts

export type T = (key: string, vars?: Record<string, string | number>) => string;
export type Params = Record<string, string | number | undefined>;

export interface TargetScope {
  all: boolean;
  manage: boolean;
  pii: boolean;
  ownAgentId: string | null;
  canEdit: boolean;
  isHead: boolean;
}
export interface TargetOptions {
  agents: { id: string; name: string; isActive: boolean }[];
  campaigns: { campaignId: string; name: string }[];
  ads: { adId: string; name: string; agentId: string | null }[];
  statuses: string[];
  scope: TargetScope;
}

export interface AdCounts {
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  metaLeads?: number;
  leads: number;
  qualified: number;
  applications: number;
  approved: number;
  success: number;
  profitReceived: number;
  withdrawn: number;
  profit: number;
  agentShare: number;
  opOrders?: number;
  opSuccess?: number;
  opSuccessSum?: number;
}
export interface AdMetrics {
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  cpl: number | null;
  costPerMetaLead?: number | null;
  opConv?: number | null;
  costPerOpOrder?: number | null;
  costPerOpSuccess?: number | null;
  costPerApplication: number | null;
  costPerApproved: number | null;
  cac: number | null;
  convClickLead: number | null;
  convLeadApplication: number | null;
  approvalRate: number | null;
  convLeadClient: number | null;
  avgLimit: number | null;
  profitAfterAds: number;
  romi: number | null;
  profitPerSum: number | null;
  maxCac: number | null;
}
export interface AgentRow {
  agentId: string | null;
  agentName: string;
  spendCur: Record<string, number>;
  counts: AdCounts;
  crossDeals: number;
  avgResponseHours: number | null;
  metrics: AdMetrics;
}
export interface DailyPoint {
  ymd: string;
  spend: number;
  leads: number;
  success: number;
}
export interface AdRow {
  adId: string;
  name: string;
  adsetName: string | null;
  campaignId: string | null;
  campaignName: string | null;
  status: string | null;
  agentId: string | null;
  agentName: string | null;
  bindMode: string;
  spend: number;
  spendCur: Record<string, number>;
  impressions: number;
  clicks: number;
  metaLeads: number;
  leads: number;
  applications: number;
  approved: number;
  success: number;
  profit: number;
  cpl: number | null;
  cac: number | null;
  romi: number | null;
  flag: 'CAC_HIGH' | 'NO_AGENT' | 'NO_RESULT' | null;
}
export interface LeadView {
  id: string;
  leadNumber: number;
  source: string;
  channel: string | null;
  adId: string | null;
  adName?: string;
  campaignId: string | null;
  agentId: string | null;
  agentName?: string;
  fullName: string | null;
  phone: string | null;
  leadAt: string;
  leadAtLabel: string;
  status: string;
  rejectReason: string | null;
  note: string | null;
  duplicateOfId: string | null;
  firstActionAt: string | null;
  deal: { id: string; dealNumber: number; agentName: string | null } | null;
  crossAgent: string | null;
}

/** Lid holatlari va ularning rangi */
export const LEAD_STATUSES = ['NEW', 'NO_ANSWER', 'QUALIFIED', 'CLIENT_REFUSED', 'PROVIDER_REFUSED', 'DUPLICATE', 'DEAL_CREATED', 'SUCCESS'] as const;
/** Qo'lda qo'yiladigan holatlar (qolganlarini sayt o'zi qo'yadi) */
export const MANUAL_STATUSES = ['NEW', 'NO_ANSWER', 'QUALIFIED', 'CLIENT_REFUSED', 'DUPLICATE'] as const;
export const LEAD_CHANNELS = ['Instagram', 'Telegram', 'WhatsApp', "Qo'ng'iroq", 'Boshqa'];

export function statusTone(s: string): 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'violet' {
  switch (s) {
    case 'NEW':
      return 'info';
    case 'NO_ANSWER':
      return 'warning';
    case 'QUALIFIED':
      return 'brand';
    case 'CLIENT_REFUSED':
    case 'PROVIDER_REFUSED':
      return 'danger';
    case 'DUPLICATE':
      return 'neutral';
    case 'DEAL_CREATED':
      return 'violet';
    case 'SUCCESS':
      return 'success';
    default:
      return 'neutral';
  }
}

/** Server xato matni (yoki umumiy matn) */
export function apiErr(e: any, fallback: string): string {
  return e?.response?.data?.error || fallback;
}

/** GET /api/meta/<path> — params o'zgarsa qayta yuklaydi */
export function useMeta<D>(path: string | null, params: Params, t: T) {
  const [data, setData] = useState<D | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(params);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setLoading(true);
    setError('');
    axios
      .get(`/api/meta/${path}`, { params: JSON.parse(key) })
      .then((r) => alive && setData(r.data))
      .catch((e) => {
        if (!alive) return;
        setData(null);
        setError(apiErr(e, t('target.load_error')));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [path, key, t, tick]);
  const reload = useCallback(() => setTick((x) => x + 1), []);
  return { data, loading, error, reload };
}

/** Excel: avtorizatsiya sarlavhasi bilan blob qilib olinadi */
export const ExcelButton: React.FC<{ path: string; params: Params; t: T; name: string }> = ({ path, params, t, name }) => {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await axios.get(`/api/meta/${path}`, { params: { ...params, format: 'xlsx' }, responseType: 'blob' });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name}-${[params.from, params.to].filter(Boolean).join('_') || 'all'}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-2">
      {failed && <span className="text-xs text-danger">{t('target.excel_error')}</span>}
      <Button variant="secondary" size="sm" onClick={run} loading={busy} leftIcon={<Download className="h-4 w-4" />}>
        Excel
      </Button>
    </div>
  );
};

export const ErrorLine: React.FC<{ text: string }> = ({ text }) =>
  text ? (
    <p role="alert" className="mb-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
      {text}
    </p>
  ) : null;

export const Notice: React.FC<{ tone?: 'warning' | 'info' | 'danger'; children: React.ReactNode }> = ({ tone = 'warning', children }) => (
  <div
    className={cn(
      'mb-3 rounded-control px-4 py-2.5 text-sm',
      tone === 'warning' && 'bg-warning-soft text-warning',
      tone === 'info' && 'bg-info-soft text-info',
      tone === 'danger' && 'bg-danger-soft text-danger'
    )}
  >
    {children}
  </div>
);

// ── Formatlash (null → "—") ──
export const dash = '—';
export const fmtMoney = (v: number | null | undefined) => (v == null ? dash : formatMoney(v));
export const fmtNum = (v: number | null | undefined) => (v == null ? dash : formatNumber(v));
export const fmtPct = (v: number | null | undefined) => (v == null ? dash : `${v.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`);
export const fmtUsd = (cur: Record<string, number> | undefined) => {
  const v = cur?.USD;
  if (v == null) return dash;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
export const fmtHours = (v: number | null | undefined) => (v == null ? dash : `${v.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}`);
export const romiTone = (v: number | null | undefined) => (v == null ? '' : v >= 0 ? 'text-success' : 'text-danger');
