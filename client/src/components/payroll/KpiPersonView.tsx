import React, { useMemo, useState } from 'react';
import axios from 'axios';
import { AlertTriangle, Flame, ListOrdered, Plus, Receipt, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Button, Card, CardHeader, Field, Input, Modal, StatCard, Textarea, type Tone } from '../ui';
import { chartColors } from '../dashboard/ChartTooltip';
import { dayLabel, money, num, type T } from '../performance/shared';
import { formatDate } from '../../utils/format';

// Registrator KPI ish haqi (server: /api/payroll/*, TZ 21.12.2026) — "Mening ish haqim" va moliyachi kartochkasi

export interface KpiDeal {
  id: string;
  dealNumber: number;
  ymd: string;
  storeName: string;
  providerName: string;
  withdrawnLimit: number;
  state: 'BONUS' | 'PENDING' | 'REJECTED' | 'ERROR';
  priority: number;
  rateLabel: string;
  baseRate: number;
  dayIndex: number | null;
  bonus: number;
  penalty: number;
  expected: number;
  errorNote: string | null;
}
export interface Kpi {
  settings: { fixAmount: number; bonusCap: number; dailyThreshold: number; dailyMaxPriority: number; dailyMinus: number; dailyPlus: number };
  fix: number;
  bonusRaw: number;
  bonusCapped: number;
  capLeft: number;
  penalties: number;
  adjustments: number;
  total: number;
  counts: { approved: number; pending: number; rejected: number; errors: number; aboveThreshold: number };
  pendingBonus: number;
  byPriority: { priority: number; label: string; deals: number; rate: number; bonus: number }[];
  byDay: { ymd: string; deals: number; topDeals: number; bonus: number; penalty: number }[];
  today: { ymd: string; topDeals: number; threshold: number; leftToBoost: number } | null;
  deals: KpiDeal[];
}
export interface PayrollPerson {
  userId: string;
  fullName: string;
  kpi: Kpi;
  adjustmentsList: { id: string; amount: number; reason: string; createdAt: string; createdByName: string | null }[];
}
export type PayrollStatus = 'DRAFT' | 'APPROVED' | 'PAID';

export const STATUS_TONE: Record<PayrollStatus, Tone> = { DRAFT: 'neutral', APPROVED: 'info', PAID: 'success' };
const STATE_TONE: Record<KpiDeal['state'], Tone> = { BONUS: 'success', PENDING: 'warning', REJECTED: 'neutral', ERROR: 'danger' };
const errMsg = (e: any, t: T) => e?.response?.data?.error || t('pay.save_error');

/** Bonus chegarasigacha progress (bonus/chegara) */
export const CapProgress: React.FC<{ value: number; cap: number; t: T }> = ({ value, cap, t }) => {
  const p = cap > 0 ? Math.min(100, (value / cap) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-fg-muted">
        <span>{t('pay.cap_progress', { v: money(Math.min(value, cap)), cap: money(cap) })}</span>
        <span className="font-semibold text-fg">{p.toFixed(0)}%</span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2 shadow-well">
        <div className={`h-full rounded-full ${p >= 100 ? 'bg-success' : 'bg-brand'}`} style={{ width: `${p}%` }} />
      </div>
    </div>
  );
};

