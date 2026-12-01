import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CalendarRange, Lock, ArrowDownLeft, ArrowUpRight, Wallet, Layers, Clock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  LoadingBlock,
  PageHeader,
  StatCard,
  Table,
  TableContainer,
  TableEmpty,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  cn,
  type Tone,
} from '../components/ui';
import { formatDate, formatDateTime, formatMoney } from '../utils/format';
import { monthLabel, refreshPeriods, statusOf, usePeriods, type PeriodStatus } from '../services/periods';

interface Summary {
  ym: string;
  status: PeriodStatus;
  income: number;
  expense: number;
  balances: { CASH: number; BANK_CARD: number; SETTLEMENT_ACCOUNT: number; total: number };
  deals: { count: number; withdrawn: number; payout: number; agent: number; profit: number };
  partners: { storeId: string; name: string; balance: number }[];
  trustBalance: number;
  agents?: { accrued: number; paid: number; debt: number };
  lateCount: number;
  lateDds: number;
  lateDeals: number;
}

interface LateRow {
  key: string;
  kind: 'dds' | 'deal';
  date: string;
  enteredAt: string;
  what: string;
  amount: number;
  reason: string | null;
}

const STATUS_TONE: Record<PeriodStatus, Tone> = { OPEN: 'success', REVIEW: 'warning', CLOSED: 'neutral' };

