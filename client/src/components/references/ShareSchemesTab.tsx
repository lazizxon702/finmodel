import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Edit, History, Plus } from 'lucide-react';
import { Badge, Button, Field, Input, Modal, Select, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, Textarea } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatDateTime } from '../../utils/format';
import { isoToTashkentYmd } from './ruleForm';

export const SCHEME_KINDS = ['PERCENT', 'MINUS', 'GOODS', 'DAFTAR'] as const;
type SchemeKind = (typeof SCHEME_KINDS)[number];

interface Scheme {
  id: string;
  storeId: string | null;
  storeName: string | null;
  providerId: string | null;
  providerName: string | null;
  kind: SchemeKind;
  value: number;
  valuePct: number;
  counterparty: string | null;
  payDays: number | null;
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
  note: string | null;
  updatedAt: string;
}

interface Named {
  id: string;
  name: string;
  isActive?: boolean;
}

interface Props {
  stores: Named[];
  providers: Named[];
  canEdit: boolean;
}

const emptyForm = () => ({
  storeId: '',
  providerId: '',
  kind: 'PERCENT' as SchemeKind,
  value: '',
  counterparty: '',
  payDays: '',
  validFrom: '',
  validTo: '',
  isActive: true,
  note: '',
});

/** Foizli sxema (PERCENT / MINUS) — qiymat kiritiladi; GOODS / DAFTAR — qiymatsiz */
const needsValue = (k: SchemeKind) => k === 'PERCENT' || k === 'MINUS';
const ymdLabel = (iso: string | null) => {
  const ymd = isoToTashkentYmd(iso);
  return ymd ? ymd.split('-').reverse().join('.') : '';
};

