import React from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartColors } from '../dashboard/ChartTooltip';
import { formatDate, formatNumber } from '../../utils/format';
import type { DailyPoint, T } from './shared';

const axisTick = { fontSize: 11, fill: chartColors.tick };
const axisMoney = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : formatNumber(v));

/** Kunlik grafik: xarajat (ustun, chap o'q) + lidlar va muvaffaqiyatli mijozlar (chiziq, o'ng o'q) */
export const DailyChart: React.FC<{ data: DailyPoint[]; t: T; height?: number }> = ({ data, t, height = 220 }) => {
  if (!data.length) return <p className="py-8 text-center text-sm text-fg-muted">{t('target.empty')}</p>;
  const names: Record<string, string> = { spend: t('target.chart_spend'), leads: t('target.chart_leads'), success: t('target.chart_success') };
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} vertical={false} />
          <XAxis dataKey="ymd" tick={axisTick} tickFormatter={(d) => formatDate(d).slice(0, 5)} stroke={chartColors.grid} />
          <YAxis yAxisId="m" tick={axisTick} tickFormatter={axisMoney} stroke={chartColors.grid} width={48} />
          <YAxis yAxisId="c" orientation="right" tick={axisTick} allowDecimals={false} stroke={chartColors.grid} width={32} />
          <Tooltip
            labelFormatter={(l) => formatDate(String(l))}
            formatter={(v: any, n: any) => [n === 'spend' ? `${formatNumber(Number(v))} so'm` : formatNumber(Number(v)), names[String(n)] || n]}
            contentStyle={{ background: 'rgb(var(--bg-elevated, 255 255 255))', border: '1px solid rgb(var(--line))', borderRadius: 8, fontSize: 12 }}
          />
          <Legend formatter={(v) => names[String(v)] || v} wrapperStyle={{ fontSize: 12 }} />
          <Bar yAxisId="m" dataKey="spend" fill={chartColors.primary} fillOpacity={0.35} radius={[3, 3, 0, 0]} maxBarSize={28} />
          <Line yAxisId="c" type="monotone" dataKey="leads" stroke={chartColors.info} strokeWidth={2} dot={false} />
          <Line yAxisId="c" type="monotone" dataKey="success" stroke={chartColors.success} strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
};