/** Davrlar: oylar ro'yxati, tanlangan oy xulosasi, kechikib kiritilganlar va "Davrni yopish" (faqat admin). */
export const PeriodsPage: React.FC = () => {
  const { t, language } = useTranslation();
  const { user } = useAuth();
  const periods = usePeriods();
  const [ym, setYm] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [late, setLate] = useState<LateRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const [notice, setNotice] = useState('');

  // Boshlang'ich tanlov: tekshiruvdagi oy (yopilishi kerak bo'lgan), bo'lmasa joriy oy
  useEffect(() => {
    if (!periods || ym) return;
    setYm(periods.periods.find((p) => p.status === 'REVIEW')?.ym || periods.current);
  }, [periods, ym]);

  const load = useCallback(async (month: string) => {
    setLoading(true);
    setError('');
    try {
      const [s, l] = await Promise.all([axios.get(`/api/periods/${month}/summary`), axios.get(`/api/periods/${month}/late`)]);
      setSummary(s.data);
      const dds: LateRow[] = (l.data.dds || []).map((d: any) => ({
        key: `dds-${d.id}`,
        kind: 'dds',
        date: d.dateTime,
        enteredAt: d.createdAt,
        what: `${d.txNumber} · ${d.categoryName}${d.sourcePerson ? ` · ${d.sourcePerson}` : ''}`,
        amount: d.type === 'EXPENSE' ? -d.amount : d.amount,
        reason: d.lateReason,
      }));
      const deals: LateRow[] = (l.data.deals || []).map((d: any) => ({
        key: `deal-${d.id}`,
        kind: 'deal',
        date: d.date,
        enteredAt: d.createdAt,
        what: `#${d.dealNumber} · ${d.customerName || '—'}${d.storeName ? ` · ${d.storeName}` : ''}`,
        amount: d.withdrawnLimit,
        reason: d.lateReason,
      }));
      setLate([...dds, ...deals].sort((a, b) => (a.enteredAt < b.enteredAt ? 1 : -1)));
    } catch (e: any) {
      setSummary(null);
      setLate([]);
      setError(e?.response?.data?.error || t('periods.load_error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (ym) load(ym);
  }, [ym, load]);

  const close = async () => {
    if (!ym) return;
    const label = monthLabel(ym, language);
    if (!window.confirm(t('periods.close_confirm', { month: label }))) return;
    setClosing(true);
    setError('');
    try {
      await axios.post(`/api/periods/${ym}/close`, { confirm: ym });
      setNotice(t('periods.closed_ok', { month: label }));
      refreshPeriods();
      await load(ym);
    } catch (e: any) {
      setError(e?.response?.data?.error || t('periods.load_error'));
    } finally {
      setClosing(false);
    }
  };

  const status = ym ? summary?.status || statusOf(periods, ym) : null;
  const closedAt = periods?.periods.find((p) => p.ym === ym)?.closedAt;
  const canClose = user?.role === 'ADMIN' && status === 'REVIEW';

  return (
    <div>
      <PageHeader
        icon={<CalendarRange />}
        title={t('title.periods')}
        description={t('periods.subtitle')}
        actions={
          canClose && (
            <Button onClick={close} loading={closing} leftIcon={<Lock className="h-4 w-4" />}>
              {t('periods.close')}
            </Button>
          )
        }
      />

      {/* Oylar: bosilganda shu oy xulosasi ochiladi */}
      <div className="mb-4 flex flex-wrap gap-2">
        {(periods?.periods || []).map((p) => (
          <button
            key={p.ym}
            type="button"
            onClick={() => setYm(p.ym)}
            className={cn(
              'flex items-center gap-2.5 rounded-card border px-4 py-2.5 text-left transition-colors',
              p.ym === ym ? 'border-transparent bg-brand text-brand-fg shadow-raised' : 'border-line bg-surface text-fg shadow-raised hover:border-line-strong'
            )}
          >
            <span>
              <span className="block text-sm font-semibold">{monthLabel(p.ym, language)}</span>
              <span className={cn('block text-xs', p.ym === ym ? 'text-brand-fg/70' : 'text-fg-muted')}>
                {p.isCurrent ? t('periods.current') : p.ym}
              </span>
            </span>
            <Badge tone={STATUS_TONE[p.status]} dot>
              {t(`periods.status.${p.status}`)}
            </Badge>
          </button>
        ))}
      </div>

      {notice && <p className="mb-3 rounded-control bg-success-soft px-4 py-2.5 text-sm font-medium text-success">{notice}</p>}
      {error && (
        <p role="alert" className="mb-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {error}
        </p>
      )}

      {loading && !summary ? (
        <LoadingBlock />
      ) : summary ? (
        <>
          {status === 'CLOSED' && closedAt && (
            <p className="mb-3 flex items-center gap-2 text-sm text-fg-muted">
              <Lock className="h-4 w-4" aria-hidden="true" />
              {t('periods.closed_at', { date: formatDateTime(closedAt) })}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard title={t('periods.income')} value={formatMoney(summary.income)} tone="success" icon={<ArrowDownLeft />} />
            <StatCard title={t('periods.expense')} value={formatMoney(summary.expense)} tone="danger" icon={<ArrowUpRight />} />
            <StatCard
              variant="hero"
              title={t('periods.balance_end')}
              value={formatMoney(summary.balances.total)}
              hint={t('periods.balance_hint', {
                cash: formatMoney(summary.balances.CASH),
                card: formatMoney(summary.balances.BANK_CARD),
                bank: formatMoney(summary.balances.SETTLEMENT_ACCOUNT),
              })}
              icon={<Wallet />}
            />
            <StatCard
              title={t('periods.deals')}
              value={formatMoney(summary.deals.withdrawn)}
              hint={t('periods.deals_hint', { count: summary.deals.count, profit: formatMoney(summary.deals.profit) })}
              tone="brand"
              icon={<Layers />}
            />
            <StatCard
              title={t('periods.late')}
              value={String(summary.lateCount)}
              hint={t('periods.late_hint', { dds: summary.lateDds, deals: summary.lateDeals })}
              tone={summary.lateCount > 0 ? 'warning' : 'neutral'}
              icon={<Clock />}
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Card>
              <CardHeader title={t('periods.partners')} />
              <ul className="divide-y divide-line text-sm">
                <li className="flex items-center justify-between gap-3 py-2">
                  <span className="font-medium text-fg">{t('periods.trust')}</span>
                  <Debt value={summary.trustBalance} />
                </li>
                {summary.partners.map((p) => (
                  <li key={p.storeId} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 truncate font-medium text-fg">{p.name}</span>
                    <Debt value={p.balance} />
                  </li>
                ))}
                {summary.partners.length === 0 && Math.abs(summary.trustBalance) < 0.01 && (
                  <li className="py-2 text-fg-muted">{t('periods.partners_empty')}</li>
                )}
                <li className="flex items-center justify-between gap-3 py-2">
                  <span className="text-fg-secondary">{t('periods.agent_accrued')}</span>
                  <span className="fm-num font-semibold text-fg">{formatMoney(summary.deals.agent)}</span>
                </li>
                {summary.agents && (
                  <li className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block font-medium text-fg">{t('periods.agent_debt')}</span>
                      <span className="block text-xs text-fg-muted">
                        {t('periods.agent_debt_hint', { accrued: formatMoney(summary.agents.accrued), paid: formatMoney(summary.agents.paid) })}
                      </span>
                    </span>
                    <span className="fm-num shrink-0 font-semibold text-fg">{formatMoney(summary.agents.debt)}</span>
                  </li>
                )}
              </ul>
            </Card>

            <Card padding="none" className="xl:col-span-2">
              <CardHeader bordered title={t('periods.late_title')} />
              <TableContainer bare maxHeightClass="max-h-[60vh]">
                <Table>
                  <Thead>
                    <Tr>
                      <Th>{t('periods.col_kind')}</Th>
                      <Th>{t('periods.col_date')}</Th>
                      <Th>{t('periods.col_entered')}</Th>
                      <Th>{t('periods.col_what')}</Th>
                      <Th align="right">{t('periods.col_amount')}</Th>
                      <Th>{t('periods.col_reason')}</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {late.length === 0 ? (
                      <TableEmpty colSpan={6} title={t('periods.late_empty')} />
                    ) : (
                      late.map((row) => (
                        <Tr key={row.key}>
                          <Td>
                            <Badge tone={row.kind === 'dds' ? 'info' : 'violet'}>{t(`periods.kind_${row.kind}`)}</Badge>
                          </Td>
                          <Td>{formatDate(row.date)}</Td>
                          <Td>{formatDateTime(row.enteredAt)}</Td>
                          <Td>{row.what}</Td>
                          <Td align="right" numeric className={row.amount < 0 ? 'text-danger' : undefined}>
                            {formatMoney(row.amount)}
                          </Td>
                          <Td>{row.reason || '—'}</Td>
                        </Tr>
                      ))
                    )}
                  </Tbody>
                </Table>
              </TableContainer>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
};

/** Qarz: musbat — hamkor bizga qarzdor, manfiy — biz qarzdormiz */
const Debt: React.FC<{ value: number }> = ({ value }) => {
  const { t } = useTranslation();
  return (
    <span className="shrink-0 text-right">
      <span className={cn('fm-num block font-semibold', value < 0 ? 'text-danger' : 'text-fg')}>{formatMoney(Math.abs(value))}</span>
      <span className="block text-xs text-fg-muted">{value < 0 ? t('periods.we_owe') : t('periods.owes_us')}</span>
    </span>
  );
};

export default PeriodsPage;
