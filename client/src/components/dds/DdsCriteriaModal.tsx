import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useTranslation } from '../../context/LanguageContext';
import { apiErrorMessage } from '../dashboard/period';
import { Badge, Button, Field, Input, Modal, Select } from '../ui';
import type { DdsCriterion } from './ExtraFields';

interface Props {
  open: boolean;
  onClose: () => void;
}

const EMPTY = { name: '', kind: 'TEXT', options: '', appliesTo: 'BOTH', required: false };

/** Kirim/chiqim uchun qo'shimcha mezonlar spravochnigi (egasi, 15.12.2026; ADMIN/CFO). O'chirish = nofaol qilish. */
export const DdsCriteriaModal: React.FC<Props> = ({ open, onClose }) => {
  const { t } = useTranslation();
  const [list, setList] = useState<DdsCriterion[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    axios
      .get('/api/dds/criteria?all=1')
      .then((r) => setList(Array.isArray(r.data) ? r.data : []))
      .catch((e) => setError(apiErrorMessage(e, t('common.load_error'))));
  }, [t]);

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY);
    setEditId(null);
    setError('');
    load();
  }, [open, load]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const body = { ...form, options: form.options };
      if (editId) await axios.put(`/api/dds/criteria/${editId}`, body);
      else await axios.post('/api/dds/criteria', body);
      setForm(EMPTY);
      setEditId(null);
      load();
    } catch (e) {
      setError(apiErrorMessage(e, t('common.save_error')));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (c: DdsCriterion) => {
    setError('');
    try {
      await axios.put(`/api/dds/criteria/${c.id}`, { isActive: !c.isActive });
      load();
    } catch (e) {
      setError(apiErrorMessage(e, t('common.save_error')));
    }
  };

  const startEdit = (c: DdsCriterion) => {
    setEditId(c.id);
    setForm({ name: c.name, kind: c.kind, options: c.options.join(', '), appliesTo: c.appliesTo, required: c.required });
  };

  return (
    <Modal open={open} onClose={() => !saving && onClose()} title={t('ddsEdit.criteria_title')} description={t('ddsEdit.criteria_text')} size="lg">
      <div className="space-y-5">
        <div className="space-y-3 rounded-control border border-line p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('ddsEdit.crit_name')}>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('ddsEdit.crit_name_ph')} disabled={saving} />
            </Field>
            <Field label={t('ddsEdit.crit_kind')}>
              <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} disabled={saving}>
                {['TEXT', 'NUMBER', 'SELECT', 'DATE'].map((k) => (
                  <option key={k} value={k}>
                    {t(`ddsEdit.kind_${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {form.kind === 'SELECT' && (
              <Field label={t('ddsEdit.crit_options')} className="sm:col-span-2">
                <Input value={form.options} onChange={(e) => setForm({ ...form, options: e.target.value })} placeholder={t('ddsEdit.crit_options_ph')} disabled={saving} />
              </Field>
            )}
            <Field label={t('ddsEdit.crit_applies')}>
              <Select value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value })} disabled={saving}>
                {['BOTH', 'INCOME', 'EXPENSE'].map((k) => (
                  <option key={k} value={k}>
                    {t(`ddsEdit.applies_${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium text-fg">
              <input type="checkbox" checked={form.required} onChange={(e) => setForm({ ...form, required: e.target.checked })} disabled={saving} />
              {t('ddsEdit.crit_required')}
            </label>
          </div>
          <div className="flex justify-end gap-2">
            {editId && (
              <Button variant="secondary" onClick={() => { setEditId(null); setForm(EMPTY); }} disabled={saving}>
                {t('common.cancel')}
              </Button>
            )}
            <Button onClick={save} loading={saving} disabled={form.name.trim().length < 2}>
              {editId ? t('ddsEdit.crit_save') : t('ddsEdit.crit_add')}
            </Button>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}

        {list.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('ddsEdit.criteria_empty')}</p>
        ) : (
          <ul className="divide-y divide-line rounded-control border border-line">
            {list.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className={c.isActive ? '' : 'opacity-50'}>
                  <p className="font-medium text-fg">
                    {c.name}{' '}
                    {c.required && <Badge tone="warning" size="sm">{t('ddsEdit.crit_required_tag')}</Badge>}{' '}
                    {!c.isActive && <Badge tone="neutral" size="sm">{t('ddsEdit.crit_inactive')}</Badge>}
                  </p>
                  <p className="text-xs text-fg-muted">
                    {t(`ddsEdit.kind_${c.kind}`)} · {t(`ddsEdit.applies_${c.appliesTo}`)}
                    {c.kind === 'SELECT' && c.options.length ? ` · ${c.options.join(', ')}` : ''}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <Button variant="ghost" size="sm" onClick={() => startEdit(c)}>
                    {t('ddsEdit.crit_edit')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => toggle(c)}>
                    {c.isActive ? t('ddsEdit.crit_off') : t('ddsEdit.crit_on')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
};

export default DdsCriteriaModal;
