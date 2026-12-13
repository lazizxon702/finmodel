import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Check, Plus, Search, UserPlus, X } from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { AmountInput } from '../AmountInput';
import { Button, Field, Input, Select, controlClass, cn } from '../ui';
import { formatMoney } from '../../utils/format';

export interface BuyerRef {
  id: string;
  name: string;
  phone?: string | null;
  type?: string | null;
  debtLimit?: number | string | null;
  payDays?: number | null;
  isActive?: boolean;
}

export const BUYER_TYPES = ['PHONES', 'TECH', 'RETAIL'] as const;

interface Props {
  value: BuyerRef | null;
  onChange: (buyer: BuyerRef | null) => void;
  /** Oyna har ochilganda yangilanadi */
  open: boolean;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const emptyNew = () => ({ name: '', phone: '', type: 'PHONES', debtLimit: 0, payDays: '' });

/**
 * Xaridor tanlash (TZ 13.12.2026): faqat spravochnikdan tanlanadi yoki "+ Yangi xaridor" bilan qo'shiladi.
 * Erkin matn sotuvga ketmaydi — server ham nomni spravochnikda tekshiradi (BUYER_UNKNOWN).
 */
export const BuyerPicker: React.FC<Props> = ({ value, onChange, open }) => {
  const { t } = useTranslation();
  const [buyers, setBuyers] = useState<BuyerRef[]>([]);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(emptyNew);
  const [similar, setSimilar] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const blurTimer = useRef<number>();

  const load = () =>
    axios
      .get('/api/references/buyers')
      .then((r) => setBuyers(Array.isArray(r.data) ? r.data : []))
      .catch(() => setBuyers([]));

  useEffect(() => {
    if (!open) return;
    void load();
    setQuery('');
    setCreating(false);
    setForm(emptyNew());
    setSimilar([]);
    setError('');
  }, [open]);

  useEffect(() => () => window.clearTimeout(blurTimer.current), []);

  const suggestions = useMemo(() => {
    const q = norm(query);
    const digits = q.replace(/\D/g, '');
    const list = q
      ? buyers.filter((b) => norm(b.name).includes(q) || (digits.length >= 3 && (b.phone || '').replace(/\D/g, '').includes(digits)))
      : buyers;
    return list.slice(0, 30);
  }, [buyers, query]);

  const pick = (b: BuyerRef) => {
    onChange(b);
    setQuery('');
    setFocused(false);
    setCreating(false);
    setSimilar([]);
    setError('');
  };

  const startCreate = () => {
    setForm({ ...emptyNew(), name: query.trim() });
    setSimilar([]);
    setError('');
    setCreating(true);
    setFocused(false);
  };

  const create = async (confirmSimilar = false) => {
    if (!form.name.trim()) return setError(t('profitTz.buyer_name_required'));
    setBusy(true);
    setError('');
    try {
      const res = await axios.post('/api/references/buyers', {
        name: form.name.trim(),
        phone: form.phone.trim() || undefined,
        type: form.type,
        debtLimit: form.debtLimit > 0 ? form.debtLimit : null,
        payDays: form.payDays === '' ? null : Number(form.payDays),
        isWholesale: form.type !== 'RETAIL',
        ...(confirmSimilar ? { confirmSimilar: true } : {}),
      });
      const created: BuyerRef = res.data;
      setBuyers((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      pick(created);
    } catch (e: any) {
      const data = e?.response?.data;
      if (data?.code === 'BUYER_SIMILAR' && Array.isArray(data.similar)) {
        setSimilar(data.similar);
      } else {
        setError(data?.error || t('common.save_error'));
      }
    } finally {
      setBusy(false);
    }
  };

  // O'xshash xaridorni tanlash: ro'yxatda bo'lmasa (yangi yuklangan) — qayta yuklab topamiz
  const pickSimilar = async (s: { id: string; name: string }) => {
    const found = buyers.find((b) => b.id === s.id);
    if (found) return pick(found);
    pick({ id: s.id, name: s.name });
    void load();
  };

  if (value) {
    return (
      <Field label={t('sales.form.buyer')} required>
        <div className="flex items-center gap-2 rounded-control border border-accent bg-brand-soft/50 px-3 py-2">
          <Check className="h-4 w-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold text-fg">{value.name}</span>
            <span className="block truncate text-xs text-fg-muted">
              {[value.phone, value.type ? t(`profitTz.buyer_type.${value.type}`) : '', Number(value.debtLimit) > 0 ? t('profitTz.buyer_limit_short', { amount: formatMoney(value.debtLimit) }) : '']
                .filter(Boolean)
                .join(' · ') || '—'}
            </span>
          </span>
          <Button size="icon" variant="ghost" onClick={() => onChange(null)} aria-label={t('profitTz.buyer_change')} title={t('profitTz.buyer_change')}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </Field>
    );
  }

  return (
    <Field label={t('sales.form.buyer')} required hint={creating ? undefined : t('profitTz.buyer_pick_hint')}>
      <div className="relative">
        <Input
          type="text"
          leftIcon={<Search />}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setFocused(true);
          }}
          onFocus={() => {
            window.clearTimeout(blurTimer.current);
            setFocused(true);
          }}
          onBlur={() => {
            blurTimer.current = window.setTimeout(() => setFocused(false), 150);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const exact = buyers.find((b) => norm(b.name) === norm(query));
            if (exact) pick(exact);
            else if (suggestions.length === 1) pick(suggestions[0]);
          }}
          placeholder={t('profitTz.buyer_search')}
          aria-label={t('profitTz.buyer_search')}
          autoComplete="off"
        />
        {focused && !creating && (
          <ul className="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-card border border-line bg-surface shadow-lg">
            {suggestions.length === 0 ? (
              <li className="px-3 py-2 text-xs text-fg-muted">{t('profitTz.buyer_none')}</li>
            ) : (
              suggestions.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(b)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-brand-soft/50"
                  >
                    <span className="min-w-0 truncate font-medium text-fg">{b.name}</span>
                    <span className="shrink-0 text-xs text-fg-muted">
                      {[b.phone, b.type ? t(`profitTz.buyer_type.${b.type}`) : ''].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              ))
            )}
            <li className="border-t border-line">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={startCreate}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-semibold text-accent hover:bg-brand-soft/50"
              >
                <Plus className="h-4 w-4" />
                {t('profitTz.buyer_new')}
                {query.trim() && <span className="truncate font-normal text-fg-secondary">«{query.trim()}»</span>}
              </button>
            </li>
          </ul>
        )}
      </div>

      {!creating && (
        <Button size="sm" variant="ghost" className="mt-1 px-1" leftIcon={<UserPlus className="h-4 w-4" />} onClick={startCreate}>
          {t('profitTz.buyer_new')}
        </Button>
      )}

      {creating && (
        <div
          className="mt-2 space-y-2 rounded-card border border-line bg-surface-2 p-3"
          onKeyDown={(e) => {
            // Enter sotuv formasini yubormasin
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
              e.preventDefault();
              if (similar.length === 0) void create(false);
            }
          }}
        >
          <div className="text-xs font-semibold text-fg-secondary">{t('profitTz.buyer_new_title')}</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label={t('profitTz.buyer_name')} required>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </Field>
            <Field label={t('common.phone')}>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" />
            </Field>
            <Field label={t('profitTz.buyer_type_label')}>
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {BUYER_TYPES.map((k) => (
                  <option key={k} value={k}>
                    {t(`profitTz.buyer_type.${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('profitTz.buyer_debt_limit')}>
              <AmountInput value={form.debtLimit} onChange={(v) => setForm({ ...form, debtLimit: Number(v) || 0 })} className={cn(controlClass, 'tabular-nums')} placeholder="0" />
            </Field>
            <Field label={t('profitTz.buyer_pay_days')}>
              <Input
                type="number"
                min={0}
                value={form.payDays}
                onChange={(e) => setForm({ ...form, payDays: e.target.value })}
                className="tabular-nums"
              />
            </Field>
          </div>

          {similar.length > 0 && (
            <div className="space-y-2 rounded-control border border-warning/40 bg-warning-soft p-2.5 text-xs">
              <p className="font-semibold text-warning">{t('profitTz.buyer_similar', { names: similar.map((s) => s.name).join(', ') })}</p>
              <div className="flex flex-wrap gap-1.5">
                {similar.map((s) => (
                  <Button key={s.id} size="sm" variant="secondary" onClick={() => pickSimilar(s)}>
                    {t('profitTz.buyer_pick_this', { name: s.name })}
                  </Button>
                ))}
                <Button size="sm" variant="ghost" className="text-warning" loading={busy} onClick={() => create(true)}>
                  {t('profitTz.buyer_add_anyway')}
                </Button>
              </div>
            </div>
          )}

          {error && <p className="text-xs font-semibold text-danger">{error}</p>}

          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
              {t('common.cancel')}
            </Button>
            {similar.length === 0 && (
              <Button size="sm" loading={busy} onClick={() => create(false)}>
                {t('common.add')}
              </Button>
            )}
          </div>
        </div>
      )}
    </Field>
  );
};
