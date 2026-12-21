import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { CalendarCheck2, ChevronLeft, ChevronRight, Download, Plus, Check, X } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  Tabs,
  Textarea,
  cn,
} from '../components/ui';
import { AttendanceCard, ATT_TONE, fmtHours } from '../components/attendance/AttendanceCard';
import { formatDate, todayYmd } from '../utils/format';
import { monthLabel, shiftYm } from '../services/periods';

interface Cell {
  ymd: string;
  id: string | null;
  status: string;
  share: number | null;
  checkIn?: string | null;
  checkOut?: string | null;
  /** Ishlagan daqiqa */
  minutes?: number;
  geo?: boolean;
  corrected?: boolean;
  correctReason?: string | null;
  selfies?: { id: string; kind: string }[];
}
interface Row {
  id: string;
  fullName: string;
  position: string;
  cells: Cell[];
  avgShare: number | null;
  absent: number;
  workedMinutes?: number;
  normMinutes?: number;
  balanceMinutes?: number;
  /** true — erkin ish vaqti (registrator, soat bilan); false — eski qoida (holat va ulush) */
  flex?: boolean;
}
interface Grid {
  ym: string;
  days: string[];
  canManage: boolean;
  dailyHours?: number;
  employees: Row[];
}
interface Leave {
  id: string;
  ymd: string;
  kind: string;
  reason: string;
  status: string;
  decideNote: string | null;
  fullName: string;
  position: string;
}

