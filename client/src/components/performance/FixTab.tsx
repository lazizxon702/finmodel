import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Badge, Card, CardHeader, LoadingBlock, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, cn } from '../ui';
import { FIX_KIND_TONE, FixRulesHelp, dayLabel, money, num, type FixDay, type FixSummary, type T } from './shared';

interface FixRow {
  employeeId: string;
  userId: string | null;
  fullName: string;
  position: string;
  department: string;
  monthlyFix: number;
  workingDays: number;
  dailyFix: number;
  workStart: string | null;
  workEnd: string | null;
  weeklyDayOff: number | null;
  days: FixDay[];
  summary: FixSummary;
  /** Registrator: KPI ish haqi (oy bo'yicha, "Ish haqi" sahifasi bilan bir xil) */
  kpi?: { fix: number; bonusCapped: number; bonusCap: number; penalties: number; adjustments: number; total: number; status: string } | null;
}
interface FixData {
  ym: string;
  rows: FixRow[];
  kpiTotal?: number;
  total: { monthlyFix: number; accrued: number; penalty: number; payable: number };
}

/** Fiksa kunlari ro'yxati: sana, holat, kelish/ketish, jarima, izoh. Oldingi/kelajak kunlar ko'rsatilmaydi. */
export const FixDaysTable: React.FC<{ days: FixDay[]; t: T; bare?: boolean }> = ({ days, t, bare }) => {
  const list = days.filter((d) => d.kind !== 'BEFORE' && d.kind !== 'FUTURE');
  return (
    <TableContainer bare={bare}>
      <Table>
        <Thead>
          <Tr>
            <Th>{t('perf.day')}</Th>
            <Th>{t('perf.state')}</Th>
            <Th align="center">{t('perf.check_in')}</Th>
            <Th align="center">{t('perf.check_out')}</Th>
            <Th align="right">{t('perf.penalty')}</Th>
            <Th>{t('perf.note')}</Th>
          </Tr>
        </Thead>
        <Tbody>
          {list.length === 0 && <TableEmpty colSpan={6} title={t('perf.no_data')} />}
          {list.map((d) => (
            <Tr key={d.ymd}>
              <Td numeric>{dayLabel(d.ymd)}</Td>
              <Td>
                <Badge size="sm" tone={FIX_KIND_TONE[d.kind] || 'neutral'}>
                  {t(`perf.kind.${d.kind}`)}
                </Badge>
                {d.lateMinutes > 0 && <span className="ml-1.5 text-xs text-fg-muted">{t('perf.late_min', { n: d.lateMinutes })}</span>}
                {d.missingMinutes > 0 && <span className="ml-1.5 text-xs text-fg-muted">{t('perf.missing_min', { n: d.missingMinutes })}</span>}
              </Td>
              <Td align="center" numeric>
                {d.checkIn || '—'}
              </Td>
              <Td align="center" numeric>
                {d.checkOut || '—'}
              </Td>
              <Td align="right" numeric className={cn(d.penalty > 0 && 'font-semibold text-danger')}>
                {d.penalty > 0 ? money(d.penalty) : '—'}
              </Td>
              <Td className="text-[13px] text-fg-secondary">{d.note || ''}</Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </TableContainer>
  );
};

/** "Fiksa va jarimalar" yorlig'i (ADMIN, COO, CFO) */
export const FixTab: React.FC<{ ym: string; from?: string; to?: string; t: T }> = ({ ym, from, to, t }) => {
  const [data, setData] = useState<FixData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    axios
      .get('/api/performance/fix', { params: { ym, from, to } })
      .then((res) => alive && setData(res.data))
      .catch((e) => alive && (setData(null), setError(e?.response?.data?.error || t('perf.load_error'))))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [ym, from, to, t]);

  if (loading) return <LoadingBlock />;
  if (error) return <p className="rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">{error}</p>;
  const rows = data?.rows || [];

  return (
    <div className="space-y-4">
      <FixRulesHelp t={t} />
      <Card padding="none">
        <CardHeader bordered title={t('perf.fix_title')} description={t('perf.fix_desc')} />
        <TableContainer bare>
          <Table>
            <Thead>
              <Tr>
                <Th className="w-8" />
                <Th>{t('perf.employee')}</Th>
                <Th align="center">{t('perf.work_time')}</Th>
                <Th align="right">{t('perf.fix')}</Th>
                <Th align="right">{t('perf.daily_fix')}</Th>
                <Th align="right">{t('perf.accrued')}</Th>
                <Th align="center">{t('perf.absent_days')}</Th>
                <Th align="center">{t('perf.late_days')}</Th>
                <Th align="center">{t('perf.early_days')}</Th>
                <Th align="right">{t('perf.penalty')}</Th>
                <Th align="right">{t('perf.payable')}</Th>
                <Th align="right">{t('perf.kpi_bonus')}</Th>
                <Th align="right">{t('perf.kpi_salary')}</Th>
              </Tr>
            </Thead>
            <Tbody>
              {rows.length === 0 && <TableEmpty colSpan={13} title={t('perf.fix_empty')} />}
              {rows.map((r) => {
                const isOpen = open === r.employeeId;
                return (
                  <React.Fragment key={r.employeeId}>
                    <Tr clickable onClick={() => setOpen(isOpen ? null : r.employeeId)}>
                      <Td className="text-fg-muted">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</Td>
                      <Td>
                        <p className="font-semibold text-fg">{r.fullName}</p>
                        <p className="text-xs text-fg-muted">{[r.position, r.department].filter(Boolean).join(' · ')}</p>
                      </Td>
                      <Td align="center" numeric>
                        {r.workStart && r.workEnd ? `${r.workStart}–${r.workEnd}` : '—'}
                      </Td>
                      <Td align="right" numeric>
                        {money(r.monthlyFix)}
                      </Td>
                      <Td align="right" numeric>
                        {money(r.dailyFix)}
                        <p className="text-xs text-fg-muted">{t('perf.working_days', { n: r.workingDays })}</p>
                      </Td>
                      <Td align="right" numeric>
                        {money(r.summary.accrued)}
                        <p className="text-xs text-fg-muted">{t('perf.earned_days', { d: r.summary.earnedDays, w: r.summary.workingDays })}</p>
                      </Td>
                      <Td align="center" numeric className={cn(r.summary.absentDays > 0 && 'font-semibold text-danger')}>
                        {num(r.summary.absentDays)}
                      </Td>
                      <Td align="center" numeric className={cn(r.summary.lateDays > 0 && 'font-semibold text-warning')}>
                        {num(r.summary.lateDays)}
                      </Td>
                      <Td align="center" numeric className={cn(r.summary.earlyDays > 0 && 'font-semibold text-warning')}>
                        {num(r.summary.earlyDays)}
                      </Td>
                      <Td align="right" numeric className={cn(r.summary.penalty > 0 && 'font-semibold text-danger')}>
                        {money(r.summary.penalty)}
                      </Td>
                      <Td align="right" numeric className="font-semibold">
                        {money(r.summary.payable)}
                      </Td>
                      <Td align="right" numeric>
                        {r.kpi ? money(r.kpi.bonusCapped) : '—'}
                        {r.kpi && <p className="text-xs text-fg-muted">{t('perf.kpi_cap', { cap: money(r.kpi.bonusCap) })}</p>}
                        {!!r.kpi?.penalties && <p className="text-xs text-danger">−{money(r.kpi.penalties)}</p>}
                      </Td>
                      <Td align="right" numeric className="font-semibold text-success">
                        {r.kpi ? money(r.kpi.total) : '—'}
                        {r.kpi && <p className="text-xs font-normal text-fg-muted">{t('perf.kpi_salary_hint', { fix: money(r.kpi.fix) })}</p>}
                      </Td>
                    </Tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={13} className="border-b border-line bg-surface-2/60 p-3">
                          <FixDaysTable days={r.days} t={t} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {rows.length > 0 && data && (
                <Tr className="bg-surface-2 font-semibold">
                  <Td />
                  <Td>{t('perf.total')}</Td>
                  <Td />
                  <Td align="right" numeric>
                    {money(data.total.monthlyFix)}
                  </Td>
                  <Td />
                  <Td align="right" numeric>
                    {money(data.total.accrued)}
                  </Td>
                  <Td align="center" numeric>
                    {num(rows.reduce((s, r) => s + r.summary.absentDays, 0))}
                  </Td>
                  <Td align="center" numeric>
                    {num(rows.reduce((s, r) => s + r.summary.lateDays, 0))}
                  </Td>
                  <Td align="center" numeric>
                    {num(rows.reduce((s, r) => s + r.summary.earlyDays, 0))}
                  </Td>
                  <Td align="right" numeric className="text-danger">
                    {money(data.total.penalty)}
                  </Td>
                  <Td align="right" numeric>
                    {money(data.total.payable)}
                  </Td>
                  <Td align="right" numeric>
                    {money(rows.reduce((s, r) => s + (r.kpi?.bonusCapped || 0), 0))}
                  </Td>
                  <Td align="right" numeric className="text-success">
                    {money(data.kpiTotal || 0)}
                  </Td>
                </Tr>
              )}
            </Tbody>
          </Table>
        </TableContainer>
      </Card>
    </div>
  );
};