/** Kunlik bonus grafigi */
const DayBonusChart: React.FC<{ data: Kpi['byDay']; t: T }> = ({ data, t }) => {
  if (!data.length) return <p className="py-6 text-center text-sm text-fg-muted">{t('pay.no_deals')}</p>;
  return (
    <div style={{ height: 200 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
          <XAxis dataKey="ymd" tick={{ fontSize: 11, fill: chartColors.tick }} tickFormatter={(d) => String(d).slice(8)} stroke={chartColors.grid} />
          <YAxis tick={{ fontSize: 11, fill: chartColors.tick }} stroke={chartColors.grid} width={56} tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} />
          <Tooltip
            cursor={{ fill: chartColors.cursor }}
            labelFormatter={(l) => dayLabel(String(l))}
            formatter={(v: any, _n: any, item: any) => [`${money(Number(v))} · ${t('pay.deals_n', { n: item?.payload?.deals ?? 0 })}`, t('pay.bonus')]}
            contentStyle={{ background: 'rgb(var(--bg-elevated, 255 255 255))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 }}
          />
          <Bar dataKey="bonus" fill={chartColors.primary} radius={[4, 4, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

/** Bugungi kunlik reja hisoblagichi */
const TodayCounter: React.FC<{ k: Kpi; t: T }> = ({ k, t }) => {
  if (!k.today) return null;
  const { topDeals, threshold, leftToBoost } = k.today;
  const boosted = topDeals > threshold;
  return (
    <div className={`flex items-start gap-3 rounded-card px-4 py-3 ${boosted ? 'bg-success-soft text-success' : 'bg-brand-soft text-accent'}`}>
      <Flame className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="text-sm">
        <p className="font-semibold">{t('pay.today_title', { p: k.settings.dailyMaxPriority, n: topDeals, th: threshold })}</p>
        <p className="text-[13px] opacity-90">
          {boosted
            ? t('pay.today_boosted', { plus: money(k.settings.dailyPlus) })
            : t('pay.today_left', { n: leftToBoost, plus: money(k.settings.dailyPlus) })}
        </p>
      </div>
    </div>
  );
};

/** Moliyachi: chekka xato belgisi */
const ErrorModal: React.FC<{ deal: KpiDeal | null; onClose: () => void; onDone: () => void; t: T }> = ({ deal, onClose, onDone, t }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!deal) return null;
  const isOn = deal.state === 'ERROR';
  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      await axios.patch(`/api/deals/${deal.id}/registrator-error`, { on: !isOn, note });
      setNote('');
      onDone();
    } catch (e) {
      setErr(errMsg(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={isOn ? t('pay.error_remove_title', { n: deal.dealNumber }) : t('pay.error_title', { n: deal.dealNumber })}
      description={isOn ? deal.errorNote || '' : t('pay.error_hint', { rate: money(deal.baseRate) })}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant={isOn ? 'secondary' : 'danger'} loading={busy} disabled={!isOn && note.trim().length < 3} onClick={submit}>
            {isOn ? t('pay.error_remove') : t('pay.error_mark')}
          </Button>
        </div>
      }
    >
      {!isOn && (
        <Field label={t('pay.error_note')} required hint={t('pay.error_note_hint')}>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      )}
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
    </Modal>
  );
};

/** Moliyachi: tuzatish (+/−, sabab majburiy) */
export const AdjustmentModal: React.FC<{ open: boolean; ym: string; userId: string; name: string; onClose: () => void; onDone: () => void; t: T }> = ({ open, ym, userId, name, onClose, onDone, t }) => {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const value = Number(amount.replace(/[^\d-]/g, ''));
  const ok = Number.isFinite(value) && value !== 0 && reason.trim().length >= 5;
  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      await axios.post('/api/payroll/adjustments', { ym, userId, amount: value, reason });
      setAmount('');
      setReason('');
      onDone();
    } catch (e) {
      setErr(errMsg(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={t('pay.adj_title', { name })}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button loading={busy} disabled={!ok} onClick={submit}>{t('common.save')}</Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label={t('pay.adj_amount')} hint={t('pay.adj_amount_hint')} required>
          <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="-50000" />
        </Field>
        <Field label={t('pay.adj_reason')} hint={t('pay.adj_reason_hint')} required>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {err && <p className="text-sm text-danger">{err}</p>}
      </div>
    </Modal>
  );
};

export const KpiPersonView: React.FC<{
  ym: string;
  status: PayrollStatus;
  frozen: boolean;
  person: PayrollPerson;
  t: T;
  /** moliyachi/admin: xato belgisi va tuzatish */
  canManage?: boolean;
  onChanged?: () => void;
}> = ({ ym, status, frozen, person, t, canManage, onChanged }) => {
  const k = person.kpi;
  const [filter, setFilter] = useState<'ALL' | KpiDeal['state']>('ALL');
  const [errDeal, setErrDeal] = useState<KpiDeal | null>(null);
  const [adjOpen, setAdjOpen] = useState(false);
  const deals = useMemo(() => [...k.deals].reverse().filter((d) => filter === 'ALL' || d.state === filter), [k.deals, filter]);
  const done = () => {
    setErrDeal(null);
    setAdjOpen(false);
    onChanged?.();
  };
  const filters: { v: 'ALL' | KpiDeal['state']; label: string; n: number }[] = [
    { v: 'ALL', label: t('pay.f_all'), n: k.deals.length },
    { v: 'BONUS', label: t('pay.state_BONUS'), n: k.counts.approved },
    { v: 'PENDING', label: t('pay.state_PENDING'), n: k.counts.pending },
    { v: 'REJECTED', label: t('pay.state_REJECTED'), n: k.counts.rejected },
    { v: 'ERROR', label: t('pay.state_ERROR'), n: k.counts.errors },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[status]} dot>{t(`pay.status_${status}`)}</Badge>
        {frozen && <span className="text-xs text-fg-muted">{t('pay.frozen_hint')}</span>}
        {canManage && status !== 'PAID' && (
          <Button size="sm" variant="secondary" className="ml-auto" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdjOpen(true)}>
            {t('pay.adjust')}
          </Button>
        )}
      </div>

      <TodayCounter k={k} t={t} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard variant="hero" title={t('pay.total')} value={money(k.total)} hint={t('pay.total_hint')} />
        <StatCard title={t('pay.fix')} value={money(k.fix)} />
        <StatCard title={t('pay.bonus_accrued')} value={money(k.bonusRaw)} tone="success" hint={k.bonusRaw > k.bonusCapped ? t('pay.bonus_cut', { v: money(k.bonusCapped) }) : t('pay.above_n', { n: k.counts.aboveThreshold })} />
        <StatCard title={t('pay.cap_left')} value={money(k.capLeft)} hint={t('pay.cap_of', { cap: money(k.settings.bonusCap) })} />
        <StatCard title={t('pay.penalties')} value={k.penalties ? `−${money(k.penalties)}` : money(0)} tone={k.penalties ? 'danger' : 'neutral'} hint={t('pay.errors_n', { n: k.counts.errors })} />
        <StatCard
          title={t('pay.deals_title')}
          value={`${num(k.counts.approved)} / ${num(k.counts.pending)} / ${num(k.counts.rejected)}`}
          hint={k.pendingBonus ? t('pay.pending_bonus', { v: money(k.pendingBonus) }) : t('pay.deals_hint')}
        />
      </div>

      <Card>
        <CapProgress value={k.bonusRaw} cap={k.settings.bonusCap} t={t} />
        {k.adjustments !== 0 && (
          <p className="mt-2 text-xs text-fg-muted">{t('pay.adjustments_sum', { v: `${k.adjustments > 0 ? '+' : '−'}${money(Math.abs(k.adjustments))}` })}</p>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('pay.by_priority')} description={t('pay.by_priority_hint', { p: k.settings.dailyMaxPriority, th: k.settings.dailyThreshold, minus: money(k.settings.dailyMinus), plus: money(k.settings.dailyPlus) })} icon={<ListOrdered className="h-5 w-5" />} />
          {k.byPriority.length === 0 ? (
            <p className="py-6 text-center text-sm text-fg-muted">{t('pay.no_deals')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-fg-muted">
                  <th className="py-1.5 pr-2 font-medium">{t('pay.col_priority')}</th>
                  <th className="py-1.5 pr-2 font-medium">{t('pay.col_provider')}</th>
                  <th className="py-1.5 pr-2 text-right font-medium">{t('pay.col_deals')}</th>
                  <th className="py-1.5 pr-2 text-right font-medium">{t('pay.col_rate')}</th>
                  <th className="py-1.5 text-right font-medium">{t('pay.col_sum')}</th>
                </tr>
              </thead>
              <tbody>
                {k.byPriority.map((p) => (
                  <tr key={p.priority} className="border-t border-line">
                    <td className="py-1.5 pr-2">{p.priority}</td>
                    <td className="py-1.5 pr-2">{p.label}</td>
                    <td className="py-1.5 pr-2 text-right">{num(p.deals)}</td>
                    <td className="py-1.5 pr-2 text-right">{money(p.rate)}</td>
                    <td className="py-1.5 text-right font-medium">{money(p.bonus)}</td>
                  </tr>
                ))}
                <tr className="border-t border-line font-semibold">
                  <td className="py-1.5 pr-2" colSpan={2}>{t('pay.total_row')}</td>
                  <td className="py-1.5 pr-2 text-right">{num(k.counts.approved)}</td>
                  <td />
                  <td className="py-1.5 text-right">{money(k.bonusRaw)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </Card>
        <Card>
          <CardHeader title={t('pay.by_day')} description={t('pay.by_day_hint')} icon={<Wallet className="h-5 w-5" />} />
          <DayBonusChart data={k.byDay} t={t} />
          {k.byDay.length > 0 && (
            <div className="mt-3 max-h-56 overflow-y-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-fg-muted">
                    <th className="py-1 pr-2 font-medium">{t('pay.col_date')}</th>
                    <th className="py-1 pr-2 text-right font-medium">{t('pay.col_deals')}</th>
                    <th className="py-1 pr-2 text-right font-medium">{t('pay.col_top')}</th>
                    <th className="py-1 text-right font-medium">{t('pay.col_bonus_day')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...k.byDay].reverse().map((d) => (
                    <tr key={d.ymd} className="border-t border-line">
                      <td className="py-1 pr-2">{dayLabel(d.ymd)}</td>
                      <td className="py-1 pr-2 text-right">{num(d.deals)}</td>
                      <td className="py-1 pr-2 text-right">
                        {num(d.topDeals)}
                        {d.topDeals > k.settings.dailyThreshold && <span className="ml-1 text-success">▲</span>}
                      </td>
                      <td className="py-1 text-right font-medium">
                        {money(d.bonus)}
                        {d.penalty > 0 && <span className="ml-1 text-danger">−{money(d.penalty)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {(k.counts.errors > 0 || person.adjustmentsList.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {k.counts.errors > 0 && (
            <Card>
              <CardHeader title={t('pay.errors_card', { n: k.counts.errors, v: money(k.penalties) })} icon={<AlertTriangle className="h-5 w-5 text-danger" />} />
              <ul className="space-y-1.5 text-sm">
                {k.deals.filter((d) => d.state === 'ERROR').map((d) => (
                  <li key={d.id} className="flex justify-between gap-3 border-t border-line pt-1.5">
                    <span>№{d.dealNumber} · {d.providerName}{d.errorNote ? ` — ${d.errorNote}` : ''}</span>
                    <span className="shrink-0 font-medium text-danger">−{money(d.penalty)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {person.adjustmentsList.length > 0 && (
            <Card>
              <CardHeader title={t('pay.adjustments')} icon={<Receipt className="h-5 w-5" />} />
              <ul className="space-y-1.5 text-sm">
                {person.adjustmentsList.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3 border-t border-line pt-1.5">
                    <span>
                      {a.reason}
                      <span className="ml-2 text-xs text-fg-muted">{formatDate(a.createdAt)}{a.createdByName ? ` · ${a.createdByName}` : ''}</span>
                    </span>
                    <span className={`shrink-0 font-medium ${a.amount < 0 ? 'text-danger' : 'text-success'}`}>{a.amount > 0 ? '+' : '−'}{money(Math.abs(a.amount))}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <Card>
        <CardHeader title={t('pay.deals_list', { n: k.deals.length })} description={canManage ? t('pay.deals_list_hint_fin') : undefined} />
        <div className="mb-3 flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f.v}
              type="button"
              onClick={() => setFilter(f.v)}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === f.v ? 'border-brand bg-brand text-brand-fg' : 'border-line bg-surface text-fg-secondary hover:bg-surface-2'}`}
            >
              {f.label} · {f.n}
            </button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-fg-muted">
                <th className="py-1.5 pr-2 font-medium">№</th>
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_date')}</th>
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_store')}</th>
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_provider')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.col_limit')}</th>
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_status')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.col_priority_short')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.col_bonus')}</th>
                {canManage && <th className="py-1.5" />}
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => (
                <tr key={d.id} className="border-t border-line">
                  <td className="py-1.5 pr-2 font-medium">{d.dealNumber}</td>
                  <td className="py-1.5 pr-2">{dayLabel(d.ymd)}</td>
                  <td className="py-1.5 pr-2">{d.storeName}</td>
                  <td className="py-1.5 pr-2">{d.providerName}</td>
                  <td className="py-1.5 pr-2 text-right">{money(d.withdrawnLimit)}</td>
                  <td className="py-1.5 pr-2">
                    <Badge tone={STATE_TONE[d.state]} size="sm">{t(`pay.state_${d.state}`)}</Badge>
                    {d.state === 'ERROR' && d.errorNote && <span className="ml-1 text-xs text-fg-muted">{d.errorNote}</span>}
                  </td>
                  <td className="py-1.5 pr-2 text-right" title={d.dayIndex ? t('pay.day_index', { n: d.dayIndex }) : undefined}>
                    {d.priority}
                    {d.dayIndex !== null && <span className={`ml-1 text-xs ${d.dayIndex > k.settings.dailyThreshold ? 'text-success' : 'text-fg-muted'}`}>#{d.dayIndex}</span>}
                  </td>
                  <td className="py-1.5 pr-2 text-right font-medium">
                    {d.state === 'ERROR' ? (
                      <span className="text-danger">−{money(d.penalty)}</span>
                    ) : d.state === 'PENDING' ? (
                      <span className="text-fg-muted">~{money(d.expected)}</span>
                    ) : (
                      money(d.bonus)
                    )}
                  </td>
                  {canManage && (
                    <td className="py-1.5 text-right">
                      {!frozen && (d.state === 'BONUS' || d.state === 'ERROR' || d.state === 'PENDING') && (
                        <Button size="sm" variant="ghost" onClick={() => setErrDeal(d)}>
                          {d.state === 'ERROR' ? t('pay.error_remove') : t('pay.error_btn')}
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {deals.length === 0 && (
                <tr>
                  <td colSpan={canManage ? 9 : 8} className="py-6 text-center text-fg-muted">{t('pay.no_deals')}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {canManage && (
        <>
          <ErrorModal deal={errDeal} onClose={() => setErrDeal(null)} onDone={done} t={t} />
          <AdjustmentModal open={adjOpen} ym={ym} userId={person.userId} name={person.fullName} onClose={() => setAdjOpen(false)} onDone={done} t={t} />
        </>
      )}
    </div>
  );
};
