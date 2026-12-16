import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Card, CardHeader, LoadingBlock, SegmentedControl, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, cn } from '../ui';
import { formatDateTime } from '../../utils/format';
import { DailyChart } from './DailyChart';
import { OperatorCharts } from './OperatorCharts';
import {
  AgentRow,
  DailyPoint,
  ErrorLine,
  ExcelButton,
  Notice,
  Params,
  T,
  fmtHours,
  fmtNum,
  fmtPct,
  fmtUsd,
  romiTone,
  useMeta,
} from './shared';

interface SummaryData {
  rows: AgentRow[];
  noAgent: AgentRow | null;
  total: AgentRow;
  daily: DailyPoint[];
  missingFx: number;
  accounts: { name: string; adAccountId: string; lastSyncOkAt: string | null; lastSyncError: string | null; isActive: boolean }[];
  tokenConfigured: boolean;
}

/** Jadval ustunlari: sarlavha kaliti, qiymat (saralash uchun) va ko'rinish */
type Col = { key: string; label: string; get: (r: AgentRow) => number | null; show: (r: AgentRow) => React.ReactNode; tone?: (r: AgentRow) => string };

type Cur = 'UZS' | 'USD';

/** Narx ustuni: so'mda — serverdagi qiymat (xarajat MB kursida so'mga aylantirilgan); $ da — kabinetning $ xarajati / soni */
function costCell(cur: Cur, uzs: number | null | undefined, usdSpend: number | undefined, count: number | null | undefined) {
  if (cur === 'UZS') return uzs ?? null;
  if (usdSpend == null || !count) return null;
  return Math.round((usdSpend / count) * 100) / 100;
}
const fmtCost = (cur: Cur, v: number | null) =>
  cur === 'USD' ? (v == null ? '—' : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`) : fmtNum(v);

function useCols(t: T, cur: Cur): Col[] {
  const cost = (key: string, label: string, uzs: (r: AgentRow) => number | null | undefined, count: (r: AgentRow) => number | null | undefined): Col => ({
    key,
    label: `${label}, ${cur === 'USD' ? '$' : t('target.cur_uzs')}`,
    get: (r) => costCell(cur, uzs(r), r.spendCur.USD, count(r)),
    show: (r) => fmtCost(cur, costCell(cur, uzs(r), r.spendCur.USD, count(r))),
  });
  return useMemo(
    () => [
      { key: 'spendUsd', label: t('target.col_spend_usd'), get: (r) => r.spendCur.USD ?? null, show: (r) => fmtUsd(r.spendCur) },
      { key: 'spend', label: t('target.col_spend_uzs'), get: (r) => r.counts.spend, show: (r) => fmtNum(r.counts.spend) },
      { key: 'impressions', label: t('target.col_impressions'), get: (r) => r.counts.impressions, show: (r) => fmtNum(r.counts.impressions) },
      { key: 'clicks', label: t('target.col_clicks'), get: (r) => r.counts.clicks, show: (r) => fmtNum(r.counts.clicks) },
      { key: 'ctr', label: 'CTR', get: (r) => r.metrics.ctr, show: (r) => fmtPct(r.metrics.ctr) },
      { key: 'metaLeads', label: t('target.col_meta_leads'), get: (r) => r.counts.metaLeads ?? null, show: (r) => fmtNum(r.counts.metaLeads ?? 0) },
      cost('cpml', t('target.col_cost_meta_lead'), (r) => r.metrics.costPerMetaLead, (r) => r.counts.metaLeads),
      { key: 'opOrders', label: t('target.col_op_orders'), get: (r) => r.counts.opOrders ?? null, show: (r) => fmtNum(r.counts.opOrders ?? 0) },
      { key: 'opConv', label: t('target.col_op_conv'), get: (r) => r.metrics.opConv ?? null, show: (r) => fmtPct(r.metrics.opConv ?? null) },
      cost('opCost', t('target.col_op_cost'), (r) => r.metrics.costPerOpOrder, (r) => r.counts.opOrders),
      { key: 'opSuccess', label: t('target.col_op_success'), get: (r) => r.counts.opSuccess ?? null, show: (r) => fmtNum(r.counts.opSuccess ?? 0) },
      { key: 'opSuccessSum', label: t('target.col_op_success_sum'), get: (r) => r.counts.opSuccessSum ?? null, show: (r) => fmtNum(r.counts.opSuccessSum ?? 0) },
      cost('opSuccessCost', t('target.col_op_success_cost'), (r) => r.metrics.costPerOpSuccess, (r) => r.counts.opSuccess),
      { key: 'leads', label: t('target.col_leads'), get: (r) => r.counts.leads, show: (r) => fmtNum(r.counts.leads) },
      cost('cpl', t('target.col_cpl'), (r) => r.metrics.cpl, (r) => r.counts.leads),
      { key: 'applications', label: t('target.col_applications'), get: (r) => r.counts.applications, show: (r) => fmtNum(r.counts.applications) },
      { key: 'approved', label: t('target.col_approved'), get: (r) => r.counts.approved, show: (r) => fmtNum(r.counts.approved) },
      { key: 'success', label: t('target.col_success'), get: (r) => r.counts.success, show: (r) => fmtNum(r.counts.success) },
      { key: 'conv', label: t('target.col_conv'), get: (r) => r.metrics.convLeadClient, show: (r) => fmtPct(r.metrics.convLeadClient) },
      cost('cpa', t('target.col_cost_approved'), (r) => r.metrics.costPerApproved, (r) => r.counts.approved),
      cost('cac', t('target.col_cac'), (r) => r.metrics.cac, (r) => r.counts.success),
      { key: 'profit', label: t('target.col_profit'), get: (r) => r.counts.profit, show: (r) => fmtNum(r.counts.profit) },
      { key: 'agentShare', label: t('target.col_agent_share'), get: (r) => r.counts.agentShare, show: (r) => fmtNum(r.counts.agentShare) },
      {
        key: 'pal',
        label: t('target.col_profit_after'),
        get: (r) => r.metrics.profitAfterAds,
        show: (r) => fmtNum(r.metrics.profitAfterAds),
        tone: (r) => romiTone(r.metrics.profitAfterAds),
      },
      { key: 'romi', label: 'ROMI', get: (r) => r.metrics.romi, show: (r) => fmtPct(r.metrics.romi), tone: (r) => cn('font-semibold', romiTone(r.metrics.romi)) },
      { key: 'speed', label: t('target.col_speed'), get: (r) => r.avgResponseHours, show: (r) => fmtHours(r.avgResponseHours) },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, cur]
  );
}

export const SummaryTab: React.FC<{ params: Params; t: T; onOpenAgent: (agentId: string | null, name: string) => void }> = ({ params, t, onOpenAgent }) => {
  const { data, loading, error } = useMeta<SummaryData>('summary', params, t);
  const [cur, setCur] = useState<Cur>(() => (localStorage.getItem('target.cur') === 'USD' ? 'USD' : 'UZS'));
  const changeCur = (v: Cur) => {
    setCur(v);
    localStorage.setItem('target.cur', v);
  };
  const cols = useCols(t, cur);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'romi', dir: -1 });

  const rows = useMemo(() => {
    if (!data) return [];
    const col = cols.find((c) => c.key === sort.key) || cols[0];
    // null qiymatlar har doim oxirida
    return [...data.rows].sort((a, b) => {
      const x = col.get(a);
      const y = col.get(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (x - y) * sort.dir;
    });
  }, [data, cols, sort]);

  const toggleSort = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: -1 }));

  const renderRow = (r: AgentRow, opts: { total?: boolean; muted?: boolean } = {}) => (
    <Tr
      key={opts.total ? '__total' : r.agentId || '__none'}
      clickable={!opts.total}
      onClick={opts.total ? undefined : () => onOpenAgent(r.agentId, r.agentName)}
      className={cn(opts.total && 'bg-surface-2 font-semibold', opts.muted && 'text-fg-secondary')}
    >
      <Td className="sticky left-0 z-[1] whitespace-nowrap bg-surface font-medium">
        {opts.total ? t('common.total') : r.agentId ? r.agentName : t('target.no_agent')}
        {!opts.total && r.crossDeals > 0 && (
          <span className="ml-1 text-[11px] text-warning" title={t('target.cross_hint')}>
            ({t('target.cross_count', { count: r.crossDeals })})
          </span>
        )}
      </Td>
      {cols.map((c) => (
        <Td key={c.key} align="right" numeric className={c.tone?.(r)}>
          {c.show(r)}
        </Td>
      ))}
    </Tr>
  );

  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          {!data.tokenConfigured && <Notice>{t('target.no_token_banner')}</Notice>}
          {data.missingFx > 0 && <Notice>{t('target.missing_fx', { count: data.missingFx })}</Notice>}
          {data.accounts.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-fg-muted">
              {data.accounts
                .filter((a) => a.isActive)
                .map((a) => (
                  <span key={a.adAccountId}>
                    <span className="font-medium text-fg-secondary">{a.name}</span> · {t('target.last_sync')}: {a.lastSyncOkAt ? formatDateTime(a.lastSyncOkAt) : '—'}
                    {a.lastSyncError && <span className="ml-1 text-danger">({a.lastSyncError})</span>}
                  </span>
                ))}
            </div>
          )}
          <Card padding="none" className="mb-4">
            <CardHeader bordered title={t('target.tab_agents')} description={t('target.agents_note')} actions={
              <div className="flex items-center gap-2">
                <span className="text-xs text-fg-muted">{t('target.cur_prices')}</span>
                <SegmentedControl size="sm" items={[{ value: 'UZS', label: t('target.cur_uzs') }, { value: 'USD', label: '$' }]} value={cur} onChange={(v) => changeCur(v as Cur)} />
                <ExcelButton path="summary" params={params} t={t} name="target-agentlar" />
              </div>
            } />
            <TableContainer bare maxHeightClass="max-h-[65vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th className="sticky left-0 z-[2]">{t('target.col_agent')}</Th>
                    {cols.map((c) => (
                      <Th key={c.key} align="right" className="cursor-pointer select-none hover:text-fg" onClick={() => toggleSort(c.key)}>
                        <span className="inline-flex items-center gap-1">
                          {c.label}
                          {sort.key === c.key && (sort.dir === -1 ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                        </span>
                      </Th>
                    ))}
                  </Tr>
                </Thead>
                <Tbody>
                  {rows.length === 0 && !data.noAgent && <TableEmpty colSpan={cols.length + 1} title={t('target.empty')} />}
                  {rows.map((r) => renderRow(r))}
                  {data.noAgent && renderRow(data.noAgent, { muted: true })}
                  {(rows.length > 0 || data.noAgent) && renderRow(data.total, { total: true })}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
          <Card className="mb-4">
            <CardHeader title={t('target.ch_title')} description={t('target.ch_desc')} />
            <OperatorCharts rows={data.rows} t={t} />
          </Card>
          <Card>
            <CardHeader title={t('target.chart_title')} />
            <DailyChart data={data.daily} t={t} />
          </Card>
        </>
      ) : null}
    </>
  );
};
