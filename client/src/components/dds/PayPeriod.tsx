import React, { useEffect, useState } from 'react';
import { Field, Input, Select, cn } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { lastDayOfYm, monthLabel, shiftYm } from '../../services/periods';
import { todayYmd } from '../../utils/format';

/** Hisob shu kundan boshlanadi (server INCOME_LINK_START_YMD) */
const START_YMD = '2026-11-01';
const isMonth = (k: string) => /^\d{4}-\d{2}$/.test(k);
const dmy = (ymd: string) => ymd.split('-').reverse().join('.');

/** Davr matni: "2026-12" | "2026-12-01..2026-12-15" | "ALL" */
export const usePeriodLabel = () => {
  const { t, language } = useTranslation();
  return (key: string) => (key === 'ALL' ? t('payPeriod.all') : isMonth(key) ? monthLabel(key, language) : key.split('..').map(dmy).join(' – '));
};

/** Davr chegaralari (sana maydonlari uchun) */
const bounds = (key: string): [string, string] => {
  if (key === 'ALL') return [START_YMD, todayYmd()];
  if (isMonth(key)) return [`${key}-01`, lastDayOfYm(key)];
  const [a, b] = key.split('..');
  return [a, b];
};

interface Props {
  id: string;
  value: string;
  onChange: (key: string) => void;
  label?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}

/** "Davr" tanlovi (TZ 24.12.2026, 6-bo'lim): joriy oy | o'tgan oy | barcha davrlar | boshqa (sanalar) */
export const PayPeriodPicker: React.FC<Props> = ({ id, value, onChange, label, required, disabled, className }) => {
  const { t } = useTranslation();
  const periodLabel = usePeriodLabel();
  const current = todayYmd().slice(0, 7);
  const previous = shiftYm(current, -1);
  const known = [current, previous, 'ALL'].includes(value);
  const [custom, setCustom] = useState(!known && !isMonth(value));
  const [dates, setDates] = useState(() => bounds(value));
  const bad = custom && !(dates[0] && dates[1] && dates[0] <= dates[1]);

  // Tashqaridan o'zgarsa (kontragent yoki to'lov sanasi) — tanlov ham yangilanadi
  useEffect(() => {
    setDates(bounds(value));
    if (value === 'ALL') setCustom(false);
  }, [value]);

  const pick = (v: string) => {
    setCustom(v === 'CUSTOM');
    if (v !== 'CUSTOM') onChange(v);
  };
  const setDate = (i: 0 | 1, v: string) => {
    const next: [string, string] = i === 0 ? [v, dates[1]] : [dates[0], v];
    setDates(next);
    if (!next[0] || !next[1] || next[0] > next[1]) return;
    // To'liq oy — oy kaliti (server ham shunday saqlaydi)
    const ym = next[0].slice(0, 7);
    onChange(next[0].endsWith('-01') && next[1] === lastDayOfYm(ym) ? ym : next.join('..'));
  };

  return (
    <div className={cn('space-y-2', className)}>
      <Field label={label || t('payPeriod.label')} required={required} htmlFor={id}>
        <Select id={id} value={custom ? 'CUSTOM' : value} disabled={disabled} onChange={(e) => pick(e.target.value)}>
          <option value={current}>{t('payPeriod.current', { month: periodLabel(current) })}</option>
          <option value={previous}>{t('payPeriod.previous', { month: periodLabel(previous) })}</option>
          {!known && !custom && <option value={value}>{periodLabel(value)}</option>}
          <option value="ALL">{t('payPeriod.all')}</option>
          <option value="CUSTOM">{t('payPeriod.custom')}</option>
        </Select>
      </Field>
      {custom && (
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('payPeriod.from')} htmlFor={`${id}-from`}>
            <Input id={`${id}-from`} type="date" min={START_YMD} value={dates[0]} disabled={disabled} onChange={(e) => setDate(0, e.target.value)} />
          </Field>
          <Field label={t('payPeriod.to')} htmlFor={`${id}-to`} error={bad ? t('payPeriod.bad') : undefined}>
            <Input id={`${id}-to`} type="date" min={START_YMD} value={dates[1]} disabled={disabled} onChange={(e) => setDate(1, e.target.value)} />
          </Field>
        </div>
      )}
    </div>
  );
};
