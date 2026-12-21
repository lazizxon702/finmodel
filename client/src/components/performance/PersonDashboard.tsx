import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Award, ArrowLeft, Ban, Clock, Megaphone, TrendingDown, Trophy, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, CardHeader, LoadingBlock, StatCard } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { isPathAllowed } from '../Sidebar';
import { CapProgress } from '../payroll/KpiPersonView';
import { FixDaysTable } from './FixTab';
import { DailyBars, FixRulesHelp, dayLabel, hours, money, num, pct, type DailyRow, type FixDay, type FixSummary, type MetaStats, type StaleRow, type T } from './shared';

interface Salary {
  fixMonthly: number;
  fixAccrued: number;
  fixEarnedDays: number;
  fixWorkingDays: number;
  fixPenalty: number;
  fixPayable: number;
  sharePct: number | null;
  shareTotal: number;
  sharePending: number;
  total: number;
  deals: { dealNumber: number; ymd: string; withdrawn: number; share: number; approved: boolean }[];
}

/** Oylik ish haqi: fiksa (jarimalardan keyin) + har chekdan ulush */
const SalaryBlock: React.FC<{ s: Salary; t: T }> = ({ s, t }) => {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader title={t('perf.salary')} description={t('perf.salary_hint')} icon={<Wallet className="h-5 w-5" />} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard title={t('perf.salary_total')} value={money(s.total)} tone="success" />
        <StatCard title={t('perf.salary_fix')} value={money(s.fixPayable)} hint={s.fixMonthly ? t('perf.salary_fix_hint', { accrued: money(s.fixAccrued), d: s.fixEarnedDays, w: s.fixWorkingDays, penalty: money(s.fixPenalty) }) : undefined} />
        <StatCard
          title={t('perf.salary_share')}
          value={money(s.shareTotal)}
          hint={s.sharePct !== null ? t('perf.salary_share_hint', { pct: s.sharePct, n: s.deals.filter((d) => d.approved).length }) : undefined}
        />
        <StatCard title={t('perf.salary_pending')} value={money(s.sharePending)} hint={t('perf.salary_pending_hint')} />
      </div>
      {s.deals.length > 0 && (
        <div className="mt-3">
          <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)}>
            {open ? t('perf.salary_hide') : t('perf.salary_show', { n: s.deals.length })}
          </Button>
          {open && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="text-left text-fg-muted">
                    <th className="py-1.5 pr-3 font-medium">{t('perf.col_deal')}</th>
                    <th className="py-1.5 pr-3 font-medium">{t('perf.col_date')}</th>
                    <th className="py-1.5 pr-3 text-right font-medium">{t('perf.withdrawn')}</th>
                    <th className="py-1.5 text-right font-medium">{t('perf.salary_col_share')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.deals.map((d) => (
                    <tr key={d.dealNumber} className="border-t border-border">
                      <td className="py-1.5 pr-3">
                        №{d.dealNumber}
                        {!d.approved && (
                          <Badge className="ml-2" tone="warning">
                            {t('perf.salary_pending_badge')}
                          </Badge>
                        )}
                      </td>
                      <td className="py-1.5 pr-3">{dayLabel(d.ymd)}</td>
                      <td className="py-1.5 pr-3 text-right">{money(d.withdrawn)}</td>
                      <td className="py-1.5 text-right font-medium">{money(d.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
};

/** Registrator KPI ish haqi (server: performance.service RegKpiBrief, TZ 21.12.2026) */
interface RegKpi {
  status: 'DRAFT' | 'APPROVED' | 'PAID';
  fix: number;
  bonusRaw: number;
  bonusCapped: number;
  bonusCap: number;
  capLeft: number;
  penalties: number;
  adjustments: number;
  total: number;
  pendingBonus: number;
  approved: number;
  pending: number;
  rejected: number;
  errors: number;
  aboveThreshold: number;
  today: { ymd: string; topDeals: number; threshold: number; leftToBoost: number } | null;
  byPriority: { priority: number; label: string; deals: number; rate: number; bonus: number }[];
}

const RegKpiBlock: React.FC<{ k: RegKpi; t: T }> = ({ k, t }) => {
  const { user } = useAuth();
  const canOpen = isPathAllowed(user?.role, '/payroll');
  return (
    <Card>
      <CardHeader
        title={t('pay.kpi_block')}
        description={t('pay.kpi_block_hint')}
        icon={<Wallet className="h-5 w-5" />}
        actions={canOpen ? <Link to="/payroll" className="text-sm font-medium text-accent hover:underline">{t('pay.open_payroll')}</Link> : undefined}
      />
      {k.today && (
        <p className="mb-3 rounded-control bg-brand-soft px-3 py-2 text-sm text-accent">
          {t('pay.today_title', { p: 5, n: k.today.topDeals, th: k.today.threshold })}
          {k.today.leftToBoost > 0 ? ` · ${t('pay.today_left_short', { n: k.today.leftToBoost })}` : ` · ${t('pay.today_boosted_short')}`}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard title={t('pay.total')} value={money(k.total)} tone="success" hint={t(`pay.status_${k.status}`)} />
        <StatCard title={t('pay.fix')} value={money(k.fix)} />
        <StatCard title={t('pay.bonus_accrued')} value={money(k.bonusRaw)} hint={t('pay.above_n', { n: k.aboveThreshold })} />
        <StatCard title={t('pay.penalties')} value={k.penalties ? `−${money(k.penalties)}` : money(0)} tone={k.penalties ? 'danger' : 'neutral'} hint={t('pay.errors_n', { n: k.errors })} />
        <StatCard title={t('pay.deals_title')} value={`${num(k.approved)} / ${num(k.pending)} / ${num(k.rejected)}`} hint={k.pendingBonus ? t('pay.pending_bonus', { v: money(k.pendingBonus) }) : undefined} />
      </div>
      <div className="mt-3">
        <CapProgress value={k.bonusRaw} cap={k.bonusCap} t={t} />
      </div>
      {k.byPriority.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {k.byPriority.map((r) => (
            <span key={r.priority} className="rounded-full bg-surface-2 px-2.5 py-1 text-fg-secondary">
              {r.priority}. {r.label}: <b className="text-fg">{r.deals}</b> · {money(r.bonus)}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
};

interface PersonData {
  ym: string;
  person: {
    userId: string;
    employeeId: string | null;
    fullName: string;
    kind: 'OPERATOR' | 'REGISTRATOR';
    team: string | null;
    deals: number;
    approved: number;
    pending: number;
    rejected: number;
    success: number;
    withdrawn: number;
    successSum: number;
    profit: number | null;
    agentAmount: number | null;
    avgDiscount: number | null;
    avgApproveHours: number | null;
    stale: number;
    fixedByAdmin: number;
    approvalRate: number | null;
    successRate: number | null;
    meta: MetaStats | null;
    fix: FixSummary | null;
    salary: Salary | null;
    kpi: RegKpi | null;
    bestDay: { ymd: string; deals: number } | null;
    recordDeal: { dealNumber: number; withdrawn: number } | null;
    onTimeStreak: number;
    daily: DailyRow[];
    rejectedList: { dealNumber: number; reason: string | null; ymd: string }[];
    staleList: StaleRow[];
  };
  rank: { byWithdrawn: { place: number; of: number }; byDeals: { place: number; of: number } };
  achievements: { key: string; title: string; detail: string }[];
  losses: {
    rejected: number;
    rejectedList: { dealNumber: number; reason: string | null; ymd: string }[];
    stale: number;
    staleList: StaleRow[];
    fixedByAdmin: number;
    penalty: number;
    absentDays: number;
    lateDays: number;
    earlyDays: number;
  };
  fixDays: FixDay[];
  fixInfo: { monthlyFix: number; dailyFix: number; workingDays: number; workStart: string | null; workEnd: string | null } | null;
}

interface Props {
  ym: string;
  from?: string;
  to?: string;
  t: T;
  /** Berilmasa — o'z dashbordi (/me) */
  userId?: string;
  onBack?: () => void;
}

const Section: React.FC<{ title: React.ReactNode; icon?: React.ReactNode; children: React.ReactNode; description?: React.ReactNode }> = ({ title, icon, children, description }) => (
  <Card>
    <CardHeader title={title} icon={icon} description={description} />
    {children}
  </Card>
);

/** Xodim (operator / registrator) dashbordi: natijalar, yo'qotishlar, yutuqlar, fiksa */
export const PersonDashboard: React.FC<Props> = ({ ym, from, to, t, userId, onBack }) => {
  const [data, setData] = useState<PersonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const url = userId ? `/api/performance/person/${userId}` : '/api/performance/me';
    axios
      .get(url, { params: { ym, from, to } })
      .then((res) => alive && setData(res.data))
      .catch((e) => {
        if (!alive) return;
        setData(null);
        setError(e?.response?.status === 404 && !userId ? t('perf.me_404') : e?.response?.data?.error || t('perf.load_error'));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [ym, from, to, userId, t]);

  const back = onBack && (
    <Button variant="secondary" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>
      {t('perf.back')}
    </Button>
  );

  if (loading) return <LoadingBlock />;
  if (error || !data)
    return (
      <div className="space-y-3">
        {back}
        <p className="rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">{error || t('perf.load_error')}</p>
      </div>
    );

  const p = data.person;
  const l = data.losses;
  const fix = p.fix;

  return (
    <div className="space-y-4">
      {back}

      {/* Sarlavha */}
      <Card variant="hero">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xl font-bold text-fg">{p.fullName}</p>
            <p className="mt-0.5 text-sm text-fg-muted">
              {t(`perf.person_kind.${p.kind}`)}
              {p.team ? ` · ${p.team}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <div>
              <p className="text-fg-muted">{t('perf.rank_sum')}</p>
              <p className="text-lg font-bold text-fg">{t('perf.rank_of', { place: data.rank.byWithdrawn.place, of: data.rank.byWithdrawn.of })}</p>
            </div>
            <div>
              <p className="text-fg-muted">{t('perf.rank_deals')}</p>
              <p className="text-lg font-bold text-fg">{t('perf.rank_of', { place: data.rank.byDeals.place, of: data.rank.byDeals.of })}</p>
            </div>
          </div>
        </div>
      </Card>

      {/* Ish haqi */}
      {p.kpi ? <RegKpiBlock k={p.kpi} t={t} /> : p.salary && <SalaryBlock s={p.salary} t={t} />}

      {/* Natijalar */}
      <Section title={t('perf.results')} icon={<Trophy className="h-5 w-5" />}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard title={t('perf.deals')} value={num(p.deals)} hint={t('perf.pending_n', { n: p.pending })} />
          <StatCard title={t('perf.approved')} value={num(p.approved)} hint={pct(p.approvalRate)} tone="success" />
          <StatCard title={t('perf.success')} value={num(p.success)} hint={pct(p.successRate)} tone="success" />
          <StatCard title={t('perf.withdrawn')} value={money(p.withdrawn)} />
          {p.profit !== null && <StatCard title={t('perf.profit')} value={money(p.profit)} tone="success" />}
          {p.agentAmount !== null && <StatCard title={t('perf.agent_amount')} value={money(p.agentAmount)} tone="violet" />}
          <StatCard title={t('perf.avg_discount')} value={pct(p.avgDiscount)} />
          <StatCard title={t('perf.avg_approve')} value={hours(p.avgApproveHours, t)} icon={<Clock />} />
        </div>
        {p.meta && (
          <div className="mt-4">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
              <Megaphone className="h-4 w-4 text-accent" />
              {t('perf.meta_title')}
            </p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <StatCard title={t('perf.meta_spend')} value={money(p.meta.spendUzs)} />
              <StatCard title={t('perf.meta_conversations')} value={num(p.meta.conversations)} />
              <StatCard title={t('perf.meta_cpc')} value={p.meta.costPerConversation === null ? '—' : money(p.meta.costPerConversation)} />
              <StatCard title={t('perf.meta_conv')} value={pct(p.meta.conv)} />
              <StatCard title={t('perf.meta_cps')} value={p.meta.costPerSuccess === null ? '—' : money(p.meta.costPerSuccess)} />
            </div>
          </div>
        )}
        <div className="mt-4">
          <DailyBars data={p.daily} t={t} height={180} />
        </div>
      </Section>

      {/* Yo'qotishlar */}
      <Section title={t('perf.losses')} icon={<TrendingDown className="h-5 w-5" />}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard title={t('perf.rejected')} value={num(l.rejected)} tone={l.rejected ? 'danger' : 'neutral'} icon={<Ban />} />
          <StatCard title={t('perf.stale')} value={num(l.stale)} hint={t('perf.stale_hint')} tone={l.stale ? 'warning' : 'neutral'} />
          <StatCard title={t('perf.fixed_by_admin')} value={num(l.fixedByAdmin)} hint={t('perf.fixed_hint')} tone={l.fixedByAdmin ? 'warning' : 'neutral'} />
          <StatCard title={t('perf.penalty_sum')} value={money(l.penalty)} tone={l.penalty ? 'danger' : 'neutral'} icon={<Wallet />} />
        </div>
        <p className="mt-3 text-sm text-fg-secondary">{t('perf.attendance_line', { absent: l.absentDays, late: l.lateDays, early: l.earlyDays })}</p>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div>
            <p className="mb-2 text-sm font-semibold text-fg">{t('perf.rejected_list')}</p>
            {l.rejectedList.length === 0 ? (
              <p className="text-sm text-fg-muted">{t('perf.none')}</p>
            ) : (
              <ul className="divide-y divide-line rounded-control border border-line">
                {l.rejectedList.map((r) => (
                  <li key={r.dealNumber} className="px-3 py-2 text-sm">
                    <span className="font-semibold">№{r.dealNumber}</span> <span className="text-fg-muted">· {dayLabel(r.ymd)}</span>
                    <p className="text-[13px] text-fg-secondary">{r.reason || t('perf.no_reason')}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold text-fg">{t('perf.stale_list')}</p>
            {l.staleList.length === 0 ? (
              <p className="text-sm text-fg-muted">{t('perf.none')}</p>
            ) : (
              <ul className="divide-y divide-line rounded-control border border-line">
                {l.staleList.map((r) => (
                  <li key={r.dealNumber} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      <span className="font-semibold">№{r.dealNumber}</span> <span className="text-fg-muted">· {dayLabel(r.ymd)}</span>
                    </span>
                    <Badge size="sm" tone="warning">
                      {t(`dealStatus.${r.status}`)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>

      {/* Yutuqlar */}
      <Section title={t('perf.achievements')} icon={<Award className="h-5 w-5" />}>
        {data.achievements.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('perf.no_achievements')}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.achievements.map((a) => (
              <div key={a.key} className="flex items-start gap-3 rounded-card border border-line bg-surface-2 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-warning-soft text-warning">
                  <Award className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-fg">{a.title}</p>
                  <p className="text-xs text-fg-muted">{a.detail}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* Fiksa */}
      <Section
        title={t('perf.fix_section')}
        icon={<Wallet className="h-5 w-5" />}
        description={
          data.fixInfo
            ? t('perf.fix_info', {
                fix: money(data.fixInfo.monthlyFix),
                daily: money(data.fixInfo.dailyFix),
                days: data.fixInfo.workingDays,
                time: data.fixInfo.workStart && data.fixInfo.workEnd ? `${data.fixInfo.workStart}–${data.fixInfo.workEnd}` : '—',
              })
            : t('perf.fix_none')
        }
      >
        {fix && (
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard title={t('perf.accrued')} value={money(fix.accrued)} hint={t('perf.accrued_hint', { d: fix.earnedDays, w: fix.workingDays, fix: money(fix.monthlyFix) })} />
            <StatCard title={t('perf.penalty')} value={money(fix.penalty)} tone={fix.penalty ? 'danger' : 'neutral'} />
            <StatCard title={t('perf.payable')} value={money(fix.payable)} tone="success" />
            <StatCard
              title={t('perf.days_summary')}
              value={`${num(fix.okDays)} / ${num(fix.excusedDays)}`}
              hint={t('perf.days_summary_hint', { absent: fix.absentDays, late: fix.lateDays, early: fix.earlyDays, nocheckout: fix.noCheckoutDays })}
            />
          </div>
        )}
        {data.fixDays.length > 0 && <FixDaysTable days={data.fixDays} t={t} />}
        <div className="mt-4">
          <FixRulesHelp t={t} />
        </div>
      </Section>
    </div>
  );
};
