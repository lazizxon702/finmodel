import React, { useState } from 'react';
import axios from 'axios';
import { ArrowLeft, BadgeCheck, Download, HandCoins, RotateCcw, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Button, Card, CardHeader, Modal, StatCard, Textarea } from '../ui';
import { chartColors } from '../dashboard/ChartTooltip';
import { dayLabel, money, num, type T } from '../performance/shared';
import { formatDate } from '../../utils/format';
import { CapProgress, KpiPersonView, STATUS_TONE, type PayrollPerson, type PayrollStatus } from './KpiPersonView';

export interface PayrollMonthData {
  ym: string;
  status: PayrollStatus;
  approvedAt: string | null;
  paidAt: string | null;
  frozen: boolean;
  people: PayrollPerson[];
  totals: { fix: number; bonusRaw: number; bonusCapped: number; penalties: number; adjustments: number; total: number; approved: number; pending: number; rejected: number; errors: number; pendingBonus: number };
  byPriority: { priority: number; label: string; deals: number; bonus: number }[];
  daily: { ymd: string; deals: number; bonus: number }[];
}

const tooltipStyle = { background: 'rgb(var(--bg-elevated, 255 255 255))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 };
const tick = { fontSize: 11, fill: chartColors.tick };

export const PayrollTeam: React.FC<{ data: PayrollMonthData; t: T; isAdmin: boolean; reload: () => void }> = ({ data, t, isAdmin, reload }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState<'approve' | 'paid' | 'reopen' | null>(null);
  const [reason, setReason] = useState('');
  const T0 = data.totals;
  const person = openId ? data.people.find((p) => p.userId === openId) : null;

  const act = async (kind: 'approve' | 'paid' | 'reopen') => {
    setBusy(kind);
    setErr('');
    try {
      await axios.post(`/api/payroll/${data.ym}/${kind}`, kind === 'reopen' ? { reason } : {});
      setConfirm(null);
      setReason('');
      reload();
    } catch (e: any) {
      setErr(e?.response?.data?.error || t('pay.save_error'));
    } finally {
      setBusy('');
    }
  };
  const exportXlsx = async () => {
    setBusy('xlsx');
    try {
      const res = await axios.get('/api/payroll', { params: { month: data.ym, format: 'xlsx' }, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `payroll-${data.ym}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setErr(t('pay.save_error'));
    } finally {
      setBusy('');
    }
  };

  if (person) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />} onClick={() => setOpenId(null)}>
            {t('pay.back')}
          </Button>
          <h2 className="text-lg font-semibold text-fg">{person.fullName}</h2>
        </div>
        <KpiPersonView ym={data.ym} status={data.status} frozen={data.frozen} person={person} t={t} canManage onChanged={reload} />
      </div>
    );
  }

  const chartPeople = data.people.map((p) => ({ name: p.fullName, fix: p.kpi.fix, bonus: Math.max(0, p.kpi.bonusCapped - p.kpi.penalties + p.kpi.adjustments), total: p.kpi.total }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[data.status]} dot>{t(`pay.status_${data.status}`)}</Badge>
        {data.approvedAt && <span className="text-xs text-fg-muted">{t('pay.approved_at', { d: formatDate(data.approvedAt) })}</span>}
        {data.paidAt && <span className="text-xs text-fg-muted">{t('pay.paid_at', { d: formatDate(data.paidAt) })}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" leftIcon={<Download className="h-4 w-4" />} loading={busy === 'xlsx'} onClick={exportXlsx}>
            {t('pay.export')}
          </Button>
          {data.status === 'DRAFT' && (
            <Button size="sm" leftIcon={<BadgeCheck className="h-4 w-4" />} onClick={() => setConfirm('approve')}>
              {t('pay.approve')}
            </Button>
          )}
          {data.status === 'APPROVED' && (
            <Button size="sm" leftIcon={<HandCoins className="h-4 w-4" />} onClick={() => setConfirm('paid')}>
              {t('pay.mark_paid')}
            </Button>
          )}
          {data.status === 'APPROVED' && isAdmin && (
            <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="h-4 w-4" />} onClick={() => setConfirm('reopen')}>
              {t('pay.reopen')}
            </Button>
          )}
        </div>
      </div>
      {err && <p className="rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">{err}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard variant="hero" title={t('pay.team_total')} value={money(T0.total)} hint={t('pay.people_n', { n: data.people.length })} />
        <StatCard title={t('pay.fix')} value={money(T0.fix)} />
        <StatCard title={t('pay.bonus_capped')} value={money(T0.bonusCapped)} tone="success" hint={T0.bonusRaw > T0.bonusCapped ? t('pay.bonus_raw', { v: money(T0.bonusRaw) }) : undefined} />
        <StatCard title={t('pay.penalties')} value={T0.penalties ? `−${money(T0.penalties)}` : money(0)} tone={T0.penalties ? 'danger' : 'neutral'} hint={t('pay.errors_n', { n: T0.errors })} />
        <StatCard title={t('pay.adjustments')} value={`${T0.adjustments < 0 ? '−' : ''}${money(Math.abs(T0.adjustments))}`} />
        <StatCard title={t('pay.deals_title')} value={`${num(T0.approved)} / ${num(T0.pending)} / ${num(T0.rejected)}`} hint={T0.pendingBonus ? t('pay.pending_bonus', { v: money(T0.pendingBonus) }) : t('pay.deals_hint')} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('pay.chart_people')} description={t('pay.chart_people_hint')} />
          {chartPeople.length === 0 ? (
            <p className="py-6 text-center text-sm text-fg-muted">{t('pay.no_deals')}</p>
          ) : (
            <div style={{ height: Math.max(160, chartPeople.length * 44) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartPeople} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} horizontal={false} />
                  <XAxis type="number" tick={tick} stroke={chartColors.grid} tickFormatter={(v) => `${(Number(v) / 1_000_000).toFixed(1)}M`} />
                  <YAxis type="category" dataKey="name" tick={tick} width={90} stroke={chartColors.grid} />
                  <Tooltip
                    cursor={{ fill: chartColors.cursor }}
                    contentStyle={tooltipStyle}
                    formatter={(v: any, n: any) => [money(Number(v)), n === 'fix' ? t('pay.fix') : t('pay.bonus_net')]}
                  />
                  <Bar dataKey="fix" stackId="s" fill={chartColors.grid} maxBarSize={22} />
                  <Bar dataKey="bonus" stackId="s" fill={chartColors.primary} radius={[0, 4, 4, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-2 flex gap-4 text-xs text-fg-muted">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: chartColors.grid }} />{t('pay.fix')}</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: chartColors.primary }} />{t('pay.bonus_net')}</span>
          </div>
        </Card>
        <Card>
          <CardHeader title={t('pay.chart_priority')} description={t('pay.chart_priority_hint')} />
          {data.byPriority.length === 0 ? (
            <p className="py-6 text-center text-sm text-fg-muted">{t('pay.no_deals')}</p>
          ) : (
            <div style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byPriority.map((p) => ({ ...p, name: `${p.priority}. ${p.label}` }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                  <XAxis dataKey="priority" tick={tick} stroke={chartColors.grid} />
                  <YAxis tick={tick} allowDecimals={false} width={32} stroke={chartColors.grid} />
                  <Tooltip
                    cursor={{ fill: chartColors.cursor }}
                    contentStyle={tooltipStyle}
                    labelFormatter={(_l, p: any) => p?.[0]?.payload?.name || ''}
                    formatter={(v: any, _n: any, item: any) => [`${num(Number(v))} · ${money(item?.payload?.bonus || 0)}`, t('pay.col_deals')]}
                  />
                  <Bar dataKey="deals" fill={chartColors.primary} radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title={t('pay.chart_daily')} description={t('pay.chart_daily_hint')} />
        {data.daily.length === 0 ? (
          <p className="py-6 text-center text-sm text-fg-muted">{t('pay.no_deals')}</p>
        ) : (
          <div style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.daily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
                <XAxis dataKey="ymd" tick={tick} tickFormatter={(d) => String(d).slice(8)} stroke={chartColors.grid} />
                <YAxis tick={tick} width={56} stroke={chartColors.grid} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
                <Tooltip
                  cursor={{ fill: chartColors.cursor }}
                  contentStyle={tooltipStyle}
                  labelFormatter={(l) => dayLabel(String(l))}
                  formatter={(v: any, _n: any, item: any) => [`${money(Number(v))} · ${t('pay.deals_n', { n: item?.payload?.deals ?? 0 })}`, t('pay.bonus')]}
                />
                <Bar dataKey="bonus" fill={chartColors.primary} radius={[4, 4, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title={t('pay.table_title')} description={t('pay.table_hint')} icon={<Users className="h-5 w-5" />} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-left text-fg-muted">
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_registrator')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.col_deals')}</th>
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_cap')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.bonus')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.bonus_capped')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.penalties')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.adjustments')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.total')}</th>
                <th className="py-1.5 font-medium">{t('pay.col_status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.people.map((p) => {
                const k = p.kpi;
                return (
                  <tr key={p.userId} className="cursor-pointer border-t border-line hover:bg-surface-2" onClick={() => setOpenId(p.userId)}>
                    <td className="py-2 pr-2 font-medium text-accent">{p.fullName}</td>
                    <td className="py-2 pr-2 text-right">
                      {num(k.counts.approved)}
                      {k.counts.pending > 0 && <span className="ml-1 text-xs text-warning">+{k.counts.pending}</span>}
                    </td>
                    <td className="w-40 py-2 pr-2">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                        <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (k.bonusRaw / Math.max(1, k.settings.bonusCap)) * 100)}%` }} />
                      </div>
                    </td>
                    <td className="py-2 pr-2 text-right">{money(k.bonusRaw)}</td>
                    <td className="py-2 pr-2 text-right">{money(k.bonusCapped)}</td>
                    <td className="py-2 pr-2 text-right text-danger">{k.penalties ? `−${money(k.penalties)}` : '—'}</td>
                    <td className="py-2 pr-2 text-right">{k.adjustments ? `${k.adjustments > 0 ? '+' : '−'}${money(Math.abs(k.adjustments))}` : '—'}</td>
                    <td className="py-2 pr-2 text-right font-semibold">{money(k.total)}</td>
                    <td className="py-2">
                      <Badge tone={STATUS_TONE[data.status]} size="sm">{t(`pay.status_${data.status}`)}</Badge>
                    </td>
                  </tr>
                );
              })}
              {data.people.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-fg-muted">{t('pay.no_people')}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        size="sm"
        title={confirm ? t(`pay.confirm_${confirm}_title`) : ''}
        description={confirm ? t(`pay.confirm_${confirm}`, { total: money(T0.total) }) : ''}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
            <Button loading={!!busy} disabled={confirm === 'reopen' && reason.trim().length < 5} onClick={() => confirm && act(confirm)}>
              {confirm ? t(`pay.${confirm === 'paid' ? 'mark_paid' : confirm}`) : ''}
            </Button>
          </div>
        }
      >
        {confirm === 'reopen' && <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('pay.adj_reason')} />}
        {confirm !== 'reopen' && <CapProgress value={T0.bonusRaw} cap={data.people.reduce((s, p) => s + p.kpi.settings.bonusCap, 0) || 1} t={t} />}
      </Modal>
    </div>
  );
};