/** Spravochnik → "Sxemalar": provayder (do'kon) bo'yicha ulush qaytish sxemasi (TZ 13.12.2026) */
export const ShareSchemesTab: React.FC<Props> = ({ stores, providers, canEdit }) => {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Scheme[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Scheme | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [history, setHistory] = useState<{ scheme: Scheme; rows: any[] } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/share-schemes');
      setRows(Array.isArray(res.data) ? res.data : []);
      setError('');
    } catch (e: any) {
      setError(e?.response?.data?.error || t('errors.network'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openForm = (s: Scheme | null) => {
    setEditing(s);
    setForm(
      s
        ? {
            storeId: s.storeId || '',
            providerId: s.providerId || '',
            kind: s.kind,
            value: needsValue(s.kind) ? String(s.valuePct) : '',
            counterparty: s.counterparty || '',
            payDays: s.payDays === null || s.payDays === undefined ? '' : String(s.payDays),
            validFrom: isoToTashkentYmd(s.validFrom) || '',
            validTo: isoToTashkentYmd(s.validTo) || '',
            isActive: s.isActive,
            note: s.note || '',
          }
        : emptyForm()
    );
    setFormError('');
    setFormOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.storeId && !form.providerId) return setFormError(t('profitTz.scheme_err_target'));
    const valueNum = Number(form.value.replace(',', '.'));
    if (needsValue(form.kind) && (form.value.trim() === '' || !isFinite(valueNum) || valueNum < 0 || valueNum > 100)) {
      return setFormError(t('profitTz.scheme_err_value'));
    }
    const body = {
      storeId: form.storeId || null,
      providerId: form.providerId || null,
      kind: form.kind,
      // Server 1 dan kichik sonni ulush deb oladi (1 → 100%) — shuning uchun doim ulushda yuboramiz: 87% → 0.87, 1% → 0.01
      value: needsValue(form.kind) ? Math.round(valueNum * 10000) / 1000000 : 0,
      counterparty: form.counterparty.trim(),
      payDays: form.payDays === '' ? null : Number(form.payDays),
      validFrom: form.validFrom || null,
      validTo: form.validTo || null,
      isActive: form.isActive,
      note: form.note.trim(),
    };
    setSaving(true);
    setFormError('');
    try {
      if (editing) await axios.put(`/api/share-schemes/${editing.id}`, body);
      else await axios.post('/api/share-schemes', body);
      setFormOpen(false);
      void load();
    } catch (err: any) {
      setFormError(err?.response?.data?.error || t('common.save_error'));
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async (s: Scheme) => {
    try {
      const res = await axios.get(`/api/share-schemes/${s.id}/history`);
      setHistory({ scheme: s, rows: Array.isArray(res.data) ? res.data : [] });
    } catch (e: any) {
      alert(e?.response?.data?.error || t('errors.network'));
    }
  };

  const valueLabel = (s: Scheme) => (needsValue(s.kind) ? `${s.valuePct}%` : '—');
  const fmtHist = (v: any) => {
    if (!v || typeof v !== 'object') return '—';
    const parts: string[] = [];
    if (v.kind) parts.push(t(`profitTz.scheme.${v.kind}`));
    if (v.valuePct !== undefined && v.valuePct !== null) parts.push(`${v.valuePct}%`);
    else if (v.value !== undefined && v.value !== null) parts.push(`${Math.round(Number(v.value) * 10000) / 100}%`);
    if (v.counterparty) parts.push(v.counterparty);
    if (v.payDays !== undefined && v.payDays !== null) parts.push(t('profitTz.pay_days_value', { count: v.payDays }));
    if (v.isActive === false) parts.push(t('references.hidden'));
    return parts.join(' · ') || '—';
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-card border border-line bg-info-soft p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-3xl text-xs leading-relaxed text-fg-secondary">{t('profitTz.schemes_note')}</p>
        {canEdit && (
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => openForm(null)}>
            {t('profitTz.scheme_add')}
          </Button>
        )}
      </div>
      {!canEdit && <p className="text-xs text-fg-muted">{t('profitTz.read_only')}</p>}
      {error && <p className="text-sm text-danger">{error}</p>}

      <TableContainer>
        <Table>
          <Thead>
            <Tr>
              <Th>{t('common.provider')}</Th>
              <Th>{t('common.store')}</Th>
              <Th>{t('profitTz.scheme_kind')}</Th>
              <Th align="right">{t('profitTz.scheme_value')}</Th>
              <Th>{t('profitTz.counterparty')}</Th>
              <Th align="right">{t('profitTz.buyer_pay_days')}</Th>
              <Th>{t('profitTz.valid_from')}</Th>
              <Th align="center">{t('common.actions')}</Th>
            </Tr>
          </Thead>
          <Tbody>
            {!loading && rows.length === 0 && <TableEmpty colSpan={8} title={t('profitTz.schemes_empty')} />}
            {rows.map((s) => (
              <Tr key={s.id} className={s.isActive ? undefined : 'opacity-55'}>
                <Td className="font-semibold text-fg">{s.providerName || '—'}</Td>
                <Td className="text-fg-secondary">{s.storeName || t('profitTz.any_store')}</Td>
                <Td>
                  <Badge tone="brand" size="sm">
                    {t(`profitTz.scheme.${s.kind}`)}
                  </Badge>
                  {!s.isActive && (
                    <Badge tone="neutral" size="sm" className="ml-1">
                      {t('references.hidden')}
                    </Badge>
                  )}
                  {s.note && <p className="mt-0.5 max-w-[16rem] truncate text-xs text-fg-muted" title={s.note}>{s.note}</p>}
                </Td>
                <Td align="right" numeric>
                  {valueLabel(s)}
                </Td>
                <Td className="text-fg-secondary">{s.counterparty || '—'}</Td>
                <Td align="right" numeric>
                  {s.payDays ?? '—'}
                </Td>
                <Td numeric className="text-fg-muted">
                  {ymdLabel(s.validFrom) || '—'}
                  {s.validTo && ` — ${ymdLabel(s.validTo)}`}
                </Td>
                <Td align="center">
                  <div className="inline-flex items-center gap-1">
                    <Button variant="ghost" size="icon" title={t('profitTz.history')} aria-label={t('profitTz.history')} onClick={() => openHistory(s)}>
                      <History className="h-4 w-4" />
                    </Button>
                    {canEdit && (
                      <Button variant="ghost" size="icon" title={t('common.edit')} aria-label={t('common.edit')} onClick={() => openForm(s)}>
                        <Edit className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      </TableContainer>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? t('profitTz.scheme_edit') : t('profitTz.scheme_add')}
        description={t('profitTz.schemes_note_short')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="share-scheme-form" loading={saving}>
              {editing ? t('common.save') : t('common.add')}
            </Button>
          </>
        }
      >
        <form id="share-scheme-form" onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t('common.provider')}>
            <Select value={form.providerId} onChange={(e) => setForm({ ...form, providerId: e.target.value })}>
              <option value="">—</option>
              {providers
                .filter((p) => p.isActive !== false || p.id === form.providerId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={t('common.store')} hint={t('profitTz.scheme_store_hint')}>
            <Select value={form.storeId} onChange={(e) => setForm({ ...form, storeId: e.target.value })}>
              <option value="">{t('profitTz.any_store')}</option>
              {stores
                .filter((s) => s.isActive !== false || s.id === form.storeId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={t('profitTz.scheme_kind')} required>
            <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as SchemeKind })}>
              {SCHEME_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`profitTz.scheme.${k}`)}
                </option>
              ))}
            </Select>
          </Field>
          {needsValue(form.kind) ? (
            <Field label={t('profitTz.scheme_value_pct')} required hint={t(`profitTz.scheme_hint.${form.kind}`)}>
              <Input inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="87" className="tabular-nums" />
            </Field>
          ) : (
            <p className="self-end pb-2 text-xs text-fg-muted">{t(`profitTz.scheme_hint.${form.kind}`)}</p>
          )}
          <Field label={t('profitTz.counterparty')}>
            <Input value={form.counterparty} onChange={(e) => setForm({ ...form, counterparty: e.target.value })} />
          </Field>
          <Field label={t('profitTz.buyer_pay_days')}>
            <Input type="number" min={0} value={form.payDays} onChange={(e) => setForm({ ...form, payDays: e.target.value })} className="tabular-nums" />
          </Field>
          <Field label={t('profitTz.valid_from')}>
            <Input type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
          </Field>
          <Field label={t('providerMonths.rate_to')}>
            <Input type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
          </Field>
          <label className="flex min-h-touch cursor-pointer items-center gap-2 self-end text-sm text-fg-secondary">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 shrink-0 rounded border-line-strong accent-brand"
            />
            {t('profitTz.active')}
          </label>
          <Field label={t('common.note')} className="sm:col-span-2">
            <Textarea rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
          {formError && <p className="text-xs font-semibold text-danger sm:col-span-2">{formError}</p>}
        </form>
      </Modal>

      <Modal
        open={!!history}
        onClose={() => setHistory(null)}
        title={t('profitTz.history_title', { name: [history?.scheme.providerName, history?.scheme.storeName].filter(Boolean).join(' / ') || '—' })}
        footer={
          <Button variant="secondary" onClick={() => setHistory(null)}>
            {t('common.close')}
          </Button>
        }
      >
        {history && history.rows.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('profitTz.history_empty')}</p>
        ) : (
          <ol className="divide-y divide-line rounded-control border border-line text-sm">
            {history?.rows.map((h, i) => (
              <li key={i} className="space-y-0.5 px-3 py-2">
                <p className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                  <span className="tabular-nums">{formatDateTime(h.at)}</span>
                  <span>{h.by || '—'}</span>
                  <Badge tone="neutral" size="sm">
                    {h.action}
                  </Badge>
                </p>
                {h.old && <p className="text-xs text-fg-muted line-through">{fmtHist(h.old)}</p>}
                <p className="text-fg">{fmtHist(h.new)}</p>
              </li>
            ))}
          </ol>
        )}
      </Modal>
    </div>
  );
};
