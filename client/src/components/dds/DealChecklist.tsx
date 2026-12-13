import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { cn, controlClass } from '../ui';
import { AmountInput } from '../AmountInput';
import { useTranslation } from '../../context/LanguageContext';
import { formatDate, formatMoney } from '../../utils/format';

/** Ro'yxatdagi bitta chek (kirim yoki agentga to'lov uchun umumiy ko'rinish) */
export interface ChecklistItem {
  id: string;
  dealNumber: number;
  date: string;
  /** Qidiruv uchun matn (mijoz, do'kon, provayder, agent) */
  searchText: string;
  /** Ikkinchi qator: do'kon · provayder · mijoz */
  subtitle: string;
  /** Kichik ko'rsatkichlar: kutilgan, kelgan va h.k. */
  metrics: { label: string; value: string; tone?: 'danger' | 'muted' }[];
  /** Qoldiq (tanlanganlar yig'indisi shundan) */
  left: number;
  badge?: React.ReactNode;
}

interface Props {
  items: ChecklistItem[];
  selected: string[];
  onSelect: (ids: string[]) => void;
  /** Faqat bitta chek tanlanadi (tovar o'rniga pul) */
  single?: boolean;
  /** Qo'lda taqsimlash: har tanlangan chekka summa */
  manual?: boolean;
  amounts?: Record<string, number>;
  onAmounts?: (a: Record<string, number>) => void;
  disabled?: boolean;
  name: string;
}

/** Cheklar ro'yxati: qidiruv, ko'rinayotganlarni belgilash, qo'lda summa */
export const DealChecklist: React.FC<Props> = ({ items, selected, onSelect, single, manual, amounts = {}, onAmounts, disabled, name }) => {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const visible = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/^#/, '');
    if (!s) return items;
    return items.filter((d) => String(d.dealNumber).includes(s) || d.searchText.toLowerCase().includes(s));
  }, [items, q]);
  const allVisibleOn = visible.length > 0 && visible.every((d) => selected.includes(d.id));

  const toggleAll = () => {
    const ids = visible.map((d) => d.id);
    if (allVisibleOn) onSelect(selected.filter((x) => !ids.includes(x)));
    else onSelect(Array.from(new Set([...selected, ...ids])));
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[10rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-muted" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('ddsPage.chk_search')}
            aria-label={t('ddsPage.chk_search')}
            className={cn(controlClass, 'h-8 pl-8 text-xs')}
          />
        </div>
        {!single && visible.length > 1 && (
          <button type="button" disabled={disabled} className="text-xs font-semibold text-accent hover:underline" onClick={toggleAll}>
            {allVisibleOn ? t('ddsPage.link_none') : t('ddsPage.link_all')}
          </button>
        )}
      </div>
      {visible.length === 0 ? (
        <p className="mt-2 text-xs text-fg-muted">{t('ddsPage.chk_nothing')}</p>
      ) : (
        <div className="mt-2 max-h-64 space-y-1 overflow-y-auto pr-1">
          {visible.map((d) => {
            const on = selected.includes(d.id);
            return (
              <div key={d.id} className={cn('rounded-control border px-2 py-1.5 text-xs', on ? 'border-brand bg-brand/5' : 'border-line bg-surface')}>
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    className="mt-0.5"
                    type={single ? 'radio' : 'checkbox'}
                    name={name}
                    checked={on}
                    disabled={disabled}
                    onChange={() => onSelect(single ? [d.id] : on ? selected.filter((x) => x !== d.id) : [...selected, d.id])}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span className="font-semibold tabular-nums">#{d.dealNumber}</span>
                      <span className="text-fg-muted">{formatDate(d.date)}</span>
                      {d.badge}
                      <span className="ml-auto font-semibold tabular-nums">{formatMoney(d.left)}</span>
                    </span>
                    <span className="block truncate text-fg-muted">{d.subtitle}</span>
                    <span className="mt-0.5 flex flex-wrap gap-x-3 text-[11px]">
                      {d.metrics.map((m) => (
                        <span key={m.label} className={m.tone === 'danger' ? 'font-semibold text-danger' : 'text-fg-muted'}>
                          {m.label}: <span className="tabular-nums">{m.value}</span>
                        </span>
                      ))}
                    </span>
                  </span>
                </label>
                {manual && on && onAmounts && (
                  <div className="mt-1 flex items-center gap-2 pl-6">
                    <span className="text-[11px] text-fg-muted">{t('ddsPage.chk_manual_amount')}</span>
                    <AmountInput
                      value={amounts[d.id] || 0}
                      onChange={(v) => onAmounts({ ...amounts, [d.id]: v })}
                      disabled={disabled}
                      className={cn(controlClass, 'h-7 w-36 text-xs tabular-nums', (amounts[d.id] || 0) > d.left + 0.5 && 'border-danger')}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/** Tanlangan cheklarga qo'lda yozilgan summalar (faqat tanlanganlari) */
export function manualTotal(selected: string[], amounts: Record<string, number>): number {
  return selected.reduce((s, id) => s + (Number(amounts[id]) || 0), 0);
}
