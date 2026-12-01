import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useTranslation } from '../../context/LanguageContext';
import { Button, Field, Input, Modal, Textarea } from '../ui';
import type { DdsBalances } from './constants';

type Opening = Record<'CASH' | 'BANK_CARD' | 'SETTLEMENT_ACCOUNT', number>;

interface Props {
  open: boolean;
  onClose: () => void;
  /** Kassa hisoblana boshlaydigan sana (YYYY-MM-DD) */
  cashStart: string;
  opening: Opening | null;
  onSaved: (result: { opening: Opening; balances: DdsBalances }) => void;
}

const ACCOUNTS: (keyof Opening)[] = ['CASH', 'BANK_CARD', 'SETTLEMENT_ACCOUNT'];
const LABEL: Record<keyof Opening, string> = {
  CASH: 'ddsPage.balance_cash',
  BANK_CARD: 'ddsPage.balance_card',
  SETTLEMENT_ACCOUNT: 'ddsPage.balance_settlement',
};
const digits = (s: string) => s.replace(/[^\d]/g, '');
const pretty = (s: string) => digits(s).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** Kassa boshlang'ich qoldig'i (egasi, 01.12.2026 — kassa yangi oydan): yangi oy boshida kassada haqiqatda bo'lgan pul. */
export const CashOpeningModal: React.FC<Props> = ({ open, onClose, cashStart, opening, onSaved }) => {
  const { t } = useTranslation();
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setValues(Object.fromEntries(ACCOUNTS.map((a) => [a, String(Math.round(opening?.[a] || 0))])));
    setReason('');
    setError('');
  }, [open, opening]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const body: Record<string, unknown> = { reason };
      for (const a of ACCOUNTS) body[a] = Number(digits(values[a] || '')) || 0;
      const res = await axios.put('/api/dds/opening', body);
      onSaved(res.data);
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.error || t('ddsPage.opening_error'));
    } finally {
      setSaving(false);
    }
  };

  const date = cashStart.split('-').reverse().join('.');
  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={t('ddsPage.opening_title', { date })}
      description={t('ddsPage.opening_text')}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={saving} disabled={reason.trim().length < 5}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {ACCOUNTS.map((a) => (
          <Field key={a} label={t(LABEL[a])}>
            <Input inputMode="numeric" value={pretty(values[a] || '')} onChange={(e) => setValues({ ...values, [a]: digits(e.target.value) })} />
          </Field>
        ))}
        <Field label={t('ddsPage.opening_reason')}>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('ddsPage.opening_reason_ph')} />
        </Field>
        {error && (
          <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
};

export default CashOpeningModal;
