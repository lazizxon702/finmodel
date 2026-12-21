import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { History, Pencil, Plus, Settings2 } from 'lucide-react';
import { Button, Card, CardHeader, Field, Input, LoadingBlock, Modal, Select } from '../ui';
import { dayLabel, money, type T } from '../performance/shared';

// KPI sozlamalari: stavkalar (sana bilan, tarix saqlanadi) va fiksa/chegara/kunlik reja. O'zgartirish — faqat ADMIN.

interface Rate { id: string; providerId: string | null; storeId: string | null; label: string; priority: number; rate: number; validFrom: string; validTo: string | null }
interface SettingsRow { id: string; fixAmount: number; bonusCap: number; dailyThreshold: number; dailyMaxPriority: number; dailyMinus: number; dailyPlus: number; validFrom: string; createdAt: string }
interface Opt { id: string; name: string }

const keyOf = (r: { providerId: string | null; storeId: string | null }) => (r.providerId ? `p:${r.providerId}` : r.storeId ? `s:${r.storeId}` : 'd');

export const KpiSettings: React.FC<{ t: T; canEdit: boolean }> = ({ t, canEdit }) => {
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [providers, setProviders] = useState<Opt[]>([]);
  const [stores, setStores] = useState<Opt[]>([]);
  const [rows, setRows] = useState<SettingsRow[]>([]);
  const [today, setToday] = useState('');
  const [history, setHistory] = useState(false);
  const [edit, setEdit] = useState<{ target: string; priority: string; rate: string; validFrom: string } | null>(null);
  const [sEdit, setSEdit] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([axios.get('/api/payroll/kpi-rates'), axios.get('/api/payroll/kpi-settings')]);
    setRates(a.data.rates);
    setProviders(a.data.providers);
    setStores(a.data.stores);
    setToday(a.data.today);
    setRows(b.data.rows);
  }, []);
  useEffect(() => {
    load().catch(() => setErr(t('pay.load_error')));
  }, [load, t]);

  const current = useMemo(() => (rates || []).filter((r) => !r.validTo || r.validTo >= today).sort((a, b) => a.priority - b.priority || a.label.localeCompare(b.label)), [rates, today]);
  const old = useMemo(() => (rates || []).filter((r) => r.validTo && r.validTo < today), [rates, today]);

  const saveRate = async () => {
    if (!edit) return;
    setBusy(true);
    setErr('');
    try {
      const [kind, id] = edit.target.split(':');
      await axios.put('/api/payroll/kpi-rates', {
        providerId: kind === 'p' ? id : null,
        storeId: kind === 's' ? id : null,
        priority: Number(edit.priority),
        rate: Number(edit.rate.replace(/\D/g, '')),
        validFrom: edit.validFrom,
      });
      setEdit(null);
      await load();
    } catch (e: any) {
      setErr(e?.response?.data?.error || t('pay.save_error'));
    } finally {
      setBusy(false);
    }
  };
  const saveSettings = async () => {
    if (!sEdit) return;
    setBusy(true);
    setErr('');
    try {
      const body: Record<string, any> = { validFrom: sEdit.validFrom };
      for (const k of ['fixAmount', 'bonusCap', 'dailyThreshold', 'dailyMaxPriority', 'dailyMinus', 'dailyPlus']) body[k] = Number(String(sEdit[k]).replace(/\D/g, ''));
      await axios.put('/api/payroll/kpi-settings', body);
      setSEdit(null);
      await load();
    } catch (e: any) {
      setErr(e?.response?.data?.error || t('pay.save_error'));
    } finally {
      setBusy(false);
    }
  };

  if (!rates) return err ? <p className="text-sm text-danger">{err}</p> : <LoadingBlock />;
  const s = rows[0];
  const sFields: { k: keyof SettingsRow; label: string; money?: boolean }[] = [
    { k: 'fixAmount', label: t('pay.set_fix'), money: true },
    { k: 'bonusCap', label: t('pay.set_cap'), money: true },
    { k: 'dailyMaxPriority', label: t('pay.set_max_priority') },
    { k: 'dailyThreshold', label: t('pay.set_threshold') },
    { k: 'dailyMinus', label: t('pay.set_minus'), money: true },
    { k: 'dailyPlus', label: t('pay.set_plus'), money: true },
  ];

  return (
    <div className="space-y-4">
      {err && <p className="rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">{err}</p>}
      {!canEdit && <p className="text-xs text-fg-muted">{t('pay.settings_readonly')}</p>}

      <Card>
        <CardHeader
          title={t('pay.rates_title')}
          description={t('pay.rates_hint')}
          icon={<Settings2 className="h-5 w-5" />}
          actions={canEdit ? <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ target: providers[0] ? `p:${providers[0].id}` : 'd', priority: '8', rate: '', validFrom: today })}>{t('pay.rate_add')}</Button> : undefined}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="text-left text-fg-muted">
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_priority')}</th>
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_target')}</th>
                <th className="py-1.5 pr-2 text-right font-medium">{t('pay.col_rate')}</th>
                <th className="py-1.5 pr-2 font-medium">{t('pay.col_from')}</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {current.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="py-1.5 pr-2">{r.priority}</td>
                  <td className="py-1.5 pr-2">
                    {r.label}
                    <span className="ml-1 text-xs text-fg-muted">{r.providerId ? t('pay.kind_provider') : r.storeId ? t('pay.kind_store') : t('pay.kind_default')}</span>
                  </td>
                  <td className="py-1.5 pr-2 text-right font-medium">{money(r.rate)}</td>
                  <td className="py-1.5 pr-2">
                    {dayLabel(r.validFrom)}
                    {r.validTo && <span className="text-xs text-fg-muted"> — {dayLabel(r.validTo)}</span>}
                  </td>
                  {canEdit && (
                    <td className="py-1.5 text-right">
                      <Button size="sm" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit({ target: keyOf(r), priority: String(r.priority), rate: String(r.rate), validFrom: today })}>
                        {t('pay.rate_change')}
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {old.length > 0 && (
          <div className="mt-3">
            <Button size="sm" variant="ghost" leftIcon={<History className="h-4 w-4" />} onClick={() => setHistory((v) => !v)}>
              {history ? t('pay.history_hide') : t('pay.history_show', { n: old.length })}
            </Button>
            {history && (
              <ul className="mt-2 space-y-1 text-sm text-fg-secondary">
                {old.map((r) => (
                  <li key={r.id}>
                    {r.priority}. {r.label} — {money(r.rate)} ({dayLabel(r.validFrom)} — {dayLabel(r.validTo!)})
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title={t('pay.settings_title')}
          description={s ? t('pay.settings_from', { d: dayLabel(s.validFrom) }) : undefined}
          actions={canEdit && s ? <Button size="sm" variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setSEdit({ ...Object.fromEntries(sFields.map((f) => [f.k, String(s[f.k])])), validFrom: today })}>{t('pay.rate_change')}</Button> : undefined}
        />
        {s && (
          <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
            {sFields.map((f) => (
              <div key={f.k} className="rounded-control bg-surface-2 px-3 py-2">
                <dt className="text-xs text-fg-muted">{f.label}</dt>
                <dd className="font-semibold text-fg">{f.money ? money(Number(s[f.k])) : String(s[f.k])}</dd>
              </div>
            ))}
          </dl>
        )}
        {rows.length > 1 && (
          <ul className="mt-3 space-y-1 text-xs text-fg-muted">
            {rows.slice(1).map((r) => (
              <li key={r.id}>
                {dayLabel(r.validFrom)}: {t('pay.set_fix')} {money(r.fixAmount)}, {t('pay.set_cap')} {money(r.bonusCap)}, {r.dailyThreshold} / ±{money(r.dailyPlus)}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        size="sm"
        title={t('pay.rate_form_title')}
        description={t('pay.rate_form_hint')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEdit(null)}>{t('common.cancel')}</Button>
            <Button loading={busy} disabled={!edit || !edit.rate || !edit.validFrom} onClick={saveRate}>{t('common.save')}</Button>
          </div>
        }
      >
        {edit && (
          <div className="space-y-3">
            <Field label={t('pay.col_target')}>
              <Select value={edit.target} onChange={(e) => setEdit({ ...edit, target: e.target.value })}>
                <option value="d">{t('pay.kind_default_full')}</option>
                <optgroup label={t('pay.kind_provider')}>
                  {providers.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}
                </optgroup>
                <optgroup label={t('pay.kind_store')}>
                  {stores.map((p) => <option key={p.id} value={`s:${p.id}`}>{p.name}</option>)}
                </optgroup>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('pay.col_priority')}>
                <Input type="number" min={1} max={20} value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })} />
              </Field>
              <Field label={t('pay.col_rate')}>
                <Input inputMode="numeric" value={edit.rate} onChange={(e) => setEdit({ ...edit, rate: e.target.value })} />
              </Field>
            </div>
            <Field label={t('pay.col_from')} hint={t('pay.from_hint')}>
              <Input type="date" value={edit.validFrom} onChange={(e) => setEdit({ ...edit, validFrom: e.target.value })} />
            </Field>
            {err && <p className="text-sm text-danger">{err}</p>}
          </div>
        )}
      </Modal>

      <Modal
        open={!!sEdit}
        onClose={() => setSEdit(null)}
        size="sm"
        title={t('pay.settings_title')}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSEdit(null)}>{t('common.cancel')}</Button>
            <Button loading={busy} onClick={saveSettings}>{t('common.save')}</Button>
          </div>
        }
      >
        {sEdit && (
          <div className="grid grid-cols-2 gap-3">
            {sFields.map((f) => (
              <Field key={f.k} label={f.label}>
                <Input inputMode="numeric" value={sEdit[f.k]} onChange={(e) => setSEdit({ ...sEdit, [f.k]: e.target.value })} />
              </Field>
            ))}
            <Field label={t('pay.col_from')} hint={t('pay.from_hint')} className="col-span-2">
              <Input type="date" value={sEdit.validFrom} onChange={(e) => setSEdit({ ...sEdit, validFrom: e.target.value })} />
            </Field>
            {err && <p className="col-span-2 text-sm text-danger">{err}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
};
