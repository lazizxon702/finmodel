import React, { useCallback, useEffect, useState } from 'react';
import { ProviderMonths } from '../components/dds/ProviderMonths';
import axios from 'axios';
import { ArrowLeft, ChevronDown, ChevronRight, Download, FileBarChart } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DateRangeFilter,
  LoadingBlock,
  PageHeader,
  Select,
  Table,
  TableContainer,
  TableEmpty,
  Tabs,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  cn,
  defaultDateRange,
  type DateRangeValue,
} from '../components/ui';
import { formatDate, formatMoney, formatNumber } from '../utils/format';

type TabKey = 'type' | 'counterparty' | 'cheques' | 'unlinked' | 'providers' | 'dealProfit' | 'expectedIn' | 'expectedOut';
type T = (key: string, vars?: Record<string, string | number>) => string;
type Params = Record<string, string | undefined>;

const PATHS: Record<TabKey, string> = {
  type: 'by-type',
  counterparty: 'by-counterparty',
  cheques: 'cheque-profit',
  unlinked: 'unlinked',
  providers: 'providers',
  dealProfit: 'deal-profit',
  expectedIn: 'expected-incomes',
  expectedOut: 'expected-expenses',
};
const ACCOUNTS = ['CASH', 'BANK_CARD', 'SETTLEMENT_ACCOUNT'];
const STATUSES = ['all', 'review', 'confirmed'];

interface TypeData {
  types: { code: string | null; label: string; pnl: boolean; total: number; count: number; subtypes: { name: string | null; total: number; count: number }[] }[];
  totals: { total: number; count: number; pnl: number; nonPnl: number; untyped: number };
}
interface DebtCardRow { id: string; kind: string; title: string | null; amount: number; paid: number; left: number; dueDate: string | null }
interface CpSummary {
  rows: { id: string; name: string; group: string; incomeTotal: number; incomeCount: number; isBuyer: boolean; saleDebt: number | null; theyOwe: number; weOwe: number; capital: number }[];
  totals: { incomeTotal: number; saleDebt: number; theyOwe: number; weOwe: number; capital: number };
}
interface CpDetail {
  counterparty: { id: string; name: string; group: string };
  incomes: {
    id: string; txNumber: string; date: string; typeLabel: string; incomeType: string | null; incomeSubtype: string | null; account: string; amount: number;
    links: { kind: string; dealNumber: number | null; debtCardKind: string | null; amount: number }[];
  }[];
  totalPaid: number;
  buyer: { goodsTaken: number; salesCount: number; paid: number; debtNow: number } | null;
  debtCards: DebtCardRow[];
}
interface ChequeData {
  groups: { providerId: string; providerName: string; storeId: string; storeName: string; count: number; withdrawnLimit: number; profit: number; received: number; waitingCount: number; waitingProfit: number }[];
  deals: { dealId: string; dealNumber: number; date: string; providerId: string; storeId: string; providerName: string; storeName: string; customerName: string | null; withdrawnLimit: number; profit: number; received: number; waiting: boolean }[];
  totals: { count: number; withdrawnLimit: number; profit: number; received: number; waitingCount: number; waitingProfit: number };
}
interface UnlinkedRow { id: string; txNumber: string; date: string; typeLabel: string; incomeType: string | null; counterpartyName: string | null; account: string; amount: number; reviewReason: string | null; description: string | null }
interface UnlinkedData {
  unlinked: UnlinkedRow[];
  review: UnlinkedRow[];
  totals: { unlinkedTotal: number; unlinkedCount: number; reviewTotal: number; reviewCount: number };
}
interface ProvidersData {
  rows: { id: string; name: string; returnPct: number | null; returnPctSet: boolean; count: number; withdrawnLimit: number; expected: number; received: number; difference: number; unpaidCount: number }[];
  totals: { count: number; withdrawnLimit: number; expected: number; received: number; difference: number; unpaidCount: number };
}

/** Hisobotni yuklaydi; `params` o'zgarsa qayta so'raydi */
function useReport<D>(path: string, params: Params, t: T) {
  const [data, setData] = useState<D | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const key = JSON.stringify(params);
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axios.get(`/api/income-reports/${path}`, { params: JSON.parse(key) });
      setData(res.data);
    } catch (e: any) {
      setData(null);
      setError(e?.response?.data?.error || t('incomeReports.load_error'));
    } finally {
      setLoading(false);
    }
  }, [path, key, t]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, loading, error };
}

