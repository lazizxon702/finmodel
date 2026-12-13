import React, { useMemo, useState } from 'react';
import axios from 'axios';
import { GitMerge } from 'lucide-react';
import { Button, Field, Input, Modal } from '../ui';
import { useTranslation } from '../../context/LanguageContext';

interface BuyerLite {
  id: string;
  name: string;
  phone?: string | null;
  isActive?: boolean;
}

interface Props {
  /** Birlashtirilib o'chadigan (takror) xaridor */
  from: BuyerLite;
  buyers: BuyerLite[];
  onClose: () => void;
  onDone: (msg: string) => void;
}

/** Takror xaridorni boshqasiga birlashtirish (ADMIN): sotuvlar va cheklar ko'chadi, takror o'chadi */
export const BuyerMergeModal: React.FC<Props> = ({ from, buyers, onClose, onDone }) => {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [intoId, setIntoId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const options = useMemo(() => {
    const s = q.trim().toLowerCase();
    return buyers
      .filter((b) => b.id !== from.id)
      .filter((b) => !s || b.name.toLowerCase().includes(s) || (b.phone || '').includes(s))
      .slice(0, 50);
  }, [buyers, from.id, q]);
  const into = buyers.find((b) => b.id === intoId);

  const submit = async () => {
    if (!into) return setError(t('profitTz.merge_pick'));
    if (!window.confirm(t('profitTz.merge_confirm', { from: from.name, into: into.name }))) return;
    setBusy(true);
    setError('');
    try {
      const res = await axios.post(`/api/references/buyers/${from.id}/merge`, { intoId: into.id });
      onDone(t('profitTz.merge_done', { into: res.data?.into || into.name, sales: res.data?.sales ?? 0, deals: res.data?.deals ?? 0 }));
    } catch (e: any) {
      setError(e?.response?.data?.error || t('common.save_error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('profitTz.merge_title', { name: from.name })}
      description={t('profitTz.merge_hint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" leftIcon={<GitMerge className="h-4 w-4" />} loading={busy} disabled={!into} onClick={submit}>
            {t('profitTz.merge')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('profitTz.merge_into')}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('profitTz.buyer_search')} autoFocus />
        </Field>
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-control border border-line">
          {options.length === 0 && <li className="px-3 py-2 text-xs text-fg-muted">{t('profitTz.buyer_none')}</li>}
          {options.map((b) => (
            <li key={b.id}>
              <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-surface-2">
                <input type="radio" name="merge-into" checked={intoId === b.id} onChange={() => setIntoId(b.id)} className="accent-brand" />
                <span className="min-w-0 flex-1 truncate font-medium text-fg">{b.name}</span>
                <span className="shrink-0 text-xs text-fg-muted">{b.phone || ''}</span>
              </label>
            </li>
          ))}
        </ul>
        {error && <p className="text-xs font-semibold text-danger">{error}</p>}
      </div>
    </Modal>
  );
};
