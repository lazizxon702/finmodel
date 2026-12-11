import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';
import { Button, Field, Input, LoadingBlock, Modal, Textarea, cn, controlClass } from '../ui';
import { AmountInput } from '../AmountInput';
import { useTranslation } from '../../context/LanguageContext';
import { formatDateTime, formatMoney, todayYmd } from '../../utils/format';
import { apiErrorMessage } from '../dashboard/period';

type Account = 'CASH' | 'BANK_CARD' | 'SETTLEMENT_ACCOUNT';
type Amounts = Record<Account, number>;

interface DayClose {
  ymd: string;
  facts: Amounts;
  system: Amounts;
  closedById: string | null;
  closedByName?: string | null;
  closedAt: string;
}
interface DayState {
  ymd: string;
  system: Amounts & { total: number };
  close: DayClose | null;
  canClose: boolean;
}
interface DiffResult {
  system: Amounts;
  facts: Amounts;
  diff: Amounts;
}

export interface DayCloseModalProps {
  open: boolean;
  onClose: () => void;
  /** Joriy foydalanuvchi roli (qayta ochish faqat ADMIN'da ko'rinadi) */
  role: string;
  /** Kun yopilganda yoki qayta ochilganda chaqiriladi */
  onChanged?: () => void;
}

const ACCOUNTS: Account[] = ['CASH', 'BANK_CARD', 'SETTLEMENT_ACCOUNT'];
const LABEL: Record<Account, string> = {
  CASH: 'cashClose.acc_cash',
  BANK_CARD: 'cashClose.acc_card',
  SETTLEMENT_ACCOUNT: 'cashClose.acc_settlement',
};
const EMPTY: Amounts = { CASH: 0, BANK_CARD: 0, SETTLEMENT_ACCOUNT: 0 };
const dmy = (ymd: string) => ymd.split('-').reverse().join('.');
/** Server bilan bir xil bardosh: 1 so'mdan kam farq — mos */
const isZero = (n: number) => Math.abs(n) < 1;
const signed = (n: number) => `${n > 0 ? '+' : ''}${formatMoney(n)}`;

/**
 * Kunlik kassa yopish: har hisob bo'yicha tizim qoldig'i (kun oxiriga), haqiqiy qoldiq va farq.
 * Farq 0 bo'lsa server kunni yopadi; aks holda 409 bilan hisoblar bo'yicha farqni qaytaradi.
 */