/** Excel: blob qilib olinadi (avtorizatsiya sarlavhasi bilan), keyin brauzer saqlaydi */
async function downloadXlsx(path: string, params: Params) {
  const res = await axios.get(`/api/income-reports/${path}`, { params: { ...params, format: 'xlsx' }, responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${path}-${[params.startDate, params.endDate].filter(Boolean).join('_') || 'all'}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const ExcelButton: React.FC<{ path: string; params: Params; t: T }> = ({ path, params, t }) => {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await downloadXlsx(path, params);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-2">
      {failed && <span className="text-xs text-danger">{t('incomeReports.excel_error')}</span>}
      <Button variant="secondary" size="sm" onClick={run} loading={busy} leftIcon={<Download className="h-4 w-4" />}>
        Excel
      </Button>
    </div>
  );
};

const ErrorLine: React.FC<{ text: string }> = ({ text }) =>
  text ? (
    <p role="alert" className="mb-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
      {text}
    </p>
  ) : null;

const Money: React.FC<{ value: number | null; className?: string; bold?: boolean }> = ({ value, className, bold }) => (
  <Td align="right" numeric className={cn(bold && 'font-semibold', className)}>
    {value === null ? '—' : formatMoney(value)}
  </Td>
);

const Figure: React.FC<{ label: string; value: string; tone?: string; hint?: string }> = ({ label, value, tone, hint }) => (
  <div>
    <dt className="text-xs text-fg-muted">{label}</dt>
    <dd className={cn('fm-num text-lg font-semibold', tone || 'text-fg')}>{value}</dd>
    {hint && <dd className="text-xs text-fg-muted">{hint}</dd>}
  </div>
);

// ─────────────────────────── 1) Tur bo'yicha ───────────────────────────

const ByTypeTab: React.FC<{ period: Params; t: T }> = ({ period, t }) => {
  const [account, setAccount] = useState('');
  const [status, setStatus] = useState('all');
  const params: Params = { ...period, account: account || undefined, status };
  const { data, loading, error } = useReport<TypeData>(PATHS.type, params, t);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select value={account} onChange={(e) => setAccount(e.target.value)} aria-label={t('accounts.label')} className="w-auto">
          <option value="">{t('incomeReports.all_accounts')}</option>
          {ACCOUNTS.map((a) => (
            <option key={a} value={a}>
              {t(`accounts.${a}`)}
            </option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('incomeReports.col_state')} className="w-auto">
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`incomeReports.status_${s}`)}
            </option>
          ))}
        </Select>
      </div>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          <Card className="mb-4">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 lg:grid-cols-4">
              <Figure label={t('incomeReports.total_income')} value={formatMoney(data.totals.total)} hint={t('incomeReports.count', { count: formatNumber(data.totals.count) })} />
              <Figure label={t('incomeReports.pnl_income')} value={formatMoney(data.totals.pnl)} tone="text-success" />
              <Figure label={t('incomeReports.non_pnl')} value={formatMoney(data.totals.nonPnl)} />
              <Figure label={t('incomeReports.untyped')} value={formatMoney(data.totals.untyped)} tone={data.totals.untyped > 0 ? 'text-warning' : undefined} />
            </dl>
          </Card>
          <Card padding="none">
            <CardHeader bordered title={t('incomeReports.tab_type')} description={t('incomeReports.type_note')} actions={<ExcelButton path={PATHS.type} params={params} t={t} />} />
            <TableContainer bare>
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('incomeReports.col_type')}</Th>
                    <Th>{t('incomeReports.col_pnl')}</Th>
                    <Th align="right">{t('incomeReports.col_count')}</Th>
                    <Th align="right">{t('incomeReports.col_amount')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.types.length === 0 && <TableEmpty colSpan={4} title={t('incomeReports.empty')} />}
                  {data.types.map((ty) => (
                    <React.Fragment key={ty.code || 'none'}>
                      <Tr>
                        <Td className="font-semibold">{ty.code ? ty.label : t('incomeReports.untyped')}</Td>
                        <Td>{ty.code ? <Badge tone={ty.pnl ? 'success' : 'neutral'}>{t(ty.pnl ? 'incomeReports.pnl_yes' : 'incomeReports.pnl_no')}</Badge> : '—'}</Td>
                        <Td align="right" numeric>
                          {formatNumber(ty.count)}
                        </Td>
                        <Money value={ty.total} bold />
                      </Tr>
                      {ty.subtypes
                        .filter((s) => s.name)
                        .map((s) => (
                          <Tr key={`${ty.code}-${s.name}`}>
                            <Td className="pl-8 text-fg-secondary">{s.name}</Td>
                            <Td />
                            <Td align="right" numeric className="text-fg-secondary">
                              {formatNumber(s.count)}
                            </Td>
                            <Money value={s.total} className="text-fg-secondary" />
                          </Tr>
                        ))}
                    </React.Fragment>
                  ))}
                  {data.types.length > 0 && (
                    <Tr>
                      <Td className="font-semibold">{t('common.total')}</Td>
                      <Td />
                      <Td align="right" numeric className="font-semibold">
                        {formatNumber(data.totals.count)}
                      </Td>
                      <Money value={data.totals.total} bold />
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}
    </>
  );
};

// ─────────────────────────── 2) Kontragent bo'yicha ───────────────────────────

