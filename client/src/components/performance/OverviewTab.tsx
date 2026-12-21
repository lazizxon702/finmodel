import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Store, Trophy } from 'lucide-react';
import { Badge, Card, CardHeader, SegmentedControl, StatCard, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, cn } from '../ui';
import { DailyBars, dayLabel, hours, money, num, pct, type Brief, type DailyRow, type StaleRow, type T } from './shared';

interface GroupRow {
  name: string;
  deals: number;
  approved: number;
  rejected: number;
  success: number;
  withdrawn: number;
  profit: number;
  approvalRate: number | null;
  avgDiscount: number | null;
}

export interface OverviewData {
  ym: string;
  total: {
    deals: number;
    approved: number;
    pending: number;
    rejected: number;
    success: number;
    withdrawn: number;
    successSum: number;
    profit: number;
    agentAmount: number;
    avgDiscount: number | null;
    avgApproveHours: number | null;
    stale: number;
    fixedByAdmin: number;
    approvalRate: number | null;
    successRate: number | null;
    profitPerDeal: number | null;
    avgWithdrawn: number | null;
  };
  daily: DailyRow[];
  staleList: StaleRow[];
  top: { byWithdrawn: Brief[]; byProfit: Brief[]; bySuccessRate: Brief[]; byDeals: Brief[]; worstRejected: Brief[] };
  operators: Brief[];
  registrators: Brief[];
  stores: GroupRow[];
  providers: GroupRow[];
  fix: { employees: number; monthlyFix: number; accrued: number; penalty: number; payable: number; absentDays: number; lateDays: number; earlyDays: number };
  registratorPay?: { status: string; fix: number; bonusCapped: number; penalties: number; adjustments: number; total: number; pendingBonus: number } | null;
}

