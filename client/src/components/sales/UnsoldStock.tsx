import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ChevronDown, Clock } from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { formatDate, formatMoney } from '../../utils/format';
import { Badge, Card, cn } from '../ui';

interface UnsoldItem {
  id: string;
  dealNumber: number;
  date: string;
  productName?: string | null;
  imeiBarcode?: string | null;
  withdrawnLimit: number | string;
  buyout: number;
  daysInStock: number;
  storeName?: string;
  providerName?: string;
  status: string;
}

/**
 * Omborda 7 kundan ko'p turgan (sotilmagan) tovarlar — GET /api/inventory/unsold?days=7 (TZ 13.12.2026).
 * Yig'iladigan kartochka; `reloadKey` o'zgarsa qayta yuklanadi (sotuvdan keyin).
 */
export const UnsoldStock: React.FC<{ days?: number; reloadKey?: unknown }> = ({ days = 7, reloadKey }) => {
  const { t } = useTranslation();
  const [items, setItems] = useState<UnsoldItem[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    axios
      .get('/api/inventory/unsold', { params: { days } })
      .then((r) => {
        if (!alive) return;
        setItems(Array.isArray(r.data?.items) ? r.data.items : []);
        setError('');
      })
      .catch((e) => alive && setError(e?.response?.data?.error || t('errors.network')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, reloadKey]);

  if (!error && items.length === 0) return null;
  const buyoutSum = items.reduce((s, it) => s + (Number(it.buyout) || 0), 0);

  return (
    <Card padding="none" className="border-warning/40">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={open}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Clock className="h-4 w-4 shrink-0 text-warning" />
          <span className="font-semibold text-fg">{t('profitTz.unsold_title', { days })}</span>
          <Badge tone="warning" size="sm">
            {items.length}
          </Badge>
          <span className="hidden truncate text-xs tabular-nums text-fg-muted sm:inline">
            {t('profitTz.unsold_sum', { amount: formatMoney(buyoutSum) })}
          </span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {error && <p className="px-4 pb-3 text-xs text-danger">{error}</p>}
      {open && items.length > 0 && (
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-fg-secondary">
                <th className="px-3 py-2">№</th>
                <th className="px-3 py-2">{t('common.date')}</th>
                <th className="px-3 py-2">{t('common.product_name')}</th>
                <th className="px-3 py-2">IMEI</th>
                <th className="px-3 py-2">{t('common.store')}</th>
                <th className="px-3 py-2 text-right">{t('common.withdrawn_limit')}</th>
                <th className="px-3 py-2 text-right">{t('profitTz.buyout')}</th>
                <th className="px-3 py-2 text-right">{t('profitTz.unsold_days')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((it) => (
                <tr key={it.id}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold text-accent">№{it.dealNumber}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-fg-secondary">{formatDate(it.date)}</td>
                  <td className="px-3 py-2 font-medium text-fg">{it.productName || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-fg-muted">{it.imeiBarcode || '—'}</td>
                  <td className="px-3 py-2 text-fg-secondary">
                    {it.storeName || '—'}
                    {it.providerName && <span className="block text-xs text-fg-muted">{it.providerName}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(it.withdrawnLimit)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(it.buyout)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Badge tone={it.daysInStock >= 14 ? 'danger' : 'warning'} size="sm" className="tabular-nums">
                      {t('profitTz.unsold_days_value', { count: it.daysInStock })}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};
