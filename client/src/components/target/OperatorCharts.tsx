import React, { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartColors } from '../dashboard/ChartTooltip';
import { formatNumber } from '../../utils/format';
import type { AgentRow, T } from './shared';

/** Konversiya grafigiga kiradigan eng kam yozishma soni (kam yozishmada foiz tasodifiy — masalan 10 yozishma, 31 chek) */
const MIN_CONV_BASE = 30;

const axisTick = { fontSize: 11, fill: chartColors.tick };
const dec = (v: number) => v.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
const short = (v: number) => (Math.abs(v) >= 1e9 ? `${dec(v / 1e9)} mlrd` : Math.abs(v) >= 1e6 ? `${dec(v / 1e6)} mln` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)} ming` : formatNumber(v));

type Point = { name: string; value: number };

/** Bitta ko'rsatkich — bitta rang, gorizontal ustunlar, kattadan kichikka (yoki aksincha) */
const RankedBars: React.FC<{
  title: string;
  hint?: string;
  data: Point[];
  fmt: (v: number) => string;
  /** Ustun yonidagi qisqa yozuv (to'liq qiymat — sichqoncha bilan) */
  label?: (v: number) => string;
  color: string;
  empty: string;
}> = ({ title, hint, data, fmt, label, color, empty }) => (
  <div className="rounded-xl border border-line bg-surface p-3">
    <div className="mb-1 text-sm font-semibold text-fg">{title}</div>
    {hint && <div className="mb-2 text-[11px] text-fg-muted">{hint}</div>}
    {data.length === 0 ? (
      <p className="py-8 text-center text-sm text-fg-muted">{empty}</p>
    ) : (
      <div style={{ height: Math.max(120, data.length * 30 + 24) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 64, left: 4, bottom: 0 }} barCategoryGap={6}>
            <CartesianGrid stroke={chartColors.grid} horizontal={false} />
            <XAxis type="number" tick={axisTick} tickFormatter={(v) => short(Number(v))} stroke={chartColors.grid} />
            <YAxis type="category" dataKey="name" tick={{ ...axisTick, fill: chartColors.tick }} width={84} stroke={chartColors.grid} interval={0} />
            <Tooltip
              cursor={{ fill: chartColors.grid, fillOpacity: 0.35 }}
              formatter={(v: any) => [fmt(Number(v)), title]}
              contentStyle={{ background: 'rgb(var(--bg-elevated, 255 255 255))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 }}
            />
            <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false}>
              <LabelList
                dataKey="value"
                // o'z <text> — recharts qisqa ustunda yozuvni ikki qatorga bo'lib yubormasin
                content={(p: any) => (
                  <text x={Number(p.x) + Number(p.width) + 6} y={Number(p.y) + Number(p.height) / 2} dominantBaseline="central" fontSize={11} fill={chartColors.tick}>
                    {(label || fmt)(Number(p.value))}
                  </text>
                )}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    )}
  </div>
);

/** Operatorlar infografikasi: faqat reklamasi bor (xarajati > 0) operatorlar */
export const OperatorCharts: React.FC<{ rows: AgentRow[]; t: T }> = ({ rows, t }) => {
  const ad = useMemo(() => rows.filter((r) => r.agentId && r.counts.spend > 0), [rows]);
  const pick = (get: (r: AgentRow) => number | null | undefined, asc = false, filter?: (r: AgentRow) => boolean): Point[] =>
    ad
      .filter((r) => (filter ? filter(r) : true))
      .map((r) => ({ name: r.agentName, value: get(r) }))
      .filter((p): p is Point => p.value != null && Number.isFinite(p.value))
      .sort((a, b) => (asc ? a.value - b.value : b.value - a.value));

  // Nisbat grafiklari: yozishmasi kam operatorda cheklar reklamadan emas — foiz/narx chalg'itadi
  const enough = (r: AgentRow) => (r.counts.metaLeads || 0) >= MIN_CONV_BASE;
  const som = (v: number) => `${formatNumber(Math.round(v))} so'm`;
  const pct = (v: number) => `${v.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
  const empty = t('target.empty');

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <RankedBars
        title={t('target.ch_conv')}
        hint={t('target.ch_conv_hint', { count: MIN_CONV_BASE })}
        data={pick((r) => r.metrics.opConv, false, enough)}
        fmt={pct}
        color={chartColors.primary}
        empty={empty}
      />
      <RankedBars
        title={t('target.ch_cost_order')}
        hint={`${t('target.ch_cheaper_better')}. ${t('target.ch_conv_hint', { count: MIN_CONV_BASE })}`}
        data={pick((r) => r.metrics.costPerOpOrder, true, enough)}
        fmt={som} label={short}
        color={chartColors.primary}
        empty={empty}
      />
      <RankedBars title={t('target.ch_success_sum')} data={pick((r) => r.counts.opSuccessSum || null)} fmt={som} label={short} color={chartColors.primary} empty={empty} />
      <RankedBars
        title={t('target.ch_cost_success')}
        hint={`${t('target.ch_cheaper_better')}. ${t('target.ch_conv_hint', { count: MIN_CONV_BASE })}`}
        data={pick((r) => r.metrics.costPerOpSuccess, true, enough)}
        fmt={som} label={short}
        color={chartColors.primary}
        empty={empty}
      />
      <RankedBars title={t('target.ch_meta_leads')} data={pick((r) => r.counts.metaLeads || null)} fmt={(v) => formatNumber(v)} color={chartColors.primary} empty={empty} />
      <RankedBars title={t('target.ch_orders')} data={pick((r) => r.counts.opOrders || null)} fmt={(v) => formatNumber(v)} color={chartColors.primary} empty={empty} />
    </div>
  );
};
