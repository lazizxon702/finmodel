import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Button, Field, Input, Select, cn } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { PayPeriodPicker, usePeriodLabel } from './PayPeriod';
import { monthLabel, shiftYm } from '../../services/periods';
import { formatDate, formatMoney, todayYmd } from '../../utils/format';
import { apiErrorMessage } from '../dashboard/period';

interface Sums {
  count: number;
  expected: number;
  paid: number;
  advance: number;
  debt: number;
}
interface MonthsData {
  pool: string[];
  rows: (Sums & { ym: string })[];
  totals: Sums;
}
interface DetailData {
  deals: { dealId: string; dealNumber: number; date: string; storeName: string; customerName: string | null; expected: number; paid: number; left: number }[];
  payments: { id: string; txNumber: string; date: string; description: string | null; amount: number; used: number; free: number }[];
  carries: { id: string; txNumber: string; fromYm: string; toYm: string; amount: number; date: string; note: string }[];
}

const th = 'px-3 py-2 font-medium';
const td = 'px-3 py-2';
const num = 'px-3 py-2 text-right tabular-nums whitespace-nowrap';

/** Do'konlar bo'yicha cheklar soni (ko'pi birinchi) */
const storeCounts = (deals: DetailData['deals']) => {
  const m = new Map<string, number>();
  for (const d of deals) m.set(d.storeName || '—', (m.get(d.storeName || '—') || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

/**
 * Provayder qarzi oylar bo'yicha (TZ 24.12.2026): Oy | Cheklar | Berishi kerak | To'langan | Avans | Qarz.
 * `kind="agent"` — agentlarga qarzimiz (ulushi).
 * Oy bosilsa — shu oy cheklari va to'lovlari; avans bo'lsa — "Qoldiqni keyingi oyga o'tkazish" (faqat admin / moliyachi).
 */
export const ProviderMonths: React.FC<{ kind?: 'provider' | 'agent' }> = ({ kind = 'provider' }) => {
  const { t, language } = useTranslation();
  const { user } = useAuth();
  // Agentlar (egasi, 25.12.2026): xuddi shu jadval, lekin pulni BIZ beramiz
  const agent = kind === 'agent';
  const url = agent ? '/api/dds/agent-months' : '/api/dds/provider-months';
  const idKey = agent ? 'agencyId' : 'counterpartyId';
  const own = (k: string) => t(agent ? `agentMonths.${k}` : `providerMonths.${k}`);
  const canCarry = user?.role === 'ADMIN' || user?.role === 'CFO';
  const [providers, setProviders] = useState<{ id: string; name: string }[]>([]);
  const [cpId, setCpId] = useState('');
  const [period, setPeriod] = useState('ALL');
  const periodLabel = usePeriodLabel();
  const [data, setData] = useState<MonthsData | null>(null);
  const [openYm, setOpenYm] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailData | null>(null);
  const [carryYm, setCarryYm] = useState<string | null>(null);
  const [carry, setCarry] = useState({ date: todayYmd(), note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const fail = useCallback((err: unknown) => setError(apiErrorMessage(err, t('common.load_error'))), [t]);

  useEffect(() => {
    let off = false;
    axios
      .get(url)
      .then((res) => {
        if (off) return;
        const list: { id: string; name: string }[] = res.data?.providers || [];
        setProviders(list);
        setCpId((prev) => prev || (list.find((p) => p.name === 'Rebus') || list[0])?.id || '');
      })
      .catch((e) => !off && fail(e));
    return () => {
      off = true;
    };
  }, [fail, url]);

  useEffect(() => {
    setData(null);
    setOpenYm(null);
    setCarryYm(null);
    setError(null);
    if (!cpId) return;
    let off = false;
    axios
      .get(url, { params: { [idKey]: cpId, ...(period === 'ALL' ? {} : { period }) } })
      .then((res) => !off && setData(res.data))
      .catch((e) => !off && fail(e));
    return () => {
      off = true;
    };
  }, [cpId, period, reload, fail, url, idKey]);

  useEffect(() => {
    setDetail(null);
    if (!openYm || !cpId) return;
    let off = false;
    axios
      .get(url, { params: { [idKey]: cpId, month: openYm } })
      .then((res) => !off && setDetail(res.data))
      .catch((e) => !off && fail(e));
    return () => {
      off = true;
    };
  }, [openYm, cpId, fail, url, idKey]);

  const submitCarry = async () => {
    if (!carryYm) return;
    if (carry.note.trim().length < 3) return setError(t('providerMonths.note_required'));
    setBusy(true);
    setError(null);
    try {
      const res = await axios.post(`${url}/carry`, { [idKey]: cpId, month: carryYm, ...carry });
      setNotice(t('providerMonths.carried', { amount: formatMoney(res.data.amount), month: monthLabel(res.data.toYm, language) }));
      setCarry({ date: todayYmd(), note: '' });
      setReload((x) => x + 1);
    } catch (err) {
      setError(apiErrorMessage(err, t('common.save_error')));
    } finally {
      setBusy(false);
    }
  };

  const sums = (r: Sums) => (
    <>
      <td className={num}>{r.count}</td>
      <td className={num}>{formatMoney(r.expected)}</td>
      <td className={cn(num, 'text-success')}>{formatMoney(r.paid)}</td>
      <td className={cn(num, r.advance > 0 && 'text-info')}>{formatMoney(r.advance)}</td>
      <td className={cn(num, 'font-semibold', r.debt > 0 && 'text-danger')}>{formatMoney(r.debt)}</td>
    </>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <Field label={own('provider')} htmlFor="pm-cp" className="w-full sm:w-60">
          <Select
            id="pm-cp"
            value={cpId}
            onChange={(e) => {
              setNotice(null);
              setCpId(e.target.value);
            }}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <PayPeriodPicker id="pm-period" className="w-full sm:w-64" value={period} onChange={setPeriod} />
      </div>
      {data && data.pool.length > 1 && <p className="text-xs text-fg-muted">{t('providerMonths.pool', { list: data.pool.join(', ') })}</p>}
      {error && (
        <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && <p className="rounded-control bg-success-soft px-3 py-2 text-sm text-success">{notice}</p>}
      <div className="overflow-x-auto rounded-control border border-line">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-xs text-fg-secondary">
            <tr>
              <th className={th}>{t('providerMonths.month')}</th>
              {(['cheques', 'expected', 'paid', 'advance', 'debt'] as const).map((k) => (
                <th key={k} className={cn(th, 'text-right')}>
                  {k === 'expected' || k === 'paid' || k === 'debt' ? own(k) : t(`providerMonths.${k}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(!data || data.rows.length === 0) && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-fg-muted">
                  {data ? own('empty') : error ? '—' : t('common.loading')}
                </td>
              </tr>
            )}
            {data?.rows.map((r) => (
              <React.Fragment key={r.ym}>
                <tr className="border-t border-line">
                  <td className={td}>
                    <button
                      type="button"
                      aria-expanded={openYm === r.ym}
                      onClick={() => setOpenYm(openYm === r.ym ? null : r.ym)}
                      className="whitespace-nowrap font-medium text-brand hover:underline"
                    >
                      {openYm === r.ym ? '▾' : '▸'} {periodLabel(r.ym)}
                    </button>
                  </td>
                  {sums(r)}
                </tr>
                {r.advance > 0.5 && canCarry && /^\d{4}-\d{2}$/.test(r.ym) && (
                  <tr>
                    <td colSpan={6} className="px-3 pb-3">
                      {carryYm !== r.ym ? (
                        <Button size="sm" variant="secondary" onClick={() => setCarryYm(r.ym)}>
                          {t('providerMonths.carry')}
                        </Button>
                      ) : (
                        <div className="grid items-end gap-3 rounded-control bg-surface-2/60 p-3 sm:grid-cols-[10rem_1fr_auto_auto]">
                          <p className="text-xs text-fg-secondary sm:col-span-4">
                            {t('providerMonths.carry_hint', { amount: formatMoney(r.advance), from: monthLabel(r.ym, language), to: monthLabel(shiftYm(r.ym, 1), language) })}
                          </p>
                          <Field label={t('common.date')} htmlFor="pm-date">
                            <Input id="pm-date" type="date" value={carry.date} onChange={(e) => setCarry({ ...carry, date: e.target.value })} />
                          </Field>
                          <Field label={t('common.note')} required htmlFor="pm-note">
                            <Input id="pm-note" value={carry.note} onChange={(e) => setCarry({ ...carry, note: e.target.value })} />
                          </Field>
                          <Button loading={busy} onClick={submitCarry}>
                            {t('providerMonths.carry_submit')}
                          </Button>
                          <Button variant="secondary" disabled={busy} onClick={() => setCarryYm(null)}>
                            {t('common.cancel')}
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
                {openYm === r.ym && (
                  <tr>
                    <td colSpan={6} className="bg-surface-2/40 px-3 py-3">
                      {!detail ? (
                        <p className="text-xs text-fg-muted">{t('common.loading')}</p>
                      ) : (
                        <div className="grid gap-4 lg:grid-cols-2">
                          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs lg:col-span-2">
                            <b>{t('payPeriod.by_store')}:</b>
                            {storeCounts(detail.deals).map(([name, n]) => (
                              <span key={name} className="tabular-nums">
                                {name} · {n}
                              </span>
                            ))}
                          </p>
                          <section>
                            <h4 className="mb-1 text-xs font-semibold">
                              {t('providerMonths.payments')} ({detail.payments.length})
                            </h4>
                            <ul className="max-h-72 divide-y divide-line overflow-auto rounded-control border border-line bg-surface text-xs">
                              {detail.payments.length === 0 && <li className="p-3 text-fg-muted">{t('providerMonths.no_payments')}</li>}
                              {detail.payments.map((p) => (
                                <li key={p.id} className="flex justify-between gap-3 px-3 py-2">
                                  <span className="min-w-0">
                                    <b>{p.txNumber}</b> · {formatDate(p.date)}
                                    {p.description && <span className="block truncate text-fg-muted">{p.description}</span>}
                                  </span>
                                  <span className="shrink-0 text-right tabular-nums">
                                    {formatMoney(p.used + p.free)}
                                    {Math.abs(p.amount - p.used - p.free) > 0.5 && <span className="block text-fg-muted">{t('providerMonths.of', { amount: formatMoney(p.amount) })}</span>}
                                  </span>
                                </li>
                              ))}
                              {detail.carries.map((c) => (
                                <li key={c.id} className="px-3 py-2 text-info">
                                  {t('providerMonths.carry_row', { tx: c.txNumber, amount: formatMoney(c.amount), from: monthLabel(c.fromYm, language), to: monthLabel(c.toYm, language) })}
                                  <span className="block text-fg-muted">
                                    {formatDate(c.date)} · {c.note}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </section>
                          <section>
                            <h4 className="mb-1 text-xs font-semibold">
                              {t('providerMonths.cheques')} ({detail.deals.length})
                            </h4>
                            <ul className="max-h-72 divide-y divide-line overflow-auto rounded-control border border-line bg-surface text-xs">
                              {detail.deals.map((d) => (
                                <li key={d.dealId} className="flex justify-between gap-3 px-3 py-2">
                                  <span className="min-w-0">
                                    <b>#{d.dealNumber}</b> · {formatDate(d.date)}
                                    <span className="block truncate text-fg-muted">{[d.storeName, d.customerName].filter(Boolean).join(' · ')}</span>
                                  </span>
                                  <span className="shrink-0 text-right tabular-nums">
                                    {formatMoney(d.expected)}
                                    <span className={cn('block', d.left > 0.5 ? 'text-danger' : 'text-success')}>
                                      {d.left > 0.5 ? t('providerMonths.left', { amount: formatMoney(d.left) }) : t('providerMonths.closed')}
                                    </span>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </section>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
            {data && data.rows.length > 0 && (
              <tr className="border-t-2 border-line font-semibold">
                <td className={td}>{t('common.total')}</td>
                {sums(data.totals)}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-fg-muted">{own('hint')}</p>
    </div>
  );
};