/** Top ro'yxati: 5 ta qator, qiymati o'ngda */
const TopList: React.FC<{ title: string; rows: Brief[]; value: (b: Brief) => string; t: T; onOpen: (b: Brief) => void; danger?: boolean }> = ({
  title,
  rows,
  value,
  t,
  onOpen,
  danger,
}) => (
  <Card padding="sm">
    <p className="mb-2 px-1 text-sm font-semibold text-fg">{title}</p>
    {rows.length === 0 ? (
      <p className="px-1 py-2 text-sm text-fg-muted">{t('perf.no_data')}</p>
    ) : (
      <ol className="space-y-0.5">
        {rows.slice(0, 5).map((b, i) => (
          <li key={b.userId}>
            <button type="button" onClick={() => onOpen(b)} className="flex w-full items-center gap-2 rounded-control px-1 py-1.5 text-left text-sm hover:bg-surface-2">
              <span className={cn('w-5 shrink-0 text-center text-xs font-bold', i === 0 ? 'text-warning' : 'text-fg-muted')}>{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">
                {b.fullName}
                {b.team && <span className="text-xs text-fg-muted"> · {b.team}</span>}
              </span>
              <span className={cn('shrink-0 font-semibold tabular-nums', danger ? 'text-danger' : 'text-fg')}>{value(b)}</span>
            </button>
          </li>
        ))}
      </ol>
    )}
  </Card>
);

const GroupTable: React.FC<{ title: string; rows: GroupRow[]; t: T }> = ({ title, rows, t }) => (
  <Card padding="none">
    <CardHeader bordered title={title} icon={<Store className="h-5 w-5" />} />
    <TableContainer bare maxHeightClass="max-h-[420px]">
      <Table>
        <Thead>
          <Tr>
            <Th>{t('perf.name')}</Th>
            <Th align="right">{t('perf.deals')}</Th>
            <Th align="right">{t('perf.approval_rate')}</Th>
            <Th align="right">{t('perf.rejected')}</Th>
            <Th align="right">{t('perf.success')}</Th>
            <Th align="right">{t('perf.withdrawn')}</Th>
            <Th align="right">{t('perf.profit')}</Th>
            <Th align="right">{t('perf.avg_discount')}</Th>
          </Tr>
        </Thead>
        <Tbody>
          {rows.length === 0 && <TableEmpty colSpan={8} title={t('perf.no_data')} />}
          {rows.map((r) => (
            <Tr key={r.name}>
              <Td className="font-medium">{r.name || '—'}</Td>
              <Td align="right" numeric>
                {num(r.deals)}
              </Td>
              <Td align="right" numeric>
                {pct(r.approvalRate)}
              </Td>
              <Td align="right" numeric className={cn(r.rejected > 0 && 'text-danger')}>
                {num(r.rejected)}
              </Td>
              <Td align="right" numeric>
                {num(r.success)}
              </Td>
              <Td align="right" numeric>
                {money(r.withdrawn)}
              </Td>
              <Td align="right" numeric>
                {money(r.profit)}
              </Td>
              <Td align="right" numeric>
                {pct(r.avgDiscount)}
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </TableContainer>
  </Card>
);

/** "Umumiy" yorlig'i */
export const OverviewTab: React.FC<{ data: OverviewData; t: T; onOpen: (b: Brief) => void }> = ({ data, t, onOpen }) => {
  const s = data.total;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard variant="hero" title={t('perf.deals')} value={num(s.deals)} hint={t('perf.deals_hint', { approved: s.approved, pending: s.pending, rejected: s.rejected })} />
        <StatCard title={t('perf.approval_rate')} value={pct(s.approvalRate)} tone="success" />
        <StatCard title={t('perf.success')} value={num(s.success)} hint={pct(s.successRate)} tone="success" />
        <StatCard title={t('perf.withdrawn')} value={money(s.withdrawn)} hint={s.avgWithdrawn !== null ? t('perf.avg_n', { v: money(s.avgWithdrawn) }) : undefined} />
        <StatCard title={t('perf.company_profit')} value={money(s.profit)} tone="success" />
        <StatCard title={t('perf.profit_per_deal')} value={s.profitPerDeal === null ? '—' : money(s.profitPerDeal)} />
        <StatCard title={t('perf.avg_approve')} value={hours(s.avgApproveHours, t)} hint={t('perf.avg_discount_n', { v: pct(s.avgDiscount) })} />
        <StatCard title={t('perf.stale')} value={num(s.stale)} hint={t('perf.stale_hint')} tone={s.stale ? 'warning' : 'neutral'} />
        <StatCard title={t('perf.fixed_by_admin')} value={num(s.fixedByAdmin)} hint={t('perf.fixed_hint')} tone={s.fixedByAdmin ? 'warning' : 'neutral'} />
      </div>

      <Card>
        <CardHeader title={t('perf.daily_title')} />
        <DailyBars data={data.daily} t={t} height={220} />
      </Card>

      <div>
        <p className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-fg">
          <Trophy className="h-5 w-5 text-accent" />
          {t('perf.top_title')}
        </p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <TopList title={t('perf.top_sum')} rows={data.top.byWithdrawn} value={(b) => money(b.withdrawn)} t={t} onOpen={onOpen} />
          <TopList title={t('perf.top_profit')} rows={data.top.byProfit} value={(b) => money(b.profit)} t={t} onOpen={onOpen} />
          <TopList title={t('perf.top_rate')} rows={data.top.bySuccessRate} value={(b) => pct(b.successRate)} t={t} onOpen={onOpen} />
          <TopList title={t('perf.top_deals')} rows={data.top.byDeals} value={(b) => num(b.deals)} t={t} onOpen={onOpen} />
          <TopList title={t('perf.top_rejected')} rows={data.top.worstRejected} value={(b) => num(b.rejected)} t={t} onOpen={onOpen} danger />
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <GroupTable title={t('perf.stores')} rows={data.stores} t={t} />
        <GroupTable title={t('perf.providers')} rows={data.providers} t={t} />
      </div>

      {data.registratorPay && (
        <Card>
          <CardHeader title={t('pay.overview_title')} description={t('pay.overview_hint', { status: t(`pay.status_${data.registratorPay.status}`) })} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatCard variant="plain" title={t('pay.total')} value={money(data.registratorPay.total)} tone="success" />
            <StatCard variant="plain" title={t('pay.fix')} value={money(data.registratorPay.fix)} />
            <StatCard variant="plain" title={t('pay.bonus_capped')} value={money(data.registratorPay.bonusCapped)} />
            <StatCard variant="plain" title={t('pay.penalties')} value={data.registratorPay.penalties ? `−${money(data.registratorPay.penalties)}` : money(0)} tone={data.registratorPay.penalties ? 'danger' : 'neutral'} />
            <StatCard variant="plain" title={t('pay.pending_title')} value={money(data.registratorPay.pendingBonus)} hint={t('pay.pending_title_hint')} />
          </div>
          <ul className="mt-3 divide-y divide-line text-sm">
            {data.registrators.filter((r) => r.kpi).map((r) => (
              <li key={r.userId} className="flex cursor-pointer items-center gap-3 py-2 hover:bg-surface-2" onClick={() => onOpen(r)}>
                <span className="w-32 truncate font-medium">{r.fullName}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                  <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, ((r.kpi!.bonusCapped) / Math.max(1, r.kpi!.bonusCap)) * 100)}%` }} />
                </span>
                {r.kpi!.errors > 0 && <span className="text-xs text-danger">−{money(r.kpi!.penalties)}</span>}
                <span className="w-32 text-right font-semibold">{money(r.kpi!.total)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t('perf.fix_summary')} description={t('perf.fix_employees', { n: data.fix.employees })} />
          <div className="grid grid-cols-2 gap-3">
            <StatCard variant="plain" title={t('perf.accrued')} value={money(data.fix.accrued)} hint={t('perf.accrued_month', { fix: money(data.fix.monthlyFix) })} />
            <StatCard variant="plain" title={t('perf.penalty')} value={money(data.fix.penalty)} tone={data.fix.penalty ? 'danger' : 'neutral'} />
            <StatCard variant="plain" title={t('perf.payable')} value={money(data.fix.payable)} tone="success" />
            <StatCard
              variant="plain"
              title={t('perf.att_days')}
              value={`${num(data.fix.absentDays)} / ${num(data.fix.lateDays)} / ${num(data.fix.earlyDays)}`}
              hint={t('perf.att_days_hint')}
            />
          </div>
        </Card>
        <Card padding="none">
          <CardHeader bordered title={t('perf.stale_list')} description={t('perf.stale_hint')} />
          <div className="max-h-[300px] overflow-y-auto">
            {data.staleList.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-fg-muted">{t('perf.none')}</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.staleList.map((r) => (
                  <li key={r.dealNumber} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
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
        </Card>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// "Xodimlar" yorlig'i: operatorlar va registratorlar, saralanadigan jadval
// ---------------------------------------------------------------------------

type SortKey = 'fullName' | 'deals' | 'rejected' | 'success' | 'withdrawn' | 'profit' | 'successRate' | 'approvalRate' | 'stale' | 'fixedByAdmin' | 'penalty' | 'salary' | 'metaCps';

const sortValue = (b: Brief, k: SortKey): number | string => {
  if (k === 'fullName') return b.fullName.toLowerCase();
  if (k === 'metaCps') return b.meta?.costPerSuccess ?? -1;
  if (k === 'salary') return b.salary?.total ?? -1;
  return (b[k] as number | null) ?? -1;
};

export const StaffTab: React.FC<{ data: OverviewData; t: T; onOpen: (b: Brief) => void }> = ({ data, t, onOpen }) => {
  const [kind, setKind] = useState<'operators' | 'registrators'>('operators');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'withdrawn', desc: true });
  const list = kind === 'operators' ? data.operators : data.registrators;
  const hasMeta = list.some((b) => b.meta);
  const rows = useMemo(() => {
    const out = [...list];
    out.sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      const c = typeof va === 'string' ? va.localeCompare(String(vb)) : (va as number) - (vb as number);
      return sort.desc ? -c : c;
    });
    return out;
  }, [list, sort]);

  const head = (key: SortKey, label: string, align: 'left' | 'right' = 'right') => (
    <Th align={align}>
      <button
        type="button"
        onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'fullName' }))}
        className={cn('inline-flex items-center gap-1 hover:text-fg', sort.key === key && 'text-accent')}
      >
        {label}
        {sort.key === key && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </Th>
  );
  const cols = 12 + (hasMeta ? 1 : 0);

  return (
    <Card padding="none">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <SegmentedControl
          size="sm"
          items={[
            { value: 'operators', label: t('perf.operators'), count: data.operators.length },
            { value: 'registrators', label: t('perf.registrators'), count: data.registrators.length },
          ]}
          value={kind}
          onChange={setKind}
        />
        <p className="text-xs text-fg-muted">{t('perf.click_row')}</p>
      </div>
      <TableContainer bare maxHeightClass="max-h-[70vh]">
        <Table>
          <Thead>
            <Tr>
              {head('fullName', t('perf.employee'), 'left')}
              {head('deals', t('perf.deals'))}
              {head('approvalRate', t('perf.approval_rate'))}
              {head('rejected', t('perf.rejected'))}
              {head('success', t('perf.success'))}
              {head('successRate', t('perf.success_rate'))}
              {head('withdrawn', t('perf.withdrawn'))}
              {head('profit', t('perf.profit'))}
              {head('stale', t('perf.stale_short'))}
              {head('fixedByAdmin', t('perf.fixed_short'))}
              {head('penalty', t('perf.penalty'))}
              {head('salary', t('perf.col_salary'))}
              {hasMeta && head('metaCps', t('perf.meta_cps'))}
            </Tr>
          </Thead>
          <Tbody>
            {rows.length === 0 && <TableEmpty colSpan={cols} title={t('perf.no_data')} />}
            {rows.map((b) => (
              <Tr key={b.userId} clickable onClick={() => onOpen(b)}>
                <Td>
                  <p className="font-semibold text-fg">{b.fullName}</p>
                  {b.team && <p className="text-xs text-fg-muted">{b.team}</p>}
                </Td>
                <Td align="right" numeric>
                  {num(b.deals)}
                </Td>
                <Td align="right" numeric>
                  {pct(b.approvalRate)}
                </Td>
                <Td align="right" numeric className={cn(b.rejected > 0 && 'text-danger')}>
                  {num(b.rejected)}
                </Td>
                <Td align="right" numeric>
                  {num(b.success)}
                </Td>
                <Td align="right" numeric>
                  {pct(b.successRate)}
                </Td>
                <Td align="right" numeric className="font-semibold">
                  {money(b.withdrawn)}
                </Td>
                <Td align="right" numeric>
                  {b.profit === null ? '—' : money(b.profit)}
                </Td>
                <Td align="right" numeric className={cn(b.stale > 0 && 'text-warning')}>
                  {num(b.stale)}
                </Td>
                <Td align="right" numeric className={cn(b.fixedByAdmin > 0 && 'text-warning')}>
                  {num(b.fixedByAdmin)}
                </Td>
                <Td align="right" numeric className={cn(b.penalty > 0 && 'text-danger')}>
                  {money(b.penalty)}
                </Td>
                <Td align="right" numeric className="font-semibold">
                  {b.salary ? money(b.salary.total) : '—'}
                </Td>
                {hasMeta && (
                  <Td align="right" numeric>
                    {b.meta?.costPerSuccess != null ? money(b.meta.costPerSuccess) : '—'}
                  </Td>
                )}
              </Tr>
            ))}
          </Tbody>
        </Table>
      </TableContainer>
    </Card>
  );
};
