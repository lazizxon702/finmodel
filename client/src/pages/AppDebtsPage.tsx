import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Smartphone } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import {
  Badge,
  Card,
  CardHeader,
  DateRangeFilter,
  LoadingBlock,
  PageHeader,
  Table,
  TableContainer,
  TableEmpty,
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

interface AppRow {
  app: string;
  count: number;
  withdrawnLimit: number;
  pendingCount: number;
  pendingLimit: number;
  inDirectory: boolean;
}
interface DealRow {
  id: string;
  dealNumber: number;
  date: string;
  app: string;
  customerName: string | null;
  contractNumber: string | null;
  storeName: string | null;
  agencyName: string | null;
  approved: boolean;
  withdrawnLimit: number;
  calculatedAmount: number;
}

/**
 * Ilovalar qarzdorligi (egasi, 01.12.2026): Payme, Uzum, Birzum, Hamroh, Open orqali urilgan cheklarning yechilgan
 * limiti — har bir ilova ALOHIDA. Umumiy yig'indi ataylab ko'rsatilmaydi (ilovalar bir-biriga aralashmasin).
 */
export const AppDebtsPage: React.FC = () => {
  const { t } = useTranslation();
  const [range, setRange] = useState<DateRangeValue>(() => defaultDateRange('month'));
  const [apps, setApps] = useState<AppRow[]>([]);
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axios.get('/api/app-debts', {
        params: { startDate: range.startDate || undefined, endDate: range.endDate || undefined },
      });
      setApps(res.data.apps || []);
      setDeals(res.data.deals || []);
    } catch (e: any) {
      setError(e?.response?.data?.error || t('appDebts.load_error'));
    } finally {
      setLoading(false);
    }
  }, [range.startDate, range.endDate, t]);

  useEffect(() => {
    load();
  }, [load]);

  const current = selected || apps[0]?.app || null;
  const rows = useMemo(() => deals.filter((d) => d.app === current), [deals, current]);
  const cur = apps.find((a) => a.app === current);

  return (
    <div>
      <PageHeader icon={<Smartphone />} title={t('title.app_debts')} description={t('appDebts.subtitle')} />
      <div className="mb-4">
        <DateRangeFilter value={range} onChange={setRange} />
      </div>
      {error && (
        <p role="alert" className="mb-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {loading && !apps.length ? (
        <LoadingBlock />
      ) : (
        <>
          {/* Har bir ilova — alohida karta; bosilsa pastda shu ilovaning cheklari chiqadi */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {apps.map((a) => {
              const active = a.app === current;
              return (
                <button
                  key={a.app}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelected(a.app)}
                  className={cn(
                    'rounded-card border p-4 text-left shadow-raised transition-colors',
                    active ? 'border-transparent bg-brand text-brand-fg' : 'border-line bg-surface text-fg hover:border-line-strong'
                  )}
                >
                  <span className="block text-sm font-semibold">{a.app}</span>
                  <span className="fm-num mt-2 block text-xl font-bold">{formatMoney(a.withdrawnLimit)}</span>
                  <span className={cn('mt-1 block text-xs', active ? 'text-brand-fg/75' : 'text-fg-muted')}>
                    {t('appDebts.cheques', { count: formatNumber(a.count) })}
                  </span>
                  {a.pendingCount > 0 && (
                    <span className={cn('mt-1 block text-xs', active ? 'text-brand-fg/75' : 'text-warning')}>
                      {t('appDebts.pending', { count: formatNumber(a.pendingCount), amount: formatMoney(a.pendingLimit) })}
                    </span>
                  )}
                  {!a.inDirectory && (
                    <span className={cn('mt-1 block text-xs', active ? 'text-brand-fg/75' : 'text-fg-muted')}>{t('appDebts.not_in_directory')}</span>
                  )}
                </button>
              );
            })}
          </div>

          <Card padding="none" className="mt-4">
            <CardHeader
              bordered
              title={t('appDebts.table_title', { app: current || '—' })}
              description={cur ? t('appDebts.table_sum', { amount: formatMoney(cur.withdrawnLimit), count: formatNumber(cur.count) }) : undefined}
            />
            <TableContainer bare maxHeightClass="max-h-[60vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('appDebts.col_deal')}</Th>
                    <Th>{t('appDebts.col_date')}</Th>
                    <Th>{t('appDebts.col_customer')}</Th>
                    <Th>{t('appDebts.col_contract')}</Th>
                    <Th>{t('appDebts.col_store')}</Th>
                    <Th>{t('appDebts.col_agent')}</Th>
                    <Th align="right">{t('appDebts.col_limit')}</Th>
                    <Th align="right">{t('appDebts.col_payout')}</Th>
                    <Th>{t('appDebts.col_state')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {rows.length === 0 ? (
                    <TableEmpty colSpan={9} title={t('appDebts.empty')} />
                  ) : (
                    rows.map((d) => (
                      <Tr key={d.id}>
                        <Td>#{d.dealNumber}</Td>
                        <Td>{formatDate(d.date)}</Td>
                        <Td>{d.customerName || '—'}</Td>
                        <Td>{d.contractNumber || '—'}</Td>
                        <Td>{d.storeName || '—'}</Td>
                        <Td>{d.agencyName || '—'}</Td>
                        <Td align="right" numeric>
                          {formatMoney(d.withdrawnLimit)}
                        </Td>
                        <Td align="right" numeric>
                          {formatMoney(d.calculatedAmount)}
                        </Td>
                        <Td>
                          <Badge tone={d.approved ? 'success' : 'warning'}>{t(d.approved ? 'appDebts.approved' : 'appDebts.waiting')}</Badge>
                        </Td>
                      </Tr>
                    ))
                  )}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
        </>
      )}
    </div>
  );
};

export default AppDebtsPage;