// Katak rangi: holat bo'yicha (yumshoq fon + to'q matn)
const CELL: Record<string, string> = {
  PRESENT: 'bg-success-soft text-success',
  ON_TIME: 'bg-success-soft text-success',
  LATE_50: 'bg-warning-soft text-warning',
  LATE_0: 'bg-danger-soft text-danger',
  EARLY_LEAVE: 'bg-danger-soft text-danger',
  UNEXCUSED: 'bg-danger-solid text-white',
  ABSENT: 'border border-dashed border-danger text-danger',
  EXCUSED: 'bg-info-soft text-info',
  DAY_OFF: 'bg-surface-2 text-fg-muted',
  PENDING: 'text-fg-muted',
  NONE: 'text-fg-muted/40',
};
const CELL_MARK: Record<string, string> = {
  PRESENT: '✓', ON_TIME: '✓', LATE_50: '½', LATE_0: '0', EARLY_LEAVE: '↩', UNEXCUSED: '✕', ABSENT: '?', EXCUSED: 'R', DAY_OFF: '·', PENDING: '…', NONE: '',
};
const FIX_STATUSES_FLEX = ['PRESENT', 'EXCUSED', 'UNEXCUSED', 'DAY_OFF'];
const FIX_STATUSES_STRICT = ['ON_TIME', 'LATE_50', 'LATE_0', 'EARLY_LEAVE', 'EXCUSED', 'UNEXCUSED', 'DAY_OFF'];
const fixStatusesOf = (row: Row) => (row.flex === false ? FIX_STATUSES_STRICT : FIX_STATUSES_FLEX);
/** Katakdagi soat: 6.5 */
const cellHours = (m?: number) => (m && m > 0 ? String(Math.round((m / 60) * 10) / 10) : '');
/** Ariza sanasi: server 7 kungacha orqaga ruxsat beradi (kasal bo'lgan / kech kelgan kun keyin yoziladi) */
const leaveMinYmd = () => {
  const d = new Date(`${todayYmd()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
};
const LEAVE_TONE: Record<string, 'warning' | 'success' | 'danger'> = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger' };

/** Rasm token bilan yuklanadi (img src sarlavha yubora olmaydi) */
const Selfie: React.FC<{ id: string; label: string }> = ({ id, label }) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let objectUrl = '';
    axios
      .get(`/api/attendance/selfie/${id}`, { responseType: 'blob' })
      .then((res) => {
        objectUrl = URL.createObjectURL(res.data);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);
  return (
    <figure className="min-w-0 flex-1">
      <div className="aspect-[4/3] overflow-hidden rounded-control bg-surface-2">{url && <img src={url} alt={label} className="h-full w-full object-cover" />}</div>
      <figcaption className="mt-1 text-center text-xs text-fg-muted">{label}</figcaption>
    </figure>
  );
};

/** Davomat: bugungi belgi, oy jadvali (xodimlar × kunlar), arizalar. Xodim faqat o'zini ko'radi. */
export const AttendancePage: React.FC = () => {
  const { t, language } = useTranslation();
  const [tab, setTab] = useState<'month' | 'leaves'>('month');
  const [ym, setYm] = useState(() => todayYmd().slice(0, 7));
  const [grid, setGrid] = useState<Grid | null>(null);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<{ row: Row; cell: Cell } | null>(null);
  const [fixStatus, setFixStatus] = useState('');
  const [fixReason, setFixReason] = useState('');
  const [fixIn, setFixIn] = useState('');
  const [fixOut, setFixOut] = useState('');
  const [fixError, setFixError] = useState('');
  const [fixBusy, setFixBusy] = useState(false);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [canDecide, setCanDecide] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ kind: 'EARLY_LEAVE', ymd: todayYmd(), reason: '' });
  const [leaveError, setLeaveError] = useState('');
  const [leaveBusy, setLeaveBusy] = useState(false);

  const loadGrid = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axios.get('/api/attendance/month', { params: { ym } });
      setGrid(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || t('staff.error'));
    } finally {
      setLoading(false);
    }
  }, [ym, t]);
  const loadLeaves = useCallback(async () => {
    try {
      const res = await axios.get('/api/attendance/leave');
      setLeaves(res.data.items || []);
      setCanDecide(!!res.data.canDecide);
    } catch {
      /* ro'yxat bo'sh qoladi */
    }
  }, []);

  useEffect(() => {
    loadGrid();
  }, [loadGrid]);
  useEffect(() => {
    loadLeaves();
  }, [loadLeaves]);

  const rows = useMemo(() => (grid?.employees || []).filter((r) => !filter || r.id === filter), [grid, filter]);
  const pendingCount = leaves.filter((l) => l.status === 'PENDING').length;

  const openCell = (row: Row, cell: Cell) => {
    if (cell.status === 'NONE' || cell.status === 'PENDING') return;
    setPicked({ row, cell });
    const list = fixStatusesOf(row);
    setFixStatus(cell.status === 'ABSENT' ? 'EXCUSED' : list.includes(cell.status) ? cell.status : list[0]);
    setFixIn(cell.checkIn || '');
    setFixOut(cell.checkOut || '');
    setFixReason('');
    setFixError('');
  };

  const saveFix = async () => {
    if (!picked) return;
    setFixBusy(true);
    setFixError('');
    try {
      await axios.post('/api/attendance/day', {
        employeeId: picked.row.id, ymd: picked.cell.ymd, status: fixStatus, reason: fixReason,
        ...(fixStatus === 'PRESENT' && fixIn && fixIn !== picked.cell.checkIn ? { checkIn: fixIn } : {}),
        ...(fixStatus === 'PRESENT' && fixOut && fixOut !== picked.cell.checkOut ? { checkOut: fixOut } : {}),
      });
      setPicked(null);
      await loadGrid();
    } catch (e: any) {
      setFixError(e?.response?.data?.error || t('staff.error'));
    } finally {
      setFixBusy(false);
    }
  };

  const sendLeave = async () => {
    setLeaveBusy(true);
    setLeaveError('');
    try {
      await axios.post('/api/attendance/leave', leaveForm);
      setLeaveOpen(false);
      setLeaveForm({ kind: 'EARLY_LEAVE', ymd: todayYmd(), reason: '' });
      await loadLeaves();
      setTab('leaves');
    } catch (e: any) {
      setLeaveError(e?.response?.data?.error || t('staff.error'));
    } finally {
      setLeaveBusy(false);
    }
  };

  const decide = async (leave: Leave, approve: boolean) => {
    const note = approve ? '' : window.prompt(t('att.reject_reason'))?.trim();
    if (!approve && !note) return;
    try {
      await axios.post(`/api/attendance/leave/${leave.id}/decide`, { approve, note });
      await Promise.all([loadLeaves(), loadGrid()]);
    } catch (e: any) {
      setError(e?.response?.data?.error || t('staff.error'));
    }
  };

  const exportXlsx = async () => {
    try {
      const res = await axios.get('/api/attendance/export', { params: { ym }, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `davomat-${ym}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(t('staff.error'));
    }
  };

  const currentYm = todayYmd().slice(0, 7);

  return (
    <div>
      <PageHeader
        icon={<CalendarCheck2 />}
        title={t('title.attendance')}
        description={t('att.subtitle')}
        actions={
          <Button variant="secondary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setLeaveOpen(true)}>
            {t('att.leave_new')}
          </Button>
        }
      />

      <AttendanceCard onChanged={loadGrid} />

      {error && (
        <p role="alert" className="mb-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {error}
        </p>
      )}

      <Tabs
        className="mb-4"
        items={[
          { value: 'month', label: t('att.tab_month') },
          { value: 'leaves', label: t('att.tab_leaves'), count: pendingCount || undefined },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'month' ? (
        <Card padding="none">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <div className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 p-[3px] shadow-well">
              <button type="button" onClick={() => setYm(shiftYm(ym, -1))} aria-label={t('periods.prev_month')} className="flex h-8 w-8 items-center justify-center rounded-full text-fg-secondary hover:bg-surface hover:text-fg">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[8.5rem] px-2 text-center text-sm font-semibold text-fg">{monthLabel(ym, language)}</span>
              <button
                type="button"
                onClick={() => setYm(shiftYm(ym, 1))}
                disabled={ym >= currentYm}
                aria-label={t('periods.next_month')}
                className="flex h-8 w-8 items-center justify-center rounded-full text-fg-secondary hover:bg-surface hover:text-fg disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {(grid?.employees.length || 0) > 1 && (
              <div className="w-full sm:w-64">
                <Select value={filter} onChange={(e) => setFilter(e.target.value)}>
                  <option value="">{t('att.filter_all')}</option>
                  {grid!.employees.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fullName}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="flex flex-1 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs text-fg-muted">
              {['PRESENT', 'ON_TIME', 'LATE_50', 'LATE_0', 'EARLY_LEAVE', 'ABSENT', 'EXCUSED', 'UNEXCUSED', 'DAY_OFF'].map((s) => (
                <span key={s} className="inline-flex items-center gap-1">
                  <span className={cn('inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold', CELL[s])}>{CELL_MARK[s]}</span>
                  {t(`att.status.${s}`)}
                </span>
              ))}
              <Button variant="secondary" size="sm" leftIcon={<Download className="h-4 w-4" />} onClick={exportXlsx}>
                {t('att.export')}
              </Button>
            </div>
          </div>

          {loading && !grid ? (
            <LoadingBlock />
          ) : rows.length === 0 ? (
            <EmptyState title={t('att.empty_grid')} icon={<CalendarCheck2 />} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-xs">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 min-w-[11rem] border-b border-line bg-surface-2 px-3 py-2 text-left font-semibold text-fg-secondary">
                      {t('att.col_employee')}
                    </th>
                    {grid!.days.map((d) => (
                      <th key={d} className={cn('border-b border-line bg-surface-2 px-0.5 py-2 text-center font-medium text-fg-muted', d === todayYmd() && 'text-accent')}>
                        {Number(d.slice(8))}
                      </th>
                    ))}
                    {(['att.col_worked', 'att.col_norm', 'att.col_balance', 'att.col_pct'] as const).map((k) => (
                      <th key={k} className="whitespace-nowrap border-b border-line bg-surface-2 px-2 py-2 text-right font-semibold text-fg-secondary">{t(k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="sticky left-0 z-10 border-b border-line bg-surface px-3 py-1.5">
                        <p className="truncate text-[13px] font-semibold text-fg">{row.fullName}</p>
                        <p className="truncate text-[11px] text-fg-muted">{row.position}</p>
                      </td>
                      {row.cells.map((c) => (
                        <td key={c.ymd} className="border-b border-line px-0.5 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => openCell(row, c)}
                            title={`${t(`att.status.${c.status}`)}${c.checkIn ? ` ${c.checkIn}` : ''}${c.checkOut ? `–${c.checkOut}` : ''}${c.minutes ? ` · ${fmtHours(c.minutes)}` : ''}`}
                            className={cn(
                              'relative inline-flex h-7 min-w-[1.75rem] items-center justify-center rounded-md px-0.5 text-[11px] font-bold tabular-nums',
                              // kelgan kun — eski "kech" belgilari ham erkin rejimda oddiy "Keldi" rangida
                              CELL[c.checkIn && row.flex !== false ? 'PRESENT' : c.status],
                              (c.status === 'NONE' || c.status === 'PENDING') && 'cursor-default'
                            )}
                          >
                            {c.checkIn && row.flex !== false ? cellHours(c.minutes) || CELL_MARK[c.status] : CELL_MARK[c.status]}
                            {c.geo && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-violet-solid" aria-label={t('att.geo_mark')} />}
                            {c.corrected && <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-warning-solid" aria-label={t('att.corrected')} />}
                          </button>
                        </td>
                      ))}
                      {row.flex === false ? (
                        <td colSpan={3} className="border-b border-line px-2 py-1.5 text-right text-[13px] text-fg-muted">—</td>
                      ) : (
                        <>
                          <td className="border-b border-line px-2 py-1.5 text-right fm-num text-[13px] font-semibold text-fg">{fmtHours(row.workedMinutes || 0)}</td>
                          <td className="border-b border-line px-2 py-1.5 text-right fm-num text-[13px] text-fg-secondary">{fmtHours(row.normMinutes || 0)}</td>
                          <td className={cn('border-b border-line px-2 py-1.5 text-right fm-num text-[13px] font-semibold', (row.balanceMinutes || 0) < 0 ? 'text-danger' : 'text-success')}>
                            {(row.balanceMinutes || 0) > 0 ? '+' : ''}{fmtHours(row.balanceMinutes || 0)}
                          </td>
                        </>
                      )}
                      <td className="border-b border-line px-2 py-1.5 text-right fm-num text-[13px] text-fg">{row.avgShare === null ? '—' : `${row.avgShare}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-3 pt-3 text-xs text-fg-muted">{t('att.hours_hint', { hours: grid?.dailyHours ?? 7 })}</p>
            </div>
          )}
        </Card>
      ) : (
        <Card padding="none">
          {leaves.length === 0 ? (
            <EmptyState title={t('att.leave_empty')} icon={<CalendarCheck2 />} />
          ) : (
            <ul className="divide-y divide-line">
              {leaves.map((l) => (
                <li key={l.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-fg">
                      {l.fullName} <span className="font-normal text-fg-muted">· {t(`att.kind.${l.kind}`)} · {formatDate(`${l.ymd}T12:00:00+05:00`)}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-fg-secondary">{l.reason}</p>
                    {l.decideNote && <p className="mt-0.5 text-xs text-fg-muted">{l.decideNote}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge tone={LEAVE_TONE[l.status] || 'neutral'} dot>
                      {t(`att.leave_status.${l.status}`)}
                    </Badge>
                    {canDecide && l.status === 'PENDING' && (
                      <>
                        <Button size="sm" variant="success" leftIcon={<Check className="h-4 w-4" />} onClick={() => decide(l, true)}>
                          {t('att.approve')}
                        </Button>
                        <Button size="sm" variant="secondary" leftIcon={<X className="h-4 w-4" />} onClick={() => decide(l, false)}>
                          {t('att.reject')}
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* Kun tafsiloti: vaqtlar, selfilar; ops/admin — holatni sabab bilan tuzatadi */}
      <Modal
        open={picked !== null}
        onClose={() => setPicked(null)}
        title={picked ? t('att.cell_title', { name: picked.row.fullName, date: formatDate(`${picked.cell.ymd}T12:00:00+05:00`) }) : ''}
        size="md"
        footer={
          grid?.canManage && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPicked(null)}>
                {t('staff.cancel')}
              </Button>
              <Button onClick={saveFix} loading={fixBusy}>
                {t('staff.save')}
              </Button>
            </div>
          )
        }
      >
        {picked && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={ATT_TONE[picked.cell.status] || 'neutral'} dot>
                {t(`att.status.${picked.cell.status}`)}
              </Badge>
              {picked.cell.checkIn && <span className="fm-num text-sm font-semibold">{t('att.in_at', { time: picked.cell.checkIn })}</span>}
              {picked.cell.checkOut && <span className="fm-num text-sm font-semibold">{t('att.out_at', { time: picked.cell.checkOut })}</span>}
              {!!picked.cell.minutes && <span className="fm-num text-sm text-fg-secondary">{t('att.worked_cell', { time: fmtHours(picked.cell.minutes) })}</span>}
              {picked.cell.geo && <Badge tone="violet">{t('att.geo_mark')}</Badge>}
              {picked.cell.corrected && <Badge tone="warning">{t('att.corrected')}</Badge>}
            </div>
            {picked.cell.correctReason && <p className="text-sm text-fg-secondary">{picked.cell.correctReason}</p>}
            {(picked.cell.selfies?.length || 0) > 0 && (
              <div className="flex gap-3">
                {picked.cell.selfies!.map((s) => (
                  <Selfie key={s.id} id={s.id} label={s.kind === 'IN' ? t('att.selfie_in') : t('att.selfie_out')} />
                ))}
              </div>
            )}
            {grid?.canManage && (
              <>
                {picked.cell.status === 'ABSENT' && <p className="text-sm text-fg-muted">{t('att.resolve_hint')}</p>}
                <Field label={t('att.fix')}>
                  <Select value={fixStatus} onChange={(e) => setFixStatus(e.target.value)}>
                    {fixStatusesOf(picked.row).map((s) => (
                      <option key={s} value={s}>
                        {t(`att.status.${s}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                {fixStatus === 'PRESENT' && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label={t('att.fix_in')}>
                      <Input type="time" value={fixIn} onChange={(e) => setFixIn(e.target.value)} />
                    </Field>
                    <Field label={t('att.fix_out')}>
                      <Input type="time" value={fixOut} onChange={(e) => setFixOut(e.target.value)} />
                    </Field>
                  </div>
                )}
                <Field label={t('att.fix_reason')} required>
                  <Textarea value={fixReason} onChange={(e) => setFixReason(e.target.value)} rows={2} maxLength={500} />
                </Field>
                {fixError && (
                  <p role="alert" className="rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
                    {fixError}
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title={t('att.leave_new')}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setLeaveOpen(false)}>
              {t('staff.cancel')}
            </Button>
            <Button onClick={sendLeave} loading={leaveBusy}>
              {t('att.leave_send')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Field label={t('att.leave_kind')}>
            <Select value={leaveForm.kind} onChange={(e) => setLeaveForm({ ...leaveForm, kind: e.target.value })}>
              <option value="EARLY_LEAVE">{t('att.kind.EARLY_LEAVE')}</option>
              <option value="PERMIT">{t('att.kind.PERMIT')}</option>
              <option value="SICK">{t('att.kind.SICK')}</option>
              <option value="LATE">{t('att.kind.LATE')}</option>
            </Select>
          </Field>
          <Field label={t('att.leave_date')}>
            <Input type="date" min={leaveMinYmd()} value={leaveForm.ymd} onChange={(e) => setLeaveForm({ ...leaveForm, ymd: e.target.value })} />
          </Field>
          <Field label={t('att.leave_reason')} required>
            <Textarea value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} rows={3} maxLength={500} />
          </Field>
          {leaveError && (
            <p role="alert" className="rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
              {leaveError}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
};

export default AttendancePage;
