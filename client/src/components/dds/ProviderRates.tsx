import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Button, Field, Input, Select } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatDate, formatMoney } from '../../utils/format';
import { apiErrorMessage } from '../dashboard/period';

interface Rate {
  id: string;
  counterpartyName: string;
  pct: number;
  validFrom: string | null;
  validTo: string | null;
}
interface Preview {
  count: number;
  skippedPaid: number;
  oldShare: number;
  newShare: number;
  profitDelta: number;
}
const empty = { counterpartyId: '', pct: '', validFrom: '', validTo: '' };

/** Provayder foizi sana oralig'i bo'yicha (TZ 24.12.2026, 5-band): "16.12 dan Rebus — 85%"; eski cheklarga — ko'rib, alohida tasdiq bilan */
export const ProviderRates: React.FC<{ providers: { id: string; name: string }[] }> = ({ providers }) => {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Rate[]>([]);
  const [form, setForm] = useState(empty);
  const [preview, setPreview] = useState<{ rate: Rate; data: Preview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => axios.get('/api/share-schemes/counterparty-rates').then((res) => setRows(Array.isArray(res.data) ? res.data : [])), []);
  useEffect(() => {
    load().catch((e) => setError(apiErrorMessage(e, t('common.load_error'))));
  }, [load, t]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(apiErrorMessage(e, t('common.save_error')));
    } finally {
      setBusy(false);
    }
  };
  const add = () =>
    run(async () => {
      const pct = Number(form.pct.replace(',', '.'));
      if (!form.counterpartyId || !(pct > 1 && pct <= 100) || !form.validFrom) return setError(t('providerMonths.rate_required'));
      await axios.post('/api/share-schemes/counterparty-rates', { ...form, pct: pct / 100 });
      setForm(empty);
      await load();
    });
  const remove = (r: Rate) =>
    run(async () => {
      await axios.delete(`/api/share-schemes/counterparty-rates/${r.id}`);
      setPreview(null);
      await load();
    });
  const check = (r: Rate) => run(async () => setPreview({ rate: r, data: (await axios.get(`/api/share-schemes/counterparty-rates/${r.id}/apply`)).data }));
  const apply = () =>
    run(async () => {
      if (!preview) return;
      const res = await axios.post(`/api/share-schemes/counterparty-rates/${preview.rate.id}/apply`, { expectedCount: preview.data.count });
      setPreview(null);
      setNotice(t('providerMonths.rate_applied', { count: res.data.count }));
    });

  return (
    <section className="space-y-2 rounded-control border border-line p-3">
      <h4 className="text-sm font-semibold">{t('providerMonths.rates')}</h4>
      <p className="text-xs text-fg-muted">{t('providerMonths.rates_hint')}</p>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_6rem_9.5rem_9.5rem_auto]">
        <Field label={t('providerMonths.provider')} htmlFor="pr-cp">
          <Select id="pr-cp" value={form.counterpartyId} onChange={(e) => setForm({ ...form, counterpartyId: e.target.value })}>
            <option value="">—</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="%" htmlFor="pr-pct">
          <Input id="pr-pct" inputMode="decimal" placeholder="85" value={form.pct} onChange={(e) => setForm({ ...form, pct: e.target.value })} />
        </Field>
        <Field label={t('providerMonths.rate_from')} htmlFor="pr-from">
          <Input id="pr-from" type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
        </Field>
        <Field label={t('providerMonths.rate_to')} htmlFor="pr-to">
          <Input id="pr-to" type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
        </Field>
        <Button onClick={add} loading={busy}>
          {t('common.add')}
        </Button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      {notice && <p className="text-xs text-success">{notice}</p>}
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-sm">
          <span>
            <b>
              {r.counterpartyName} — {r.pct}%
            </b>{' '}
            <span className="text-fg-muted">
              {r.validFrom ? formatDate(r.validFrom) : '…'} — {r.validTo ? formatDate(r.validTo) : '…'}
            </span>
          </span>
          <span className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => check(r)}>
              {t('providerMonths.rate_apply')}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => remove(r)}>
              {t('common.delete')}
            </Button>
          </span>
          {preview?.rate.id === r.id && (
            <div className="w-full space-y-2 rounded-control bg-surface-2/60 p-3 text-xs">
              <p>
                {t('providerMonths.rate_preview', {
                  count: preview.data.count,
                  before: formatMoney(preview.data.oldShare),
                  after: formatMoney(preview.data.newShare),
                  profit: formatMoney(preview.data.profitDelta),
                })}
              </p>
              {preview.data.skippedPaid > 0 && <p className="text-fg-muted">{t('providerMonths.rate_skipped', { count: preview.data.skippedPaid })}</p>}
              <div className="flex gap-2">
                <Button size="sm" loading={busy} disabled={!preview.data.count} onClick={apply}>
                  {t('providerMonths.rate_confirm')}
                </Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setPreview(null)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}
    </section>
  );
};
