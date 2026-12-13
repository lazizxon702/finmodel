import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Edit, Plus } from 'lucide-react';
import { Badge, Button, Field, Input, Modal, Select, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { isoToTashkentYmd } from './ruleForm';

interface Rate {
  id: string;
  agencyId: string;
  agencyName: string | null;
  providerId: string | null;
  providerName: string | null;
  storeId: string | null;
  storeName: string | null;
  pct: number;
  pctLabel: number;
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
}

interface Named {
  id: string;
  name: string;
  isActive?: boolean;
}

interface Props {
  agencies: Named[];
  providers: Named[];
  stores: Named[];
  canEdit: boolean;
}

const emptyForm = () => ({ agencyId: '', providerId: '', storeId: '', pct: '', validFrom: '', validTo: '', isActive: true });
const ymdLabel = (iso: string | null) => {
  const ymd = isoToTashkentYmd(iso);
  return ymd ? ymd.split('-').reverse().join('.') : '';
};

/** Spravochnik → "Agent foizlari": agentlikning provayder (do'kon) bo'yicha standart agent foizi (TZ 13.12.2026) */
export const AgentRatesTab: React.FC<Props> = ({ agencies, providers, stores, canEdit }) => {
  const { t } = useTranslation();
  const [rows, setRows] = useState<Rate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Rate | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/share-schemes/agent-rates');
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

  const openForm = (r: Rate | null) => {
    setEditing(r);
    setForm(
      r
        ? {
            agencyId: r.agencyId,
            providerId: r.providerId || '',
            storeId: r.storeId || '',
            pct: String(r.pctLabel),
            validFrom: isoToTashkentYmd(r.validFrom) || '',
            validTo: isoToTashkentYmd(r.validTo) || '',
            isActive: r.isActive,
          }
        : emptyForm()
    );
    setFormError('');
    setFormOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing && !form.agencyId) return setFormError(t('profitTz.rate_err_agency'));
    const pct = Number(form.pct.replace(',', '.'));
    if (form.pct.trim() === '' || !isFinite(pct) || pct < 0 || pct > 100) return setFormError(t('profitTz.scheme_err_value'));
    // Server 1 dan kichik sonni ulush deb oladi — doim ulushda yuboramiz (10% → 0.1)
    const pctFrac = Math.round(pct * 10000) / 1000000;
    setSaving(true);
    setFormError('');
    try {
      if (editing) {
        await axios.put(`/api/share-schemes/agent-rates/${editing.id}`, {
          pct: pctFrac,
          isActive: form.isActive,
          validFrom: form.validFrom || null,
          validTo: form.validTo || null,
        });
      } else {
        await axios.post('/api/share-schemes/agent-rates', {
          agencyId: form.agencyId,
          providerId: form.providerId || null,
          storeId: form.storeId || null,
          pct: pctFrac,
          validFrom: form.validFrom || undefined,
          validTo: form.validTo || undefined,
        });
      }
      setFormOpen(false);
      void load();
    } catch (err: any) {
      setFormError(err?.response?.data?.error || t('common.save_error'));
    } finally {
      setSaving(false);
    }
  };

  const period = (r: Rate) => {
    const from = ymdLabel(r.validFrom);
    const to = ymdLabel(r.validTo);
    return from || to ? `${from || '…'} — ${to || '…'}` : t('references.rules.noLimit');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-card border border-line bg-info-soft p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-3xl text-xs leading-relaxed text-fg-secondary">{t('profitTz.rates_note')}</p>
        {canEdit && (
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => openForm(null)}>
            {t('profitTz.rate_add')}
          </Button>
        )}
      </div>
      {!canEdit && <p className="text-xs text-fg-muted">{t('profitTz.read_only')}</p>}
      {error && <p className="text-sm text-danger">{error}</p>}

      <TableContainer>
        <Table>
          <Thead>
            <Tr>
              <Th>{t('common.agency')}</Th>
              <Th>{t('common.provider')}</Th>
              <Th>{t('common.store')}</Th>
              <Th align="right">{t('profitTz.agent_pct')}</Th>
              <Th>{t('profitTz.period')}</Th>
              {canEdit && <Th align="center">{t('common.actions')}</Th>}
            </Tr>
          </Thead>
          <Tbody>
            {!loading && rows.length === 0 && <TableEmpty colSpan={canEdit ? 6 : 5} title={t('profitTz.rates_empty')} />}
            {rows.map((r) => (
              <Tr key={r.id} className={r.isActive ? undefined : 'opacity-55'}>
                <Td className="font-semibold text-fg">
                  {r.agencyName || '—'}
                  {!r.isActive && (
                    <Badge tone="neutral" size="sm" className="ml-2">
                      {t('references.hidden')}
                    </Badge>
                  )}
                </Td>
                <Td className="text-fg-secondary">{r.providerName || t('profitTz.any_provider')}</Td>
                <Td className="text-fg-secondary">{r.storeName || t('profitTz.any_store')}</Td>
                <Td align="right" numeric className="font-semibold">
                  {r.pctLabel}%
                </Td>
                <Td numeric className="text-fg-muted">
                  {period(r)}
                </Td>
                {canEdit && (
                  <Td align="center">
                    <Button variant="ghost" size="icon" title={t('common.edit')} aria-label={t('common.edit')} onClick={() => openForm(r)}>
                      <Edit className="h-4 w-4" />
                    </Button>
                  </Td>
                )}
              </Tr>
            ))}
          </Tbody>
        </Table>
      </TableContainer>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? t('profitTz.rate_edit') : t('profitTz.rate_add')}
        description={t('profitTz.schemes_note_short')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="agent-rate-form" loading={saving}>
              {editing ? t('common.save') : t('common.add')}
            </Button>
          </>
        }
      >
        <form id="agent-rate-form" onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* Tahrirda agentlik/provayder/do'kon o'zgarmaydi (server faqat foiz, sana va faollikni qabul qiladi) */}
          <Field label={t('common.agency')} required={!editing}>
            <Select value={form.agencyId} disabled={!!editing} onChange={(e) => setForm({ ...form, agencyId: e.target.value })}>
              <option value="">—</option>
              {agencies
                .filter((a) => a.isActive !== false || a.id === form.agencyId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={t('profitTz.agent_pct')} required>
            <Input inputMode="decimal" value={form.pct} onChange={(e) => setForm({ ...form, pct: e.target.value })} placeholder="10" className="tabular-nums" />
          </Field>
          <Field label={t('common.provider')}>
            <Select value={form.providerId} disabled={!!editing} onChange={(e) => setForm({ ...form, providerId: e.target.value })}>
              <option value="">{t('profitTz.any_provider')}</option>
              {providers
                .filter((p) => p.isActive !== false || p.id === form.providerId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={t('common.store')}>
            <Select value={form.storeId} disabled={!!editing} onChange={(e) => setForm({ ...form, storeId: e.target.value })}>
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
          <Field label={t('profitTz.valid_from')}>
            <Input type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
          </Field>
          <Field label={t('profitTz.valid_to')}>
            <Input type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
          </Field>
          {editing && (
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-sm text-fg-secondary sm:col-span-2">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="h-4 w-4 shrink-0 rounded border-line-strong accent-brand"
              />
              {t('profitTz.active')}
            </label>
          )}
          {formError && <p className="text-xs font-semibold text-danger sm:col-span-2">{formError}</p>}
        </form>
      </Modal>
    </div>
  );
};
