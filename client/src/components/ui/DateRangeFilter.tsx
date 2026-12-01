import React from 'react';
import { cn } from '../../lib/cn';
import { useTranslation } from '../../context/LanguageContext';
import { periodRange, todayYmd, type PeriodMode, type PeriodRange } from '../../utils/format';
import { SegmentedControl } from './Tabs';
import { controlClass } from './Field';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge } from './Badge';
import { lastDayOfYm, monthLabel, shiftYm, statusOf, usePeriods } from '../../services/periods';

export type DateRangeValue = PeriodRange;

export interface DateRangeFilterProps {
  /** { mode, startDate, endDate } — sanalar YYYY-MM-DD, Asia/Tashkent kuni bo'yicha; 'all' da ikkalasi '' */
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  /** Ko'rsatiladigan tez tugmalar (standart: today, week, month, all) */
  modes?: Exclude<PeriodMode, 'custom'>[];
  /** Sana oralig'i maydonlarini yashirish */
  hideCustomRange?: boolean;
  /** Oy almashtirgichni (◀ Dekabr 2026 ▶) yashirish */
  hideMonthSwitcher?: boolean;
  className?: string;
}

/** Boshlang'ich qiymat: const [range, setRange] = useState(() => defaultDateRange('month')) */
export function defaultDateRange(mode: PeriodMode = 'today'): DateRangeValue {
  return periodRange(mode);
}

/**
 * Davr filtri: tez tugmalar (Bugun / Hafta / Oy / Hammasi) + sana oralig'i.
 * Sana qo'lda o'zgartirilsa mode = 'custom' bo'ladi.
 *
 *   const [range, setRange] = useState(() => defaultDateRange('today'));
 *   <DateRangeFilter value={range} onChange={setRange} />
 *   // API: params: { startDate: range.startDate || undefined, endDate: range.endDate || undefined }
 */
export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({
  value,
  onChange,
  modes = ['today', 'week', 'month', 'all'],
  hideCustomRange,
  hideMonthSwitcher,
  className,
}) => {
  const { t, language } = useTranslation();
  const periods = usePeriods();

  // Oy almashtirgich: ko'rsatilayotgan oy = oraliq boshlanishining oyi (oraliq bo'sh bo'lsa — joriy oy)
  const currentYm = todayYmd().slice(0, 7);
  const shownYm = (value.startDate || todayYmd()).slice(0, 7);
  const wholeMonth = value.startDate.slice(0, 7) === value.endDate.slice(0, 7) && value.startDate.endsWith('-01');
  const goMonth = (ym: string) =>
    onChange(ym === currentYm ? periodRange('month') : { mode: 'custom', startDate: `${ym}-01`, endDate: lastDayOfYm(ym) });
  const shownStatus = statusOf(periods, shownYm);
  const stepClass =
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-surface hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 sm:h-8 sm:w-8';

  const items = modes.map((mode) => ({ value: mode as PeriodMode, label: t(`period.${mode}`) }));

  const setStart = (startDate: string) => {
    // Boshlanish tugashdan keyin bo'lib qolmasin
    const endDate = value.endDate && startDate && startDate > value.endDate ? startDate : value.endDate;
    onChange({ mode: 'custom', startDate, endDate });
  };
  const setEnd = (endDate: string) => {
    const startDate = value.startDate && endDate && endDate < value.startDate ? endDate : value.startDate;
    onChange({ mode: 'custom', startDate, endDate });
  };

  const dateClass = cn(controlClass, 'w-full min-w-0 px-2 tabular-nums sm:w-[9.5rem]');

  return (
    <div className={cn('flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center', className)}>
      {!hideMonthSwitcher && (
        <div className="inline-flex items-center gap-1 self-start rounded-full border border-line bg-surface-2 p-[3px] shadow-well">
          <button type="button" onClick={() => goMonth(shiftYm(shownYm, -1))} aria-label={t('periods.prev_month')} title={t('periods.prev_month')} className={stepClass}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => goMonth(shownYm)}
            className={cn(
              'flex min-w-[8.5rem] items-center justify-center gap-2 rounded-full px-3 py-1.5 text-sm transition-colors',
              wholeMonth || value.mode === 'month' ? 'bg-surface font-semibold text-fg shadow-raised' : 'font-medium text-fg-secondary hover:text-fg'
            )}
          >
            {monthLabel(shownYm, language)}
            {shownStatus && shownStatus !== 'OPEN' && (
              <Badge tone={shownStatus === 'REVIEW' ? 'warning' : 'neutral'}>{t(`periods.status.${shownStatus}`)}</Badge>
            )}
          </button>
          <button
            type="button"
            onClick={() => goMonth(shiftYm(shownYm, 1))}
            disabled={shownYm >= currentYm}
            aria-label={t('periods.next_month')}
            title={t('periods.next_month')}
            className={stepClass}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
      <SegmentedControl
        ariaLabel={t('period.label')}
        items={items}
        value={value.mode}
        onChange={(mode) => onChange(periodRange(mode))}
        fullWidth
        className="sm:inline-flex sm:w-auto"
      />
      {!hideCustomRange && (
        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label={t('period.from')}
            title={t('period.from')}
            value={value.startDate}
            max={value.endDate || todayYmd()}
            onChange={(e) => setStart(e.target.value)}
            className={dateClass}
          />
          <span className="shrink-0 text-fg-muted" aria-hidden="true">
            —
          </span>
          <input
            type="date"
            aria-label={t('period.to')}
            title={t('period.to')}
            value={value.endDate}
            min={value.startDate || undefined}
            onChange={(e) => setEnd(e.target.value)}
            className={dateClass}
          />
        </div>
      )}
    </div>
  );
};
