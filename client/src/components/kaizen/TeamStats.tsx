import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Badge, Input, LoadingBlock, Select, StatCard, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, cn } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatDateTime, todayYmd } from '../../utils/format';
import { PRIORITIES, PRIORITY_TONE, type Person, STATUS_TONE } from './TaskModals';

// Xodimlar bo'yicha natija (TZ 3.7): ochiq vazifalar, muddati o'tgan, davrda o'z vaqtida bajarilganlar ulushi.
// Admin va operatsion menejer — hamma; rahbar — o'zi va bo'ysunuvchilari (server hal qiladi).
interface StatsData {
  totals: { tasks: { total: number; open: number; done: number; overdue: number; review: number; onTimePct: number }; ideas: { submitted: number; accepted: number; implemented: number } } | null;
  people: {
    userId: string;
    fullName: string;
    position: string | null;
    department: string | null;
    tasks: { open: number; done: number; review: number; overdue: number; onTimePct: number; lateHours: number };
    ideas: { submitted: number; implemented: number };
  }[];
  late: { id: string; title: string; assigneeName: string; priority: string; dueDate: string | null; status: string; lateHours: number | null }[];
  departments: string[];
}

export const TeamStats: React.FC<{ people: Person[] }> = ({ people }) => {
  const { t } = useTranslation();
  const today = todayYmd();
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [assigneeId, setAssigneeId] = useState('');
  const [priority, setPriority] = useState('');
  const [department, setDepartment] = useState('');
  const [data, setData] = useState<StatsData | null>(null);
  useEffect(() => {
    let alive = true;
    setData(null);
    axios
      .get('/api/kaizen/stats', { params: { from, to, assigneeId: assigneeId || undefined, priority: priority || undefined, department: department || undefined } })
      .then((r) => alive && setData(r.data))
      .catch(() => alive && setData({ totals: null, people: [], late: [], departments: [] }));
    return () => {
      alive = false;
    };
  }, [from, to, assigneeId, priority, department]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-fg-secondary">{t('kaizen.st_period')}</span>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        <span className="text-fg-muted">—</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        <Select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className="w-48">
          <option value="">{t('kaizen.flt_person')}</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
        </Select>
        {!!data?.departments.length && (
          <Select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-44">
            <option value="">{t('kaizen.flt_department')}</option>
            {data.departments.map((d) => <option key={d} value={d}>{d}</option>)}
          </Select>
        )}
        <Select value={priority} onChange={(e) => setPriority(e.target.value)} className="w-40">
          <option value="">{t('kaizen.flt_priority')}</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{t(`kaizen.prio_${p}`)}</option>)}
        </Select>
      </div>
      {!data ? (
        <LoadingBlock />
      ) : (
        <>
          {data.totals && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard title={t('kaizen.st_open')} value={data.totals.tasks.open} hint={`${t('kaizen.st_review')}: ${data.totals.tasks.review}`} />
              <StatCard title={t('kaizen.st_overdue')} value={data.totals.tasks.overdue} tone={data.totals.tasks.overdue ? 'danger' : 'neutral'} />
              <StatCard title={t('kaizen.st_ontime')} value={data.totals.tasks.done ? `${data.totals.tasks.onTimePct}%` : '—'} hint={`${t('kaizen.st_done')}: ${data.totals.tasks.done}`} tone="success" />
              <StatCard title={t('kaizen.st_ideas')} value={data.totals.ideas.submitted} hint={`${t('kaizen.st_implemented')}: ${data.totals.ideas.implemented}`} />
            </div>
          )}
          <TableContainer>
            <Table>
              <Thead>
                <Tr>
                  <Th>{t('kaizen.st_person')}</Th>
                  <Th align="right">{t('kaizen.st_open')}</Th>
                  <Th align="right">{t('kaizen.st_overdue')}</Th>
                  <Th align="right">{t('kaizen.st_review')}</Th>
                  <Th align="right">{t('kaizen.st_done')}</Th>
                  <Th align="right">{t('kaizen.st_ontime')}</Th>
                  <Th align="right">{t('kaizen.st_late_hours')}</Th>
                  <Th align="right">{t('kaizen.st_ideas')}</Th>
                  <Th align="right">{t('kaizen.st_implemented')}</Th>
                </Tr>
              </Thead>
              <Tbody>
                {data.people.length === 0 && <TableEmpty colSpan={9} title={t('kaizen.st_empty')} />}
                {data.people.map((p) => (
                  <Tr key={p.userId}>
                    <Td>
                      <span className="font-medium text-fg">{p.fullName}</span>
                      {(p.position || p.department) && <span className="block text-xs text-fg-muted">{[p.position, p.department].filter(Boolean).join(' · ')}</span>}
                    </Td>
                    <Td align="right" numeric>{p.tasks.open}</Td>
                    <Td align="right" numeric className={cn(p.tasks.overdue > 0 && 'font-semibold text-danger')}>{p.tasks.overdue}</Td>
                    <Td align="right" numeric>{p.tasks.review}</Td>
                    <Td align="right" numeric>{p.tasks.done}</Td>
                    <Td align="right" numeric>{p.tasks.done ? `${p.tasks.onTimePct}%` : '—'}</Td>
                    <Td align="right" numeric className={cn(p.tasks.lateHours > 0 && 'text-danger')}>{p.tasks.lateHours || '—'}</Td>
                    <Td align="right" numeric>{p.ideas.submitted}</Td>
                    <Td align="right" numeric>{p.ideas.implemented}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </TableContainer>
          {data.late.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-fg">{t('kaizen.late_log')}</h3>
              <TableContainer>
                <Table>
                  <Thead>
                    <Tr>
                      <Th>{t('kaizen.st_person')}</Th>
                      <Th>{t('kaizen.f_title')}</Th>
                      <Th>{t('kaizen.f_priority')}</Th>
                      <Th>{t('kaizen.f_due')}</Th>
                      <Th>{t('kaizen.status')}</Th>
                      <Th align="right">{t('kaizen.st_late_hours')}</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {data.late.map((x) => (
                      <Tr key={x.id}>
                        <Td>{x.assigneeName}</Td>
                        <Td>{x.title}</Td>
                        <Td><Badge size="sm" tone={PRIORITY_TONE[x.priority] || 'neutral'}>{t(`kaizen.prio_${x.priority}`)}</Badge></Td>
                        <Td numeric>{x.dueDate ? formatDateTime(x.dueDate) : '—'}</Td>
                        <Td><Badge size="sm" tone={STATUS_TONE[x.status] || 'neutral'}>{t(`kaizen.status_${x.status}`)}</Badge></Td>
                        <Td align="right" numeric className="text-danger">{x.lateHours ?? '—'}</Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </TableContainer>
            </section>
          )}
        </>
      )}
    </div>
  );
};
