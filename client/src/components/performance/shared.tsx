import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartColors } from '../dashboard/ChartTooltip';
import { formatDate, formatMoney, formatNumber, todayYmd } from '../../utils/format';
import { monthLabel, shiftYm } from '../../services/periods';
import type { Tone } from '../ui';

// Samaradorlik dashbordlari (server: /api/performance/*) — umumiy turlar va kichik komponentlar

export type T = (key: string, vars?: Record<string, string | number>) => string;

export interface MetaStats {
  spendUzs: number;
  conversations: number;
  costPerConversation: number | null;
  conv: number | null;
  costPerSuccess: number | null;
}

export interface Brief {
  userId: string;
  fullName: string;
  team: string | null;
  deals: number;
  rejected: number;
  success: number;
  successSum: number;
  withdrawn: number;
  profit: number | null;
  successRate: number | null;
  approvalRate: number | null;
  stale: number;
  fixedByAdmin: number;
  penalty: number;
  meta: MetaStats | null;
  salary: { fixPayable: number; shareTotal: number; total: number } | null;
  /** Registrator KPI (TZ 21.12.2026) */
  kpi?: { bonusCapped: number; bonusCap: number; penalties: number; errors: number; total: number } | null;
}

export interface DailyRow {
  ymd: string;
  deals: number;
  success: number;
  withdrawn: number;
}

export interface StaleRow {
  dealNumber: number;
  ymd: string;
  status: string;
}

export interface FixSummary {
  monthlyFix: number;
  accrued: number;
  earnedDays: number;
  workingDays: number;
  penalty: number;
  payable: number;
  absentDays: number;
  lateDays: number;
  earlyDays: number;
  excusedDays: number;
  okDays: number;
  noCheckoutDays: number;
}

export interface FixDay {
  ymd: string;
  kind: string;
  penalty: number;
  lateMinutes: number;
  missingMinutes: number;
  note: string | null;
  checkIn: string | null;
  checkOut: string | null;
}

/** Fiksa kunining turi → Badge rangi */
export const FIX_KIND_TONE: Record<string, Tone> = {
  OK: 'success',
  EXCUSED: 'info',
  LATE: 'warning',
  EARLY: 'warning',
  NO_CHECKOUT: 'warning',
  LATE_EARLY: 'danger',
  ABSENT: 'danger',
  OFF: 'neutral',
  PENDING: 'neutral',
  BEFORE: 'neutral',
  FUTURE: 'neutral',
};

export const money = (v: number | null | undefined) => formatMoney(v ?? 0);
export const num = (v: number | null | undefined) => formatNumber(v ?? 0);
/** Server foizni tayyor beradi (60.5) */
export const pct = (v: number | null | undefined) => (v === null || v === undefined || isNaN(Number(v)) ? '—' : `${Number(v).toFixed(1)}%`);
export const hours = (v: number | null | undefined, t: T) => (v === null || v === undefined ? '—' : t('perf.hours', { n: Number(v).toFixed(1) }));
export const dayLabel = (ymd: string) => formatDate(`${ymd}T12:00:00+05:00`);

export const currentYm = () => todayYmd().slice(0, 7);

/** Oy almashtirgich (Davomat sahifasidagi bilan bir xil ko'rinish) */
export const MonthSwitcher: React.FC<{ ym: string; onChange: (ym: string) => void; t: T; language: string }> = ({ ym, onChange, t, language }) => (
  <div className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 p-[3px] shadow-well">
    <button
      type="button"
      onClick={() => onChange(shiftYm(ym, -1))}
      aria-label={t('periods.prev_month')}
      className="flex h-8 w-8 items-center justify-center rounded-full text-fg-secondary hover:bg-surface hover:text-fg"
    >
      <ChevronLeft className="h-4 w-4" />
    </button>
    <span className="min-w-[8.5rem] px-2 text-center text-sm font-semibold text-fg">{monthLabel(ym, language)}</span>
    <button
      type="button"
      onClick={() => onChange(shiftYm(ym, 1))}
      disabled={ym >= currentYm()}
      aria-label={t('periods.next_month')}
      className="flex h-8 w-8 items-center justify-center rounded-full text-fg-secondary hover:bg-surface hover:text-fg disabled:opacity-40"
    >
      <ChevronRight className="h-4 w-4" />
    </button>
  </div>
);

const axisTick = { fontSize: 11, fill: chartColors.tick };

/** Kunlik grafik: cheklar va muvaffaqiyatli cheklar (ustunlar) */
export const DailyBars: React.FC<{ data: DailyRow[]; t: T; height?: number }> = ({ data, t, height = 200 }) => {
  if (!data.length || data.every((d) => !d.deals && !d.success)) return <p className="py-8 text-center text-sm text-fg-muted">{t('perf.no_data')}</p>;
  const names: Record<string, string> = { deals: t('perf.deals'), success: t('perf.success') };
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
          <XAxis dataKey="ymd" tick={axisTick} tickFormatter={(d) => String(d).slice(8)} stroke={chartColors.grid} />
          <YAxis tick={axisTick} allowDecimals={false} stroke={chartColors.grid} width={32} />
          <Tooltip
            labelFormatter={(l) => dayLabel(String(l))}
            formatter={(v: any, n: any) => [formatNumber(Number(v)), names[String(n)] || n]}
            contentStyle={{ background: 'rgb(var(--bg-elevated, 255 255 255))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 }}
          />
          <Legend formatter={(v) => names[String(v)] || v} wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="deals" fill={chartColors.primary} fillOpacity={0.4} radius={[3, 3, 0, 0]} maxBarSize={18} />
          <Bar dataKey="success" fill={chartColors.success} radius={[3, 3, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

/** Jarima qoidalari — qisqa izoh (fiksa jadvali va shaxsiy dashbordda) */
export const FixRulesHelp: React.FC<{ t: T }> = ({ t }) => (
  <div className="rounded-control bg-surface-2 px-4 py-3 text-[13px] leading-relaxed text-fg-secondary">
    <p className="mb-1 font-semibold text-fg">{t('perf.rules_title')}</p>
    <ul className="list-disc space-y-0.5 pl-5">
      <li>{t('perf.rule_fix')}</li>
      <li>{t('perf.rule_daily')}</li>
      <li>{t('perf.rule_absent')}</li>
      <li>{t('perf.rule_late')}</li>
      <li>{t('perf.rule_early')}</li>
      <li>{t('perf.rule_excused')}</li>
    </ul>
  </div>
);
