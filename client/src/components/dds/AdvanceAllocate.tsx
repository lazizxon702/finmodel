import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Button } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatMoney } from '../../utils/format';
import { apiErrorMessage } from '../dashboard/period';
import { DealChecklist, type ChecklistItem } from './DealChecklist';

interface AdvanceData {
  rows: { id: string; txNumber: string; dateTime: string; amount: number; free: number }[];
  total: number;
}

interface Props {
  counterpartyId: string;
  counterpartyName: string;
  items: ChecklistItem[];
  /** Taqsimlangandan keyin cheklar ro'yxatini qayta yuklash uchun */
  onAllocated: () => void;
  disabled?: boolean;
}

/**
 * "Avansni taqsimlash": kontragentning cheklarga bog'lanmagan avansini tanlangan cheklarga
 * (eng eskisidan) bog'laydi — POST /api/dds/advances/allocate. Yangi pul yozilmaydi.
 */
export const AdvanceAllocate: React.FC<Props> = ({ counterpartyId, counterpartyName, items, onAllocated, disabled }) => {
  const { t } = useTranslation();
  const [adv, setAdv] = useState<AdvanceData | null>(null);
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setAdv(null);
    setOpen(false);
    setIds([]);
    setError(null);
    if (!counterpartyId) return;
    let cancelled = false;
    axios
      .get('/api/dds/advances', { params: { counterpartyId } })
      .then((res) => !cancelled && setAdv(res.data))
      .catch(() => !cancelled && setAdv(null));
    return () => {
      cancelled = true;
    };
  }, [counterpartyId, reload]);

  // Taqsimlash natijasi kontragent almashsa o'chadi
  useEffect(() => setResult(null), [counterpartyId]);

  if (!adv || !(adv.total > 0.5)) return result ? <p className="rounded-control bg-success-soft px-3 py-2 text-xs text-success">{result}</p> : null;

  const selectedLeft = items.filter((d) => ids.includes(d.id)).reduce((s, d) => s + d.left, 0);

  const allocate = async () => {
    if (!ids.length) return setError(t('ddsPage.adv_pick'));
    setBusy(true);
    setError(null);
    try {
      const res = await axios.post('/api/dds/advances/allocate', { counterpartyId, dealIds: ids });
      setResult(t('ddsPage.adv_done', { allocated: formatMoney(res.data?.allocated || 0), left: formatMoney(res.data?.left || 0), links: res.data?.links || 0 }));
      setIds([]);
      setOpen(false);
      setReload((x) => x + 1);
      onAllocated();
    } catch (err) {
      setError(apiErrorMessage(err, t('common.save_error')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-control border border-info/40 bg-info-soft/40 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-fg-secondary">
          {t('ddsPage.adv_title', { name: counterpartyName, total: formatMoney(adv.total) })}
          <span className="block text-fg-muted">{adv.rows.map((r) => `${r.txNumber}: ${formatMoney(r.free)}`).join(' · ')}</span>
        </p>
        <Button size="sm" variant="secondary" type="button" disabled={disabled || busy} onClick={() => setOpen((v) => !v)}>
          {open ? t('common.cancel') : t('ddsPage.adv_btn')}
        </Button>
      </div>
      {result && <p className="mt-2 text-success">{result}</p>}
      {open && (
        <div className="mt-2 space-y-2">
          <p className="text-fg-muted">{t('ddsPage.adv_hint')}</p>
          {items.length === 0 ? (
            <p className="text-fg-muted">{t('ddsPage.link_deals_empty')}</p>
          ) : (
            <DealChecklist name="dds-adv-deal" items={items} selected={ids} onSelect={setIds} disabled={busy || disabled} />
          )}
          {ids.length > 0 && (
            <p>
              {t('ddsPage.adv_selected', { selected: formatMoney(selectedLeft), will: formatMoney(Math.min(selectedLeft, adv.total)) })}
            </p>
          )}
          {error && <p className="text-danger">{error}</p>}
          <Button size="sm" type="button" loading={busy} disabled={disabled || !ids.length} onClick={allocate}>
            {t('ddsPage.adv_submit')}
          </Button>
        </div>
      )}
    </div>
  );
};
