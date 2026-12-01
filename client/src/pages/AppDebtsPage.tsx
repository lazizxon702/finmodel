import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Plus, Smartphone } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DateRangeFilter,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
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
  paid: number;
  pendingCount: number;
  pendingLimit: number;
  debtTotal: number;
  paidTotal: number;
  debtLeft: number;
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
interface PaymentRow {
  id: string;
  txNumber: string;
  date: string;
  app: string;
  amount: number;
  account: string;
  description: string | null;
}

const ACCOUNTS = ['CASH', 'BANK_CARD', 'SETTLEMENT_ACCOUNT'] as const;
const digits = (s: string) => s.replace(/[^\d]/g, '');
const pretty = (s: string) => digits(s).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const todayYmd = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const dmy = (ymd: string) => ymd.split('-').reverse().join('.');

/**
 * Ilovalar qarzdorligi (egasi, 01.12.2026): Payme, Uzum, Birzum, Hamroh, Open orqali urilgan cheklarning yechilgan
 * limiti — har bir ilova ALOHIDA. Umumiy yig'indi ataylab ko'rsatilmaydi (ilovalar bir-biriga aralashmasin).
 * Ilova bergan pul "To'lov qabul qilish" orqali kassaga kirim bo'ladi va faqat shu ilovaning qarzidan ayriladi.
 */