export const DayCloseModal: React.FC<DayCloseModalProps> = ({ open, onClose, role, onChanged }) => {
  const { t } = useTranslation();
  const [date, setDate] = useState(todayYmd());
  const [state, setState] = useState<DayState | null>(null);
  const [loading, setLoading] = useState(false);
  const [facts, setFacts] = useState<Amounts>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [serverDiff, setServerDiff] = useState<DiffResult | null>(null);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const requestSeq = useRef(0);

  const load = useCallback(
    async (ymd: string) => {
      const seq = ++requestSeq.current;
      setLoading(true);
      setError('');
      try {
        const res = await axios.get<DayState>('/api/cash-close', { params: { date: ymd } });
        if (seq !== requestSeq.current) return;
        setState(res.data);
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setState(null);
        setError(apiErrorMessage(err, t('cashClose.load_error')));
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [t]
  );

  // Oyna ochilganda — bugungi kun, toza forma
  useEffect(() => {
    if (!open) return;
    const today = todayYmd();
    setDate(today);
    setFacts(EMPTY);
    setServerDiff(null);
    setNotice('');
    setReopening(false);
    setReason('');
    load(today);
  }, [open, load]);

  const changeDate = (ymd: string) => {
    if (!ymd) return;
    setDate(ymd);
    setFacts(EMPTY);
    setServerDiff(null);
    setNotice('');
    setReopening(false);
    setReason('');
    load(ymd);
  };

  const closed = state?.close ?? null;
  const system = state?.system ?? null;
  const future = date > todayYmd();
  const liveDiff = (a: Account) => Math.round((facts[a] - (system?.[a] ?? 0)) * 100) / 100;
  const allZero = !!system && ACCOUNTS.every((a) => isZero(liveDiff(a)));

  const submit = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    setServerDiff(null);
    try {
      await axios.post('/api/cash-close', { date, facts });
      setNotice(t('cashClose.closed_ok', { date: dmy(date) }));
      onChanged?.();
      await load(date);
    } catch (err: any) {
      const data = err?.response?.data;
      if (err?.response?.status === 409 && data?.code === 'CASH_DIFF' && data.diff) {
        setServerDiff({ system: data.system, facts: data.facts, diff: data.diff });
        // Tizim qoldig'i shu orada o'zgargan bo'lishi mumkin — server qaytarganini ko'rsatamiz
        setState((prev) => (prev ? { ...prev, system: { ...prev.system, ...data.system } } : prev));
      } else {
        setError(apiErrorMessage(err, t('cashClose.close_error')));
        if (data?.code === 'DAY_ALREADY_CLOSED') load(date);
      }
    } finally {
      setSaving(false);
    }
  };

  const reopen = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await axios.delete(`/api/cash-close/${date}`, { data: { reason: reason.trim() } });
      setNotice(t('cashClose.reopened_ok', { date: dmy(date) }));
      setReopening(false);
      setReason('');
      setFacts(EMPTY);
      onChanged?.();
      await load(date);
    } catch (err) {
      setError(apiErrorMessage(err, t('cashClose.reopen_error')));
    } finally {
      setSaving(false);
    }
  };

  const canClose = !!state?.canClose && !closed && !future;

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={t('cashClose.title')}
      description={t('cashClose.text')}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.close')}
          </Button>
          {canClose && (
            <Button onClick={submit} loading={saving} disabled={loading || !system}>
              {t('cashClose.close_btn')}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('cashClose.date')} htmlFor="day-close-date">
          <Input id="day-close-date" type="date" value={date} max={todayYmd()} onChange={(e) => changeDate(e.target.value)} disabled={saving} />
        </Field>

        {notice && (
          <p role="status" className="flex items-start gap-2 rounded-control bg-success-soft px-3 py-2 text-sm font-medium text-success">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {notice}
          </p>
        )}

        {loading && !state ? (
          <LoadingBlock />
        ) : closed ? (
          // ── Yopilgan kun ──
          <div className="space-y-3">
            <div className="rounded-control border border-line bg-surface-2 px-3 py-2.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t('cashClose.closed_title')}
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                {t('cashClose.closed_by', {
                  name: closed.closedByName || t('cashClose.closed_by_unknown'),
                  time: formatDateTime(closed.closedAt),
                })}
              </p>
              <p className="mt-1 text-xs text-fg-muted">{t('cashClose.closed_note')}</p>
            </div>
            <dl className="divide-y divide-line rounded-control border border-line">
              {ACCOUNTS.map((a) => (
                <div key={a} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
                  <dt className="text-fg-secondary">{t(LABEL[a])}</dt>
                  <dd className="font-semibold tabular-nums text-fg">{formatMoney(closed.facts?.[a] ?? 0)}</dd>
                </div>
              ))}
            </dl>
            {role === 'ADMIN' &&
              (reopening ? (
                <div className="space-y-3 rounded-control border border-line p-3">
                  <Field label={t('cashClose.reopen_reason')} hint={t('cashClose.reopen_hint')} htmlFor="day-close-reason" required>
                    <Textarea
                      id="day-close-reason"
                      rows={2}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder={t('cashClose.reopen_reason_ph')}
                      disabled={saving}
                    />
                  </Field>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setReopening(false)} disabled={saving}>
                      {t('common.cancel')}
                    </Button>
                    <Button variant="danger" size="sm" onClick={reopen} loading={saving} disabled={reason.trim().length < 5}>
                      {t('cashClose.reopen_confirm')}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setReopening(true)}>
                  {t('cashClose.reopen')}
                </Button>
              ))}
          </div>
        ) : system ? (
          // ── Ochiq kun: tizim / haqiqiy / farq ──
          <div className="space-y-3">
            {ACCOUNTS.map((a) => {
              const d = liveDiff(a);
              const ok = isZero(d);
              return (
                <div key={a} className="rounded-control border border-line p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="text-sm font-semibold text-fg">{t(LABEL[a])}</span>
                    <span className="text-xs text-fg-muted">
                      {t('cashClose.system')}: <span className="font-semibold tabular-nums text-fg">{formatMoney(system[a])}</span>
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
                    <AmountInput
                      id={`day-close-${a}`}
                      aria-label={t('cashClose.fact_label', { account: t(LABEL[a]) })}
                      value={facts[a]}
                      onChange={(v) => {
                        setFacts((prev) => ({ ...prev, [a]: v }));
                        setServerDiff(null);
                      }}
                      disabled={saving || !canClose}
                      placeholder={t('cashClose.fact')}
                      className={cn(controlClass, 'tabular-nums')}
                    />
                    <span className={cn('text-sm font-semibold tabular-nums', ok ? 'text-success' : 'text-danger')} aria-live="polite">
                      {t('cashClose.diff')}: {ok ? t('cashClose.diff_zero') : signed(d)}
                    </span>
                  </div>
                </div>
              );
            })}

            <div className="flex items-baseline justify-between gap-3 rounded-control bg-surface-2 px-3 py-2 text-sm">
              <span className="text-fg-secondary">
                {t('cashClose.total')} · {t('cashClose.system')}
              </span>
              <span className="font-semibold tabular-nums text-fg">{formatMoney(system.total)}</span>
            </div>

            {future ? (
              <p className="text-xs text-fg-muted">{t('cashClose.future')}</p>
            ) : !state?.canClose ? (
              <p className="text-xs text-fg-muted">{t('cashClose.no_right')}</p>
            ) : !allZero && !serverDiff ? (
              <p className="text-xs text-warning">{t('cashClose.live_warn')}</p>
            ) : null}

            {serverDiff && (
              <div role="alert" className="rounded-control border border-line bg-danger-soft px-3 py-2.5 text-sm text-danger">
                <p className="flex items-start gap-2 font-semibold">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {t('cashClose.diff_title')}
                </p>
                <ul className="mt-1.5 space-y-0.5 tabular-nums">
                  {ACCOUNTS.filter((a) => !isZero(serverDiff.diff[a])).map((a) => (
                    <li key={a}>
                      {t('cashClose.diff_line', {
                        account: t(LABEL[a]),
                        system: formatMoney(serverDiff.system[a]),
                        fact: formatMoney(serverDiff.facts[a]),
                        diff: signed(serverDiff.diff[a]),
                      })}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs">{t('cashClose.diff_text')}</p>
              </div>
            )}
          </div>
        ) : null}

        {error && (
          <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
};

export default DayCloseModal;