const CounterpartyDetail: React.FC<{ id: string; period: Params; t: T; onBack: () => void }> = ({ id, period, t, onBack }) => {
  const params: Params = { ...period, counterpartyId: id };
  const { data, loading, error } = useReport<CpDetail>(PATHS.counterparty, params, t);
  const linkText = (l: CpDetail['incomes'][number]['links'][number]) =>
    l.kind === 'DEAL' ? t('incomeReports.link_deal', { number: l.dealNumber ?? '?' }) : t(`incomeReports.debt_${l.debtCardKind || 'THEY_OWE'}`);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={onBack} leftIcon={<ArrowLeft className="h-4 w-4" />} className="mb-3">
        {t('incomeReports.back_to_list')}
      </Button>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          <Card className="mb-4">
            <p className="mb-3 text-sm font-semibold text-fg">
              {data.counterparty.name} <span className="font-normal text-fg-muted">· {t(`incomeReports.group_${data.counterparty.group}`)}</span>
            </p>
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 lg:grid-cols-4">
              <Figure label={t('incomeReports.cp_paid')} value={formatMoney(data.totalPaid)} tone="text-success" />
              {data.buyer && (
                <>
                  <Figure label={t('incomeReports.cp_goods')} value={formatMoney(data.buyer.goodsTaken)} hint={t('incomeReports.cp_sales', { count: formatNumber(data.buyer.salesCount) })} />
                  <Figure label={t('incomeReports.cp_sale_paid')} value={formatMoney(data.buyer.paid)} />
                  <Figure label={t('incomeReports.cp_debt_now')} value={formatMoney(data.buyer.debtNow)} tone={data.buyer.debtNow > 0 ? 'text-danger' : undefined} />
                </>
              )}
            </dl>
            {data.debtCards.length > 0 && (
              <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
                {data.debtCards.map((c) => (
                  <li key={c.id} className="flex flex-wrap justify-between gap-2">
                    <span className="text-fg-secondary">
                      {t(`incomeReports.debt_${c.kind}`)}
                      {c.title ? ` — ${c.title}` : ''}
                      {c.dueDate ? ` · ${formatDate(c.dueDate)}` : ''}
                    </span>
                    <span className="fm-num font-semibold">{t('incomeReports.card_left', { left: formatMoney(c.left), amount: formatMoney(c.amount) })}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card padding="none">
            <CardHeader bordered title={t('incomeReports.cp_incomes')} actions={<ExcelButton path={PATHS.counterparty} params={params} t={t} />} />
            <TableContainer bare maxHeightClass="max-h-[60vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('incomeReports.col_date')}</Th>
                    <Th>{t('incomeReports.col_tx')}</Th>
                    <Th>{t('incomeReports.col_type')}</Th>
                    <Th>{t('incomeReports.col_account')}</Th>
                    <Th>{t('incomeReports.col_links')}</Th>
                    <Th align="right">{t('incomeReports.col_amount')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.incomes.length === 0 && <TableEmpty colSpan={6} title={t('incomeReports.empty')} />}
                  {data.incomes.map((r) => (
                    <Tr key={r.id}>
                      <Td>{formatDate(r.date)}</Td>
                      <Td>{r.txNumber}</Td>
                      <Td>
                        {r.incomeType ? r.typeLabel : t('incomeReports.untyped')}
                        {r.incomeSubtype ? <span className="text-fg-muted"> · {r.incomeSubtype}</span> : null}
                      </Td>
                      <Td>{t(`accounts.${r.account}`)}</Td>
                      <Td>{r.links.length ? r.links.map((l, i) => <span key={i} className="mr-2 whitespace-nowrap">{linkText(l)}: {formatMoney(l.amount)}</span>) : '—'}</Td>
                      <Money value={r.amount} className="text-success" />
                    </Tr>
                  ))}
                  {data.incomes.length > 0 && (
                    <Tr>
                      <Td className="font-semibold" colSpan={5}>
                        {t('common.total')}
                      </Td>
                      <Money value={data.totalPaid} bold />
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}
    </>
  );
};

const ByCounterpartyTab: React.FC<{ period: Params; t: T }> = ({ period, t }) => {
  const [selected, setSelected] = useState<string | null>(null);
  const [onlyActive, setOnlyActive] = useState(true);
  const { data, loading, error } = useReport<CpSummary>(PATHS.counterparty, period, t);
  if (selected) return <CounterpartyDetail id={selected} period={period} t={t} onBack={() => setSelected(null)} />;
  const rows = (data?.rows || []).filter((r) => !onlyActive || r.incomeTotal > 0 || (r.saleDebt || 0) > 0 || r.theyOwe > 0 || r.weOwe > 0 || r.capital > 0);
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <Card padding="none">
          <CardHeader
            bordered
            title={t('incomeReports.tab_counterparty')}
            description={t('incomeReports.cp_note')}
            actions={
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-fg-secondary">
                  <input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
                  {t('incomeReports.only_nonzero')}
                </label>
                <ExcelButton path={PATHS.counterparty} params={period} t={t} />
              </div>
            }
          />
          <TableContainer bare maxHeightClass="max-h-[65vh]">
            <Table>
              <Thead>
                <Tr>
                  <Th>{t('incomeReports.col_counterparty')}</Th>
                  <Th>{t('incomeReports.col_group')}</Th>
                  <Th align="right">{t('incomeReports.col_period_income')}</Th>
                  <Th align="right">{t('incomeReports.col_sale_debt')}</Th>
                  <Th align="right">{t('incomeReports.debt_THEY_OWE')}</Th>
                  <Th align="right">{t('incomeReports.debt_WE_OWE')}</Th>
                  <Th align="right">{t('incomeReports.debt_CAPITAL')}</Th>
                </Tr>
              </Thead>
              <Tbody>
                {rows.length === 0 && <TableEmpty colSpan={7} title={t('incomeReports.empty')} />}
                {rows.map((r) => (
                  <Tr key={r.id} clickable onClick={() => setSelected(r.id)}>
                    <Td className="font-medium text-accent">{r.name}</Td>
                    <Td>{t(`incomeReports.group_${r.group}`)}</Td>
                    <Money value={r.incomeTotal} />
                    <Money value={r.saleDebt} className={(r.saleDebt || 0) > 0 ? 'text-danger' : undefined} />
                    <Money value={r.theyOwe} />
                    <Money value={r.weOwe} />
                    <Money value={r.capital} />
                  </Tr>
                ))}
                {rows.length > 0 && (
                  <Tr>
                    <Td className="font-semibold" colSpan={2}>
                      {t('common.total')}
                    </Td>
                    <Money value={data.totals.incomeTotal} bold />
                    <Money value={data.totals.saleDebt} bold />
                    <Money value={data.totals.theyOwe} bold />
                    <Money value={data.totals.weOwe} bold />
                    <Money value={data.totals.capital} bold />
                  </Tr>
                )}
              </Tbody>
            </Table>
          </TableContainer>
        </Card>
      ) : null}
    </>
  );
};

// ─────────────────────────── 3) Cheklar foydasi ───────────────────────────

const ChequeProfitTab: React.FC<{ period: Params; t: T }> = ({ period, t }) => {
  const [group, setGroup] = useState<string | null>(null);
  const { data, loading, error } = useReport<ChequeData>(PATHS.cheques, period, t);
  const deals = (data?.deals || []).filter((d) => !group || `${d.providerId}|${d.storeId}` === group);
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          <Card className="mb-4">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 lg:grid-cols-4">
              <Figure label={t('incomeReports.ch_limit')} value={formatMoney(data.totals.withdrawnLimit)} hint={t('incomeReports.cheques', { count: formatNumber(data.totals.count) })} />
              <Figure label={t('incomeReports.ch_profit')} value={formatMoney(data.totals.profit)} />
              <Figure label={t('incomeReports.ch_received')} value={formatMoney(data.totals.received)} tone="text-success" />
              <Figure
                label={t('incomeReports.ch_waiting')}
                value={formatNumber(data.totals.waitingCount)}
                tone={data.totals.waitingCount > 0 ? 'text-warning' : undefined}
                hint={t('incomeReports.ch_waiting_profit', { amount: formatMoney(data.totals.waitingProfit) })}
              />
            </dl>
          </Card>
          <Card padding="none">
            <CardHeader bordered title={t('incomeReports.ch_groups')} description={t('incomeReports.ch_note')} actions={<ExcelButton path={PATHS.cheques} params={period} t={t} />} />
            <TableContainer bare maxHeightClass="max-h-[45vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('incomeReports.col_provider')}</Th>
                    <Th>{t('incomeReports.col_store')}</Th>
                    <Th align="right">{t('incomeReports.col_cheques')}</Th>
                    <Th align="right">{t('incomeReports.col_limit')}</Th>
                    <Th align="right">{t('incomeReports.ch_profit')}</Th>
                    <Th align="right">{t('incomeReports.ch_received')}</Th>
                    <Th align="right">{t('incomeReports.ch_waiting')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.groups.length === 0 && <TableEmpty colSpan={7} title={t('incomeReports.empty')} />}
                  {data.groups.map((g) => {
                    const key = `${g.providerId}|${g.storeId}`;
                    return (
                      <Tr key={key} clickable onClick={() => setGroup(group === key ? null : key)} className={group === key ? 'bg-brand-soft/60' : undefined}>
                        <Td className="font-medium">{g.providerName}</Td>
                        <Td>{g.storeName}</Td>
                        <Td align="right" numeric>
                          {formatNumber(g.count)}
                        </Td>
                        <Money value={g.withdrawnLimit} />
                        <Money value={g.profit} />
                        <Money value={g.received} className="text-success" />
                        <Td align="right" numeric className={g.waitingCount > 0 ? 'text-warning' : undefined}>
                          {formatNumber(g.waitingCount)}
                        </Td>
                      </Tr>
                    );
                  })}
                  {data.groups.length > 0 && (
                    <Tr>
                      <Td className="font-semibold" colSpan={2}>
                        {t('common.total')}
                      </Td>
                      <Td align="right" numeric className="font-semibold">
                        {formatNumber(data.totals.count)}
                      </Td>
                      <Money value={data.totals.withdrawnLimit} bold />
                      <Money value={data.totals.profit} bold />
                      <Money value={data.totals.received} bold />
                      <Td align="right" numeric className="font-semibold">
                        {formatNumber(data.totals.waitingCount)}
                      </Td>
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
          <Card padding="none" className="mt-4">
            <CardHeader
              bordered
              title={t('incomeReports.ch_list')}
              description={group ? t('incomeReports.ch_list_filtered') : undefined}
              actions={
                group ? (
                  <Button variant="ghost" size="sm" onClick={() => setGroup(null)}>
                    {t('incomeReports.show_all')}
                  </Button>
                ) : undefined
              }
            />
            <TableContainer bare maxHeightClass="max-h-[55vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('incomeReports.col_deal')}</Th>
                    <Th>{t('incomeReports.col_date')}</Th>
                    <Th>{t('incomeReports.col_provider')}</Th>
                    <Th>{t('incomeReports.col_store')}</Th>
                    <Th>{t('incomeReports.col_customer')}</Th>
                    <Th align="right">{t('incomeReports.col_limit')}</Th>
                    <Th align="right">{t('incomeReports.ch_profit')}</Th>
                    <Th align="right">{t('incomeReports.ch_received')}</Th>
                    <Th>{t('incomeReports.col_state')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {deals.length === 0 && <TableEmpty colSpan={9} title={t('incomeReports.empty')} />}
                  {deals.map((d) => (
                    <Tr key={d.dealId}>
                      <Td>#{d.dealNumber}</Td>
                      <Td>{formatDate(d.date)}</Td>
                      <Td>{d.providerName}</Td>
                      <Td>{d.storeName}</Td>
                      <Td>{d.customerName || '—'}</Td>
                      <Money value={d.withdrawnLimit} />
                      <Money value={d.profit} />
                      <Money value={d.received} />
                      <Td>
                        <Badge tone={d.waiting ? 'warning' : 'success'}>{t(d.waiting ? 'incomeReports.state_waiting' : 'incomeReports.state_received')}</Badge>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}
    </>
  );
};

// ─────────────────────────── 4) Bog'lanmagan pullar ───────────────────────────

const UnlinkedTable: React.FC<{ rows: UnlinkedRow[]; total: number; showReason?: boolean; t: T }> = ({ rows, total, showReason, t }) => (
  <TableContainer bare maxHeightClass="max-h-[50vh]">
    <Table>
      <Thead>
        <Tr>
          <Th>{t('incomeReports.col_date')}</Th>
          <Th>{t('incomeReports.col_tx')}</Th>
          <Th>{t('incomeReports.col_type')}</Th>
          <Th>{t('incomeReports.col_counterparty')}</Th>
          <Th>{t('incomeReports.col_account')}</Th>
          <Th>{t(showReason ? 'incomeReports.col_reason' : 'incomeReports.col_note')}</Th>
          <Th align="right">{t('incomeReports.col_amount')}</Th>
        </Tr>
      </Thead>
      <Tbody>
        {rows.length === 0 && <TableEmpty colSpan={7} title={t('incomeReports.empty')} />}
        {rows.map((r) => (
          <Tr key={r.id}>
            <Td>{formatDate(r.date)}</Td>
            <Td>{r.txNumber}</Td>
            <Td>{r.incomeType ? r.typeLabel : t('incomeReports.untyped')}</Td>
            <Td>{r.counterpartyName || '—'}</Td>
            <Td>{t(`accounts.${r.account}`)}</Td>
            <Td className="max-w-[22rem] text-fg-secondary">{(showReason ? r.reviewReason : r.description) || '—'}</Td>
            <Money value={r.amount} />
          </Tr>
        ))}
        {rows.length > 0 && (
          <Tr>
            <Td className="font-semibold" colSpan={6}>
              {t('common.total')}
            </Td>
            <Money value={total} bold />
          </Tr>
        )}
      </Tbody>
    </Table>
  </TableContainer>
);

const UnlinkedTab: React.FC<{ period: Params; t: T }> = ({ period, t }) => {
  const { data, loading, error } = useReport<UnlinkedData>(PATHS.unlinked, period, t);
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          <Card padding="none">
            <CardHeader
              bordered
              title={t('incomeReports.un_title', { count: formatNumber(data.totals.unlinkedCount), amount: formatMoney(data.totals.unlinkedTotal) })}
              description={t('incomeReports.un_note')}
              actions={<ExcelButton path={PATHS.unlinked} params={period} t={t} />}
            />
            <UnlinkedTable rows={data.unlinked} total={data.totals.unlinkedTotal} t={t} />
          </Card>
          <Card padding="none" className="mt-4">
            <CardHeader
              bordered
              title={t('incomeReports.review_title', { count: formatNumber(data.totals.reviewCount), amount: formatMoney(data.totals.reviewTotal) })}
              description={t('incomeReports.review_note')}
            />
            <UnlinkedTable rows={data.review} total={data.totals.reviewTotal} showReason t={t} />
          </Card>
        </>
      ) : null}
    </>
  );
};

// ─────────────────────────── 5) Provayderlar ───────────────────────────

const ProvidersTab: React.FC<{ period: Params; t: T }> = ({ period, t }) => {
  const { data, loading, error } = useReport<ProvidersData>(PATHS.providers, period, t);
  return (
    <>
      <Card>
        <h3 className="mb-3 text-sm font-semibold">{t('incomeDirectory.tab_months')}</h3>
        <ProviderMonths />
      </Card>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <Card padding="none">
          <CardHeader bordered title={t('incomeReports.tab_providers')} description={t('incomeReports.prov_note')} actions={<ExcelButton path={PATHS.providers} params={period} t={t} />} />
          <TableContainer bare maxHeightClass="max-h-[65vh]">
            <Table>
              <Thead>
                <Tr>
                  <Th>{t('incomeReports.col_provider')}</Th>
                  <Th>{t('incomeReports.col_pct')}</Th>
                  <Th align="right">{t('incomeReports.col_cheques')}</Th>
                  <Th align="right">{t('incomeReports.col_limit')}</Th>
                  <Th align="right">{t('incomeReports.col_expected')}</Th>
                  <Th align="right">{t('incomeReports.ch_received')}</Th>
                  <Th align="right">{t('incomeReports.col_diff')}</Th>
                  <Th align="right">{t('incomeReports.col_unpaid')}</Th>
                </Tr>
              </Thead>
              <Tbody>
                {data.rows.length === 0 && <TableEmpty colSpan={8} title={t('incomeReports.prov_empty')} />}
                {data.rows.map((r) => (
                  <Tr key={r.id}>
                    <Td className="font-medium">{r.name}</Td>
                    <Td>{r.returnPctSet && r.returnPct ? `${Math.round(r.returnPct * 10000) / 100}%` : <Badge tone="warning">{t('incomeReports.pct_missing')}</Badge>}</Td>
                    <Td align="right" numeric>
                      {formatNumber(r.count)}
                    </Td>
                    <Money value={r.withdrawnLimit} />
                    <Money value={r.expected} />
                    <Money value={r.received} className="text-success" />
                    <Money value={r.difference} className={r.difference > 0 ? 'text-danger' : undefined} />
                    <Td align="right" numeric>
                      {formatNumber(r.unpaidCount)}
                    </Td>
                  </Tr>
                ))}
                {data.rows.length > 0 && (
                  <Tr>
                    <Td className="font-semibold" colSpan={2}>
                      {t('common.total')}
                    </Td>
                    <Td align="right" numeric className="font-semibold">
                      {formatNumber(data.totals.count)}
                    </Td>
                    <Money value={data.totals.withdrawnLimit} bold />
                    <Money value={data.totals.expected} bold />
                    <Money value={data.totals.received} bold />
                    <Money value={data.totals.difference} bold />
                    <Td align="right" numeric className="font-semibold">
                      {formatNumber(data.totals.unpaidCount)}
                    </Td>
                  </Tr>
                )}
              </Tbody>
            </Table>
          </TableContainer>
        </Card>
      ) : null}
    </>
  );
};

// ─────────────────────────── 6–8) TZ «прибыль по чекам» (13.12.2026) ───────────────────────────

type MoneyStatus = 'WAIT' | 'PARTIAL' | 'RECEIVED' | 'CLOSED';
interface Margin { count?: number; buyout: number; price: number; sum?: number; pct: number | null; level?: 'RED' | 'YELLOW' | 'OK' }
interface ProfitDealRow {
  id: string; dealNumber: number; date: string; storeName: string; providerName: string; agencyName: string; agentName: string; counterparty: string;
  scheme: 'PERCENT' | 'MINUS' | 'GOODS' | 'DAFTAR' | null; L: number; K: number; A: number; shareAmount: number; estimated: boolean;
  received: number; agentPaid: number; shareLeft: number; agentLeft: number; expectedProfit: number; grossProfit: number | null; netProfit: number | null;
  status: MoneyStatus; check: boolean; margin: Margin; daysWaiting?: number; overdue?: boolean;
}
interface ProfitSums { count: number; L: number; K: number; A: number; D: number; received: number; agentPaid: number; expected: number; gross: number; net: number; pctOfL: number; margin: Margin }
interface DealProfitData {
  total: ProfitSums;
  providers: (ProfitSums & { provider: string; stores: (ProfitSums & { store: string; deals: ProfitDealRow[] })[] })[];
  buyers: { buyer: string; count: number; price: number; buyout: number; pct: number | null }[];
}
interface ExpectedInData {
  total: { count: number; expected: number; received: number; left: number; overdue: number; advance: number };
  counterparties: { counterparty: string; count: number; expected: number; received: number; left: number; overdue: number; maxDays: number; advance: number; deals: ProfitDealRow[] }[];
}
interface ExpSums { count: number; accrued: number; paid: number; left: number; leftShareReceived: number }
interface ExpectedOutData {
  total: ExpSums;
  agencies: (ExpSums & { agency: string; agents: (ExpSums & { agent: string; deals: ProfitDealRow[] })[] })[];
  check: number[];
}

const STATUS_TONE: Record<MoneyStatus, 'warning' | 'info' | 'success' | 'neutral'> = { WAIT: 'warning', PARTIAL: 'info', RECEIVED: 'success', CLOSED: 'neutral' };

/** Marja foizi: manfiy — qizil, 5% dan kam — sariq */
const marginTone = (pct: number | null | undefined) => (pct === null || pct === undefined ? undefined : pct < 0 ? 'text-danger' : pct < 5 ? 'text-warning' : 'text-success');
const pctText = (pct: number | null | undefined) => (pct === null || pct === undefined ? '—' : `${pct}%`);

/** Ochiladigan qatorlar uchun kalitlar to'plami */
function useExpanded() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  return { has: (k: string) => open.has(k), toggle };
}

