import React, { useMemo, useState } from 'react';
import { Badge, Card, CardHeader, Input, SegmentedControl, StatCard, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr } from '../ui';
import { money, num, type T } from '../performance/shared';

// Hamma xodimlar ish haqi (egasi, 21.12.2026). Kim nimani ko'rishini server belgilaydi (/api/payroll/staff).
export interface StaffPayRow {
  userId: string | null;
  employeeId: string | null;
  fullName: string;
  kind: 'OPERATOR' | 'REGISTRATOR' | 'STAFF';
  team: string | null;
  position: string | null;
  deals: number;
  withdrawn: number;
  fixMonthly: number;
  fixPayable: number;
  variable: number;
  variablePending: number;
  total: number;
  fixNote: string | null;
}
export interface StaffPayData {
  ym: string;
  scope: 'ALL' | 'REGISTRATORS' | 'AGENCY' | 'TREE';
  rows: StaffPayRow[];
  totals: { people: number; fixPayable: number; variable: number; variablePending: number; total: number };
}

const KIND_TONE = { REGISTRATOR: 'violet', OPERATOR: 'info', STAFF: 'neutral' } as const;

export const StaffPayroll: React.FC<{ data: StaffPayData; t: T; myUserId?: string }> = ({ data, t, myUserId }) => {
  const [kind, setKind] = useState<'ALL' | StaffPayRow['kind']>('ALL');
  const [q, setQ] = useState('');
  const kinds = useMemo(() => (['REGISTRATOR', 'OPERATOR', 'STAFF'] as const).filter((k) => data.rows.some((r) => r.kind === k)), [data.rows]);
  const rows = data.rows.filter(
    (r) => (kind === 'ALL' || r.kind === kind) && (!q.trim() || `${r.fullName} ${r.team || ''}`.toLowerCase().includes(q.trim().toLowerCase()))
  );
  const sum = (f: (r: StaffPayRow) => number) => rows.reduce((s, r) => s + f(r), 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard variant="hero" title={t('pay.staff_total')} value={money(sum((r) => r.total))} hint={t('pay.staff_people', { n: rows.length })} />
        <StatCard title={t('pay.staff_fix')} value={money(sum((r) => r.fixPayable))} />
        <StatCard title={t('pay.staff_variable')} value={money(sum((r) => r.variable))} hint={t('pay.staff_variable_hint')} />
        <StatCard title={t('pay.staff_pending')} value={money(sum((r) => r.variablePending))} hint={t('pay.staff_pending_hint')} />
      </div>
      <Card padding="none">
        <CardHeader bordered title={t(`pay.staff_title_${data.scope}`)} description={t('pay.staff_desc')} />
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          {kinds.length > 1 && (
            <SegmentedControl
              items={[{ value: 'ALL' as const, label: t('pay.staff_kind_ALL') }, ...kinds.map((k) => ({ value: k, label: t(`pay.staff_kind_${k}`) }))]}
              value={kind}
              onChange={setKind}
            />
          )}
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('pay.staff_search')} className="max-w-xs" />
        </div>
        <TableContainer bare>
          <Table>
            <Thead>
              <Tr>
                <Th>{t('pay.staff_col_name')}</Th>
                <Th>{t('pay.staff_col_team')}</Th>
                <Th align="right">{t('pay.staff_col_deals')}</Th>
                <Th align="right">{t('pay.staff_col_fix')}</Th>
                <Th align="right">{t('pay.staff_col_variable')}</Th>
                <Th align="right">{t('pay.staff_col_total')}</Th>
              </Tr>
            </Thead>
            <Tbody>
              {rows.length === 0 && <TableEmpty colSpan={6} title={t('pay.staff_empty')} />}
              {rows.map((r) => (
                <Tr key={(r.userId || '') + (r.employeeId || '')} className={r.userId && r.userId === myUserId ? 'bg-brand-soft/40' : undefined}>
                  <Td>
                    <p className="font-semibold text-fg">{r.fullName}</p>
                    <Badge size="sm" tone={KIND_TONE[r.kind]}>{t(`pay.staff_kind_${r.kind}`)}</Badge>
                  </Td>
                  <Td className="text-fg-secondary">{r.team || r.position || '—'}</Td>
                  <Td align="right" numeric>
                    {r.kind === 'STAFF' ? '—' : num(r.deals)}
                    {r.withdrawn > 0 && <p className="text-xs text-fg-muted">{money(r.withdrawn)}</p>}
                  </Td>
                  <Td align="right" numeric>
                    {money(r.fixPayable)}
                    {r.kind === 'REGISTRATOR' && r.fixNote && <p className="text-xs text-fg-muted">{t('pay.staff_fix_days', { d: r.fixNote })}</p>}
                    {r.kind !== 'REGISTRATOR' && r.fixMonthly > 0 && <p className="text-xs text-fg-muted">{t('pay.staff_of_month', { v: money(r.fixMonthly) })}</p>}
                  </Td>
                  <Td align="right" numeric>
                    {r.variable ? money(r.variable) : '—'}
                    {r.variablePending > 0 && <p className="text-xs text-fg-muted">+{money(r.variablePending)} {t('pay.staff_pending_short')}</p>}
                  </Td>
                  <Td align="right" numeric className="font-semibold text-success">{money(r.total)}</Td>
                </Tr>
              ))}
              {rows.length > 0 && (
                <Tr className="bg-surface-2 font-semibold">
                  <Td>{t('pay.staff_sum')}</Td>
                  <Td />
                  <Td align="right" numeric>{num(sum((r) => r.deals))}</Td>
                  <Td align="right" numeric>{money(sum((r) => r.fixPayable))}</Td>
                  <Td align="right" numeric>{money(sum((r) => r.variable))}</Td>
                  <Td align="right" numeric className="text-success">{money(sum((r) => r.total))}</Td>
                </Tr>
              )}
            </Tbody>
          </Table>
        </TableContainer>
      </Card>
    </div>
  );
};