export const AppDebtsPage: React.FC = () => {
  const { t } = useTranslation();
  const [range, setRange] = useState<DateRangeValue>(() => defaultDateRange('month'));
  const [apps, setApps] = useState<AppRow[]>([]);
  const [deals, setDeals] = useState<DealRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [debtStart, setDebtStart] = useState('');
  const [canPay, setCanPay] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // To'lov oynasi
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState<(typeof ACCOUNTS)[number]>('SETTLEMENT_ACCOUNT');
  const [date, setDate] = useState(todayYmd());
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [payError, setPayError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axios.get('/api/app-debts', {
        params: { startDate: range.startDate || undefined, endDate: range.endDate || undefined },
      });
      setApps(res.data.apps || []);
      setDeals(res.data.deals || []);
      setPayments(res.data.payments || []);
      setDebtStart(res.data.debtStart || '');
      setCanPay(!!res.data.canPay);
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
  const payRows = useMemo(() => payments.filter((p) => p.app === current), [payments, current]);
  const cur = apps.find((a) => a.app === current);

  const openPay = () => {
    setAmount('');
    setNote('');
    setDate(todayYmd());
    setPayError('');
    setPayOpen(true);
  };

  const pay = async () => {
    if (!current) return;
    setSaving(true);
    setPayError('');
    try {
      const sum = Number(digits(amount)) || 0;
      await axios.post(`/api/app-debts/${encodeURIComponent(current)}/payment`, { amount: sum, account, date, description: note });
      setPayOpen(false);
      setNotice(t('appDebts.pay_saved', { app: current, amount: formatMoney(sum) }));
      await load();
    } catch (e: any) {
      setPayError(e?.response?.data?.error || t('appDebts.pay_error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader icon={<Smartphone />} title={t('title.app_debts')} description={t('appDebts.subtitle')} />
      <div className="mb-4">
        <DateRangeFilter value={range} onChange={setRange} />
      </div>
      {notice && <p className="mb-3 rounded-control bg-success-soft px-4 py-2.5 text-sm font-medium text-success">{notice}</p>}
      {error && (
        <p role="alert" className="mb-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {loading && !apps.length ? (
        <LoadingBlock />
      ) : (
        <>
          {/* Har bir ilova — alohida karta; bosilsa pastda shu ilovaning cheklari va to'lovlari chiqadi */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {apps.map((a) => {
              const active = a.app === current;
              const muted = active ? 'text-brand-fg/75' : 'text-fg-muted';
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
                  <span className={cn('mt-2 block text-xs', muted)}>{t('appDebts.debt_left')}</span>
                  <span className={cn('fm-num block text-xl font-bold', !active && a.debtLeft < 0 && 'text-danger')}>{formatMoney(a.debtLeft)}</span>
                  <span className={cn('mt-2 block text-xs', muted)}>
                    {t('appDebts.period_line', { limit: formatMoney(a.withdrawnLimit), count: formatNumber(a.count) })}
                  </span>
                  <span className={cn('block text-xs', muted)}>{t('appDebts.period_paid', { amount: formatMoney(a.paid) })}</span>
                  {a.pendingCount > 0 && (
                    <span className={cn('mt-1 block text-xs', active ? 'text-brand-fg/75' : 'text-warning')}>
                      {t('appDebts.pending', { count: formatNumber(a.pendingCount), amount: formatMoney(a.pendingLimit) })}
                    </span>
                  )}
                  {!a.inDirectory && <span className={cn('mt-1 block text-xs', muted)}>{t('appDebts.not_in_directory')}</span>}
                </button>
              );
            })}
          </div>
          {debtStart && <p className="mt-2 text-xs text-fg-muted">{t('appDebts.debt_note', { date: dmy(debtStart) })}</p>}

          {cur && (
            <Card className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <dl className="grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-fg-muted">{t('appDebts.total_limit', { app: cur.app })}</dt>
                    <dd className="fm-num font-semibold text-fg">{formatMoney(cur.debtTotal)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-fg-muted">{t('appDebts.total_paid')}</dt>
                    <dd className="fm-num font-semibold text-success">{formatMoney(cur.paidTotal)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-fg-muted">{t('appDebts.debt_left')}</dt>
                    <dd className={cn('fm-num font-semibold', cur.debtLeft < 0 ? 'text-danger' : 'text-fg')}>{formatMoney(cur.debtLeft)}</dd>
                  </div>
                </dl>
                {canPay && (
                  <Button onClick={openPay} leftIcon={<Plus className="h-4 w-4" />}>
                    {t('appDebts.pay_button', { app: cur.app })}
                  </Button>
                )}
              </div>
            </Card>
          )}

          <Card padding="none" className="mt-4">
            <CardHeader
              bordered
              title={t('appDebts.table_title', { app: current || '—' })}
              description={cur ? t('appDebts.table_sum', { amount: formatMoney(cur.withdrawnLimit), count: formatNumber(cur.count) }) : undefined}
            />
            <TableContainer bare maxHeightClass="max-h-[50vh]">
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

          <Card padding="none" className="mt-4">
            <CardHeader
              bordered
              title={t('appDebts.payments_title', { app: current || '—' })}
              description={cur ? t('appDebts.period_paid', { amount: formatMoney(cur.paid) }) : undefined}
            />
            <TableContainer bare maxHeightClass="max-h-[40vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('appDebts.col_tx')}</Th>
                    <Th>{t('appDebts.col_date')}</Th>
                    <Th>{t('appDebts.col_account')}</Th>
                    <Th>{t('appDebts.col_note')}</Th>
                    <Th align="right">{t('appDebts.col_amount')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {payRows.length === 0 ? (
                    <TableEmpty colSpan={5} title={t('appDebts.payments_empty')} />
                  ) : (
                    payRows.map((p) => (
                      <Tr key={p.id}>
                        <Td>{p.txNumber}</Td>
                        <Td>{formatDate(p.date)}</Td>
                        <Td>{t(`accounts.${p.account}`)}</Td>
                        <Td>{p.description || '—'}</Td>
                        <Td align="right" numeric className="text-success">
                          {formatMoney(p.amount)}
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

      <Modal
        open={payOpen}
        onClose={() => !saving && setPayOpen(false)}
        title={t('appDebts.pay_title', { app: current || '' })}
        description={cur ? t('appDebts.pay_text', { amount: formatMoney(cur.debtLeft) }) : undefined}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayOpen(false)} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button onClick={pay} loading={saving} disabled={!(Number(digits(amount)) > 0)}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t('appDebts.col_amount')} required>
            <Input inputMode="numeric" value={pretty(amount)} onChange={(e) => setAmount(digits(e.target.value))} autoFocus />
          </Field>
          <Field label={t('appDebts.col_account')}>
            <Select value={account} onChange={(e) => setAccount(e.target.value as (typeof ACCOUNTS)[number])}>
              {ACCOUNTS.map((a) => (
                <option key={a} value={a}>
                  {t(`accounts.${a}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('appDebts.col_date')}>
            <Input type="date" value={date} max={todayYmd()} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={t('appDebts.col_note')}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {payError && (
            <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {payError}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default AppDebtsPage;