const Caret: React.FC<{ open: boolean }> = ({ open }) =>
  open ? <ChevronDown className="mr-1 inline h-3.5 w-3.5" /> : <ChevronRight className="mr-1 inline h-3.5 w-3.5" />;

const DealLabel: React.FC<{ d: ProfitDealRow; t: T; extra?: string }> = ({ d, t, extra }) => (
  <span className="whitespace-nowrap">
    #{d.dealNumber} <span className="text-fg-muted">· {formatDate(d.date)}</span>
    {extra ? <span className="text-fg-muted"> · {extra}</span> : null}
    {d.scheme && <span className="ml-1 text-fg-muted">· {t(`incomeReports.scheme_${d.scheme}`)}</span>}
    <Badge size="sm" tone={STATUS_TONE[d.status]} className="ml-1">
      {t(`incomeReports.mstatus_${d.status}`)}
    </Badge>
  </span>
);

const AllToggle: React.FC<{ value: boolean; onChange: (v: boolean) => void; t: T }> = ({ value, onChange, t }) => (
  <label className="flex items-center gap-2 text-xs text-fg-secondary">
    <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
    {t('incomeReports.show_closed')}
  </label>
);

/** 6) Cheklar foydasi (sxema): provayder → do'kon → chek */
const DealProfitTab: React.FC<{ period: Params; t: T }> = ({ period, t }) => {
  const { data, loading, error } = useReport<DealProfitData>(PATHS.dealProfit, period, t);
  const ex = useExpanded();
  const sumCells = (s: ProfitSums, bold?: boolean) => (
    <>
      <Td align="right" numeric className={cn(bold && 'font-semibold')}>
        {formatNumber(s.count)}
      </Td>
      <Money value={s.L} bold={bold} />
      <Money value={s.K} bold={bold} />
      <Money value={s.A} bold={bold} />
      <Money value={s.D} bold={bold} />
      <Money value={s.received} bold={bold} className="text-success" />
      <Money value={s.expected} bold={bold} />
      <Money value={s.gross} bold={bold} />
      <Money value={s.net} bold={bold} />
      <Td align="right" numeric className={cn(bold && 'font-semibold')}>
        {s.pctOfL}%
      </Td>
      <Td align="right" numeric className={cn(bold && 'font-semibold', marginTone(s.margin.pct))}>
        {pctText(s.margin.pct)}
      </Td>
    </>
  );
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          <Card className="mb-4">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 lg:grid-cols-4">
              <Figure label={t('incomeReports.dp_L')} value={formatMoney(data.total.L)} hint={t('incomeReports.cheques', { count: formatNumber(data.total.count) })} />
              <Figure label={t('incomeReports.dp_D')} value={formatMoney(data.total.D)} hint={t('incomeReports.dp_received_hint', { amount: formatMoney(data.total.received) })} />
              <Figure label={t('incomeReports.dp_expected')} value={formatMoney(data.total.expected)} hint={t('incomeReports.dp_pct_hint', { pct: data.total.pctOfL })} />
              <Figure
                label={t('incomeReports.dp_net')}
                value={formatMoney(data.total.net)}
                tone="text-success"
                hint={t('incomeReports.dp_gross_hint', { amount: formatMoney(data.total.gross) })}
              />
              <Figure label={t('incomeReports.dp_K')} value={formatMoney(data.total.K)} />
              <Figure label={t('incomeReports.dp_A')} value={formatMoney(data.total.A)} hint={t('incomeReports.dp_agent_paid_hint', { amount: formatMoney(data.total.agentPaid) })} />
              <Figure
                label={t('incomeReports.dp_margin')}
                value={pctText(data.total.margin.pct)}
                tone={marginTone(data.total.margin.pct)}
                hint={t('incomeReports.dp_margin_hint', { count: formatNumber(data.total.margin.count || 0) })}
              />
            </dl>
          </Card>
          <Card padding="none">
            <CardHeader
              bordered
              title={t('incomeReports.tab_dealProfit')}
              description={t('incomeReports.dp_note')}
              actions={<ExcelButton path={PATHS.dealProfit} params={period} t={t} />}
            />
            <TableContainer bare maxHeightClass="max-h-[65vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('incomeReports.dp_col_name')}</Th>
                    <Th align="right">{t('incomeReports.col_cheques')}</Th>
                    <Th align="right">L</Th>
                    <Th align="right">K</Th>
                    <Th align="right">A</Th>
                    <Th align="right">D</Th>
                    <Th align="right">{t('incomeReports.ch_received')}</Th>
                    <Th align="right">{t('incomeReports.dp_expected')}</Th>
                    <Th align="right">{t('incomeReports.dp_gross')}</Th>
                    <Th align="right">{t('incomeReports.dp_net')}</Th>
                    <Th align="right">{t('incomeReports.dp_pct')}</Th>
                    <Th align="right">{t('incomeReports.dp_margin')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.providers.length === 0 && <TableEmpty colSpan={12} title={t('incomeReports.empty')} />}
                  {data.providers.map((p) => {
                    const pk = `p:${p.provider}`;
                    return (
                      <React.Fragment key={pk}>
                        <Tr clickable onClick={() => ex.toggle(pk)}>
                          <Td className="font-semibold">
                            <Caret open={ex.has(pk)} />
                            {p.provider || '—'}
                          </Td>
                          {sumCells(p, true)}
                        </Tr>
                        {ex.has(pk) &&
                          p.stores.map((s) => {
                            const sk = `${pk}|${s.store}`;
                            return (
                              <React.Fragment key={sk}>
                                <Tr clickable onClick={() => ex.toggle(sk)}>
                                  <Td className="pl-8 font-medium">
                                    <Caret open={ex.has(sk)} />
                                    {s.store || '—'}
                                  </Td>
                                  {sumCells(s)}
                                </Tr>
                                {ex.has(sk) &&
                                  s.deals.map((d) => (
                                    <Tr key={d.id} className="text-xs">
                                      <Td className="pl-14">
                                        <DealLabel d={d} t={t} />
                                      </Td>
                                      <Td />
                                      <Money value={d.L} />
                                      <Money value={d.K} />
                                      <Money value={d.A} />
                                      <Td align="right" numeric>
                                        {formatMoney(d.shareAmount)}
                                        {d.estimated && (
                                          <Badge size="sm" tone="warning" className="ml-1">
                                            {t('incomeReports.dp_estimated')}
                                          </Badge>
                                        )}
                                      </Td>
                                      <Money value={d.received} className="text-success" />
                                      <Money value={d.expectedProfit} />
                                      <Money value={d.grossProfit} />
                                      <Money value={d.netProfit} />
                                      <Td />
                                      <Td align="right" numeric className={marginTone(d.margin.pct)} title={t('incomeReports.dp_margin_title', { price: formatMoney(d.margin.price), buyout: formatMoney(d.margin.buyout) })}>
                                        {pctText(d.margin.pct)}
                                      </Td>
                                    </Tr>
                                  ))}
                              </React.Fragment>
                            );
                          })}
                      </React.Fragment>
                    );
                  })}
                  {data.providers.length > 0 && (
                    <Tr>
                      <Td className="font-semibold">{t('common.total')}</Td>
                      {sumCells(data.total, true)}
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
          <Card padding="none" className="mt-4">
            <CardHeader bordered title={t('incomeReports.dp_buyers')} description={t('incomeReports.dp_buyers_note')} />
            <TableContainer bare maxHeightClass="max-h-[45vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('incomeReports.dp_buyer')}</Th>
                    <Th align="right">{t('incomeReports.col_cheques')}</Th>
                    <Th align="right">{t('incomeReports.dp_price')}</Th>
                    <Th align="right">{t('incomeReports.dp_buyout')}</Th>
                    <Th align="right">{t('incomeReports.dp_margin')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.buyers.length === 0 && <TableEmpty colSpan={5} title={t('incomeReports.empty')} />}
                  {data.buyers.map((b) => (
                    <Tr key={b.buyer}>
                      <Td className="font-medium">{b.buyer}</Td>
                      <Td align="right" numeric>
                        {formatNumber(b.count)}
                      </Td>
                      <Money value={b.price} />
                      <Money value={b.buyout} />
                      <Td align="right" numeric className={cn('font-semibold', marginTone(b.pct))}>
                        {pctText(b.pct)}
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}
    </>
  );
};

/** 7) Kutilgan kirimlar: kontragent → chek */
const ExpectedIncomesTab: React.FC<{ period: Params; t: T }> = ({ period, t }) => {
  const [all, setAll] = useState(false);
  const params: Params = { ...period, all: all ? '1' : undefined };
  const { data, loading, error } = useReport<ExpectedInData>(PATHS.expectedIn, params, t);
  const ex = useExpanded();
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          <Card className="mb-4">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 lg:grid-cols-3">
              <Figure label={t('incomeReports.ei_expected')} value={formatMoney(data.total.expected)} hint={t('incomeReports.cheques', { count: formatNumber(data.total.count) })} />
              <Figure label={t('incomeReports.ch_received')} value={formatMoney(data.total.received)} tone="text-success" />
              <Figure label={t('incomeReports.ei_left')} value={formatMoney(data.total.left)} tone={data.total.left > 0 ? 'text-warning' : undefined} />
              <Figure label={t('incomeReports.ei_overdue')} value={formatMoney(data.total.overdue)} tone={data.total.overdue > 0 ? 'text-danger' : undefined} />
              <Figure label={t('incomeReports.ei_advance')} value={formatMoney(data.total.advance)} hint={t('incomeReports.ei_advance_hint')} />
            </dl>
          </Card>
          <Card padding="none">
            <CardHeader
              bordered
              title={t('incomeReports.tab_expectedIn')}
              description={t('incomeReports.ei_note')}
              actions={
                <div className="flex flex-wrap items-center gap-3">
                  <AllToggle value={all} onChange={setAll} t={t} />
                  <ExcelButton path={PATHS.expectedIn} params={params} t={t} />
                </div>
              }
            />
            <TableContainer bare maxHeightClass="max-h-[65vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('incomeReports.col_counterparty')}</Th>
                    <Th align="right">{t('incomeReports.col_cheques')}</Th>
                    <Th align="right">{t('incomeReports.ei_expected')}</Th>
                    <Th align="right">{t('incomeReports.ch_received')}</Th>
                    <Th align="right">{t('incomeReports.ei_left')}</Th>
                    <Th align="right">{t('incomeReports.ei_overdue')}</Th>
                    <Th align="right">{t('incomeReports.ei_days')}</Th>
                    <Th align="right">{t('incomeReports.ei_advance')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.counterparties.length === 0 && <TableEmpty colSpan={8} title={t('incomeReports.empty')} />}
                  {data.counterparties.map((c) => {
                    const k = c.counterparty;
                    return (
                      <React.Fragment key={k}>
                        <Tr clickable onClick={() => ex.toggle(k)}>
                          <Td className="font-semibold">
                            <Caret open={ex.has(k)} />
                            {c.counterparty}
                          </Td>
                          <Td align="right" numeric>
                            {formatNumber(c.count)}
                          </Td>
                          <Money value={c.expected} />
                          <Money value={c.received} className="text-success" />
                          <Money value={c.left} bold />
                          <Money value={c.overdue} className={c.overdue > 0 ? 'font-semibold text-danger' : undefined} />
                          <Td align="right" numeric>
                            {formatNumber(c.maxDays)}
                          </Td>
                          <Money value={c.advance} />
                        </Tr>
                        {ex.has(k) &&
                          c.deals.map((d) => (
                            <Tr key={d.id} className={cn('text-xs', d.overdue && 'bg-danger-soft/40')}>
                              <Td className="pl-8">
                                <DealLabel d={d} t={t} extra={[d.storeName, d.providerName].filter(Boolean).join(' / ')} />
                              </Td>
                              <Td />
                              <Money value={d.shareAmount} />
                              <Money value={d.received} className="text-success" />
                              <Money value={d.shareLeft} />
                              <Td align="right">
                                {d.overdue ? (
                                  <Badge size="sm" tone="danger">
                                    {t('incomeReports.ei_overdue_badge')}
                                  </Badge>
                                ) : (
                                  '—'
                                )}
                              </Td>
                              <Td align="right" numeric className={d.overdue ? 'font-semibold text-danger' : undefined}>
                                {formatNumber(d.daysWaiting ?? 0)}
                              </Td>
                              <Td />
                            </Tr>
                          ))}
                      </React.Fragment>
                    );
                  })}
                  {data.counterparties.length > 0 && (
                    <Tr>
                      <Td className="font-semibold">{t('common.total')}</Td>
                      <Td align="right" numeric className="font-semibold">
                        {formatNumber(data.total.count)}
                      </Td>
                      <Money value={data.total.expected} bold />
                      <Money value={data.total.received} bold />
                      <Money value={data.total.left} bold />
                      <Money value={data.total.overdue} bold />
                      <Td />
                      <Money value={data.total.advance} bold />
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}
    </>
  );
};

/** 8) Kutilgan chiqimlar: agentlik → agent → chek (agent ulushi qarzimiz) */
const ExpectedExpensesTab: React.FC<{ period: Params; t: T }> = ({ period, t }) => {
  const [all, setAll] = useState(false);
  const params: Params = { ...period, all: all ? '1' : undefined };
  const { data, loading, error } = useReport<ExpectedOutData>(PATHS.expectedOut, params, t);
  const ex = useExpanded();
  const sums = (s: ExpSums, bold?: boolean) => (
    <>
      <Td align="right" numeric className={cn(bold && 'font-semibold')}>
        {formatNumber(s.count)}
      </Td>
      <Money value={s.accrued} bold={bold} />
      <Money value={s.paid} bold={bold} className="text-success" />
      <Money value={s.left} bold={bold} className={s.left > 0 ? 'text-warning' : undefined} />
      <Money value={s.leftShareReceived} bold={bold} className={s.leftShareReceived > 0 ? 'text-danger' : undefined} />
    </>
  );
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <>
          <Card className="mb-4">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 lg:grid-cols-4">
              <Figure label={t('incomeReports.ee_accrued')} value={formatMoney(data.total.accrued)} hint={t('incomeReports.cheques', { count: formatNumber(data.total.count) })} />
              <Figure label={t('incomeReports.ee_paid')} value={formatMoney(data.total.paid)} tone="text-success" />
              <Figure label={t('incomeReports.ee_left')} value={formatMoney(data.total.left)} tone={data.total.left > 0 ? 'text-warning' : undefined} />
              <Figure label={t('incomeReports.ee_left_received')} value={formatMoney(data.total.leftShareReceived)} tone={data.total.leftShareReceived > 0 ? 'text-danger' : undefined} hint={t('incomeReports.ee_left_received_hint')} />
            </dl>
            {data.check.length > 0 && (
              <p className="mt-3 rounded-control bg-warning-soft px-3 py-2 text-xs text-warning">
                {t('incomeReports.ee_check', { list: data.check.map((n) => `#${n}`).join(', ') })}
              </p>
            )}
          </Card>
          <Card padding="none">
            <CardHeader
              bordered
              title={t('incomeReports.tab_expectedOut')}
              description={t('incomeReports.ee_note')}
              actions={
                <div className="flex flex-wrap items-center gap-3">
                  <AllToggle value={all} onChange={setAll} t={t} />
                  <ExcelButton path={PATHS.expectedOut} params={params} t={t} />
                </div>
              }
            />
            <TableContainer bare maxHeightClass="max-h-[65vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('incomeReports.ee_col_name')}</Th>
                    <Th align="right">{t('incomeReports.col_cheques')}</Th>
                    <Th align="right">{t('incomeReports.ee_accrued')}</Th>
                    <Th align="right">{t('incomeReports.ee_paid')}</Th>
                    <Th align="right">{t('incomeReports.ee_left')}</Th>
                    <Th align="right">{t('incomeReports.ee_left_received')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.agencies.length === 0 && <TableEmpty colSpan={6} title={t('incomeReports.empty')} />}
                  {data.agencies.map((a) => {
                    const ak = `a:${a.agency}`;
                    return (
                      <React.Fragment key={ak}>
                        <Tr clickable onClick={() => ex.toggle(ak)}>
                          <Td className="font-semibold">
                            <Caret open={ex.has(ak)} />
                            {a.agency}
                          </Td>
                          {sums(a, true)}
                        </Tr>
                        {ex.has(ak) &&
                          a.agents.map((g) => {
                            const gk = `${ak}|${g.agent}`;
                            return (
                              <React.Fragment key={gk}>
                                <Tr clickable onClick={() => ex.toggle(gk)}>
                                  <Td className="pl-8 font-medium">
                                    <Caret open={ex.has(gk)} />
                                    {g.agent}
                                  </Td>
                                  {sums(g)}
                                </Tr>
                                {ex.has(gk) &&
                                  g.deals.map((d) => (
                                    <Tr key={d.id} className="text-xs">
                                      <Td className="pl-14">
                                        <DealLabel d={d} t={t} extra={[d.storeName, d.providerName].filter(Boolean).join(' / ')} />
                                        {d.check && (
                                          <Badge size="sm" tone="warning" className="ml-1">
                                            {t('incomeReports.ee_check_badge')}
                                          </Badge>
                                        )}
                                      </Td>
                                      <Td />
                                      <Money value={d.A} />
                                      <Money value={d.agentPaid} className="text-success" />
                                      <Money value={d.agentLeft} />
                                      <Td align="right">
                                        {d.status === 'RECEIVED' || d.status === 'CLOSED' ? (
                                          <Badge size="sm" tone="success">
                                            {t('incomeReports.ee_share_in')}
                                          </Badge>
                                        ) : (
                                          '—'
                                        )}
                                      </Td>
                                    </Tr>
                                  ))}
                              </React.Fragment>
                            );
                          })}
                      </React.Fragment>
                    );
                  })}
                  {data.agencies.length > 0 && (
                    <Tr>
                      <Td className="font-semibold">{t('common.total')}</Td>
                      {sums(data.total, true)}
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}
    </>
  );
};

/**
 * Kirim hisobotlari (Kirim TZ, 11.12.2026): tur bo'yicha, kontragent bo'yicha, cheklar foydasi, bog'lanmagan pullar, provayderlar.
 * Hammasi faqat o'qiydi; storno va ichki o'tkazmalar yig'indiga kirmaydi. Har bir yorliqda Excel tugmasi.
 */
export const IncomeReportsPage: React.FC = () => {
  const { t } = useTranslation();
  const [range, setRange] = useState<DateRangeValue>(() => defaultDateRange('month'));
  const [tab, setTab] = useState<TabKey>('type');
  const period: Params = { startDate: range.startDate || undefined, endDate: range.endDate || undefined };
  const tabs = (Object.keys(PATHS) as TabKey[]).map((k) => ({ value: k, label: t(`incomeReports.tab_${k}`) }));
  return (
    <div>
      <PageHeader icon={<FileBarChart />} title={t('title.income_reports')} description={t('incomeReports.subtitle')} />
      <div className="mb-4">
        <DateRangeFilter value={range} onChange={setRange} />
      </div>
      <Tabs items={tabs} value={tab} onChange={setTab} className="mb-4" ariaLabel={t('title.income_reports')} />
      {tab === 'type' && <ByTypeTab period={period} t={t} />}
      {tab === 'counterparty' && <ByCounterpartyTab period={period} t={t} />}
      {tab === 'cheques' && <ChequeProfitTab period={period} t={t} />}
      {tab === 'unlinked' && <UnlinkedTab period={period} t={t} />}
      {tab === 'providers' && <ProvidersTab period={period} t={t} />}
      {tab === 'dealProfit' && <DealProfitTab period={period} t={t} />}
      {tab === 'expectedIn' && <ExpectedIncomesTab period={period} t={t} />}
      {tab === 'expectedOut' && <ExpectedExpensesTab period={period} t={t} />}
    </div>
  );
};

export default IncomeReportsPage;
