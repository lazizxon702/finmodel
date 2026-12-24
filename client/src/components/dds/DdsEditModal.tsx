import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useTranslation } from '../../context/LanguageContext';
import { apiErrorMessage } from '../dashboard/period';
import { Button, Field, Input, Modal, Select, Textarea } from '../ui';
import { formatMoney } from '../../utils/format';
import type { DdsTransaction } from '../../types';
import { DDS_ACCOUNTS, type DdsBalances } from './constants';
import { PayPeriodPicker } from './PayPeriod';
import { ExtraFields, useDdsCriteria, type ExtraValues } from './ExtraFields';

interface EditInfo {
  scope: 'FULL' | 'CHECK' | 'LEDGER' | 'NOTE' | 'BLOCKED';
  reason: string | null;
  fields: string[];
}

interface Props {
  tx: DdsTransaction | null;
  onClose: () => void;
  onSaved: (result: { tx: DdsTransaction; balances: DdsBalances; changed: string[] }) => void;
}

const digits = (s: string) => s.replace(/[^\d]/g, '');
const pretty = (s: string) => digits(s).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
/** ISO → Toshkent kuni (YYYY-MM-DD) */
const tashkentYmd = (iso: string) => new Date(new Date(iso).getTime() + 5 * 3600_000).toISOString().slice(0, 10);

/** DDS yozuvini tahrirlash (egasi, 15.12.2026; ADMIN/CFO). Qaysi maydon o'zgarishini server aytadi (edit-info). */
export const DdsEditModal: React.FC<Props> = ({ tx, onClose, onSaved }) => {
  const { t } = useTranslation();
  const open = !!tx;
  const criteria = useDdsCriteria(open);
  const [info, setInfo] = useState<EditInfo | null>(null);
  const [form, setForm] = useState({ date: '', account: 'CASH', amount: '', categoryName: '', expenseType: 'OPEX', sourcePerson: '', description: '' });
  const [extra, setExtra] = useState<ExtraValues>({});
  const [payMonth, setPayMonth] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!tx) return;
    setInfo(null);
    setError('');
    setReason('');
    setPayMonth(tx.payMonth || '');
    setForm({
      date: tashkentYmd(tx.dateTime),
      account: tx.account,
      amount: String(Math.round(tx.amount)),
      categoryName: tx.categoryName,
      expenseType: tx.expenseType,
      sourcePerson: tx.sourcePerson || '',
      description: tx.description || '',
    });
    setExtra(Object.fromEntries((tx.extra || []).map((e) => [e.id, e.value])));
    axios
      .get(`/api/dds/${tx.id}/edit-info`)
      .then((r) => setInfo(r.data))
      .catch((e) => setError(apiErrorMessage(e, t('ddsEdit.error'))));
  }, [tx, t]);

  const can = (f: string) => !!info?.fields.includes(f);
  const patch = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));

  const save = async () => {
    if (!tx || !info) return;
    setSaving(true);
    setError('');
    try {
      const body: Record<string, unknown> = { editReason: reason.trim() };
      if (can('dateTime') && form.date !== tashkentYmd(tx.dateTime)) body.dateTime = form.date;
      if (can('account') && form.account !== tx.account) body.account = form.account;
      if (can('amount') && Number(digits(form.amount)) !== Math.round(tx.amount)) body.amount = Number(digits(form.amount));
      if (can('categoryName') && form.categoryName.trim() !== tx.categoryName) body.categoryName = form.categoryName.trim();
      if (can('expenseType') && tx.type === 'EXPENSE' && form.expenseType !== tx.expenseType) body.expenseType = form.expenseType;
      if (can('sourcePerson') && form.sourcePerson.trim() !== (tx.sourcePerson || '')) body.sourcePerson = form.sourcePerson.trim();
      if (can('description') && form.description.trim() !== (tx.description || '')) body.description = form.description.trim();
      if (can('extra')) body.extra = extra;
      if (payMonth && payMonth !== tx.payMonth) body.payMonth = payMonth;
      const res = await axios.put(`/api/dds/${tx.id}`, body);
      onSaved(res.data);
      onClose();
    } catch (e) {
      setError(apiErrorMessage(e, t('ddsEdit.error')));
    } finally {
      setSaving(false);
    }
  };

  const blocked = info?.scope === 'BLOCKED';
  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={tx ? t('ddsEdit.title', { tx: tx.txNumber }) : ''}
      description={info ? (blocked && info.reason ? info.reason : t(`ddsEdit.scope_${info.scope}`)) : undefined}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={saving} disabled={!info || blocked || reason.trim().length < 5}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      {tx && (
        <div className="space-y-4">
          <p className="text-sm text-fg-secondary">
            {tx.categoryName} · <span className="font-semibold tabular-nums text-fg">{formatMoney(tx.amount)}</span>
            {tx.deal ? ` · #${tx.deal.dealNumber}` : ''}
          </p>
          {info && !blocked && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('ddsEdit.date')}>
                  <Input type="date" value={form.date} onChange={(e) => patch({ date: e.target.value })} disabled={!can('dateTime') || saving} />
                </Field>
                <Field label={t('ddsEdit.account')}>
                  <Select value={form.account} onChange={(e) => patch({ account: e.target.value })} disabled={!can('account') || saving}>
                    {DDS_ACCOUNTS.map((a) => (
                      <option key={a} value={a}>
                        {t(`accounts.${a}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('ddsEdit.amount')}>
                  <Input inputMode="numeric" value={pretty(form.amount)} onChange={(e) => patch({ amount: digits(e.target.value) })} disabled={!can('amount') || saving} />
                </Field>
                {can('categoryName') && (
                  <Field label={t('ddsEdit.category')}>
                    <Input value={form.categoryName} onChange={(e) => patch({ categoryName: e.target.value })} disabled={saving} />
                  </Field>
                )}
                {can('expenseType') && tx.type === 'EXPENSE' && (
                  <Field label={t('ddsEdit.expense_type')}>
                    <Select value={form.expenseType} onChange={(e) => patch({ expenseType: e.target.value })} disabled={saving}>
                      <option value="COGS">COGS</option>
                      <option value="OPEX">OPEX</option>
                      <option value="INCOME_TRANSFER">INCOME_TRANSFER</option>
                    </Select>
                  </Field>
                )}
                {can('sourcePerson') && (
                  <Field label={t('ddsEdit.person')}>
                    <Input value={form.sourcePerson} onChange={(e) => patch({ sourcePerson: e.target.value })} disabled={saving} />
                  </Field>
                )}
              </div>
              {payMonth && (
                <div>
                  <PayPeriodPicker key={tx.id} id="dds-edit-period" value={payMonth} disabled={saving} onChange={setPayMonth} />
                  <p className="mt-1 text-xs text-fg-muted">{t('payPeriod.edit_hint')}</p>
                </div>
              )}
              <Field label={t('ddsEdit.description')}>
                <Textarea rows={2} value={form.description} onChange={(e) => patch({ description: e.target.value })} disabled={!can('description') || saving} />
              </Field>
              <ExtraFields criteria={criteria} type={tx.type} values={extra} onChange={setExtra} disabled={saving} />
              <Field label={t('ddsEdit.reason')}>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('ddsEdit.reason_ph')} disabled={saving} />
              </Field>
            </>
          )}
          {error && (
            <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
};

export default DdsEditModal;
