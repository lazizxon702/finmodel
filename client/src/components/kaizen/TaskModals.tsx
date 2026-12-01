import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Paperclip, X } from 'lucide-react';
import { Badge, Button, Field, Input, Modal, SegmentedControl, Select, Textarea, cn } from '../ui';
import type { Tone } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatDateTime } from '../../utils/format';

// Vazifalar (TZ 1-bosqich, 3-bo'lim): turlar, umumiy yordamchilar, vazifa formasi, vazifa oynasi va amal oynalari.
export type TaskAction = 'accept' | 'reject' | 'start' | 'submit' | 'approve' | 'return' | 'cancel' | 'reopen';

export interface KTask {
  id: string;
  title: string;
  description: string | null;
  criterion: string | null;
  kind: string;
  status: string;
  priority: string;
  dueDate: string | null;
  recurrence: string;
  assigneeId: string | null;
  assigneeName: string | null;
  assignee: { id: string; fullName: string } | null;
  createdById: string | null;
  createdByName: string | null;
  checkerId: string | null;
  checkerName: string | null;
  watcherIds: string[];
  watchers: { id: string; fullName: string }[];
  storeId: string | null;
  storeName: string | null;
  employeeId: string | null;
  employeeName: string | null;
  resultNote: string | null;
  returnNote: string | null;
  cancelReason: string | null;
  rejectReason: string | null;
  proposedDueDate: string | null;
  proposedDueNote: string | null;
  lateHours: number | null;
  overdueAt: string | null;
  escalatedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  templateId: string | null;
  autoKey: string | null;
  deal: { id: string; dealNumber: number } | null;
  idea: { id: string; number: number; title: string } | null;
  overdue: boolean;
  commentCount: number;
  createdAt: string;
  /** Server hisoblagan: men hozir bajara oladigan amallar */
  actions: TaskAction[];
  canEdit: boolean;
  canDecideDue: boolean;
  canProposeDue: boolean;
}
export interface Person {
  id: string;
  fullName: string;
  role: string;
  position?: string | null;
  department?: string | null;
  /** Shu odamga VAZIFA bera olamanmi (yo'q bo'lsa — So'rov bo'lib ketadi) */
  canAssign?: boolean;
}
export interface Me {
  id: string;
  role: string;
}
/** Kaizen TAKLIFLARINI ko'rib chiqadigan rahbarlar (takliflar qoidasi o'zgarmagan) */
export const MANAGER_ROLES = ['ADMIN', 'MANAGER', 'COO', 'CFO', 'HR_MANAGER'];
/** Hammani ko'radiganlar: CEO va operatsion menejer */
export const seesAll = (role: string) => role === 'ADMIN' || role === 'COO';
export const CLOSED = ['BAJARILDI', 'BEKOR', 'RAD'];

export const errText = (e: any, f: string) => e?.response?.data?.error || f;

export const STATUS_TONE: Record<string, Tone> = {
  YANGI: 'info', QABUL: 'brand', JARAYONDA: 'warning', TEKSHIRUVDA: 'violet', BAJARILDI: 'success', QAYTARILDI: 'danger', BEKOR: 'neutral', RAD: 'neutral',
};
export const PRIORITY_TONE: Record<string, Tone> = { SHOSHILINCH: 'danger', YUQORI: 'warning', ORTA: 'neutral', PAST: 'neutral' };
export const PRIORITIES = ['SHOSHILINCH', 'YUQORI', 'ORTA'] as const;

/** ISO vaqt → "YYYY-MM-DDTHH:mm" (Toshkent mahalliy vaqti, datetime-local uchun) */
export const toLocalInput = (iso: string | null | undefined) => (iso ? new Date(new Date(iso).getTime() + 5 * 3600000).toISOString().slice(0, 16) : '');

/** Vazifa yorliqlari: so'rov, holat, muhimlik, muddati o'tgan, bog'lamalar */
export const TaskBadges: React.FC<{ task: KTask; size?: 'sm' | 'md'; showStatus?: boolean }> = ({ task, size = 'sm', showStatus = false }) => {
  const { t } = useTranslation();
  return (
    <>
      {task.kind === 'REQUEST' && <Badge tone="violet" variant="solid" size={size}>{t('kaizen.kind_REQUEST')}</Badge>}
      {showStatus && <Badge tone={STATUS_TONE[task.status] || 'neutral'} size={size}>{t(`kaizen.status_${task.status}`)}</Badge>}
      {task.priority !== 'ORTA' && task.priority !== 'PAST' && <Badge tone={PRIORITY_TONE[task.priority]} size={size}>{t(`kaizen.prio_${task.priority}`)}</Badge>}
      {task.overdue && <Badge tone="danger" variant="solid" size={size}>{t('kaizen.overdue')}</Badge>}
      {!task.overdue && !!task.lateHours && <Badge tone="danger" size={size}>{t('kaizen.late_h', { h: task.lateHours })}</Badge>}
      {task.status === 'QAYTARILDI' && !showStatus && <Badge tone="danger" size={size}>{t('kaizen.status_QAYTARILDI')}</Badge>}
      {task.proposedDueDate && <Badge tone="warning" size={size}>{t('kaizen.due_proposed_badge')}</Badge>}
      {task.escalatedAt && task.status === 'TEKSHIRUVDA' && <Badge tone="warning" size={size}>{t('kaizen.escalated')}</Badge>}
      {(task.templateId || task.autoKey) && <Badge tone="info" size={size}>{t('kaizen.auto')}</Badge>}
      {task.recurrence !== 'NONE' && <Badge tone="info" size={size}>{t(`kaizen.rec_${task.recurrence}`)}</Badge>}
      {task.deal && <Badge tone="info" size={size}>#{task.deal.dealNumber}</Badge>}
      {task.idea && <Badge tone="violet" size={size}>{t('kaizen.from_idea', { n: task.idea.number })}</Badge>}
    </>
  );
};

// ─────────────── Amallar (sabab/izoh majburiy bo'lsa — kichik oyna) ───────────────
const MODAL_ACTIONS: TaskAction[] = ['accept', 'reject', 'submit', 'return', 'cancel'];
const NOTE_REQUIRED: TaskAction[] = ['reject', 'return', 'cancel'];

/** Sabab yoki izoh so'raydigan kichik oyna (window.prompt o'rniga) */
export const ReasonModal: React.FC<{
  title: string;
  label: string;
  hint?: string;
  required?: boolean;
  confirmText?: string;
  danger?: boolean;
  children?: React.ReactNode;
  onClose: () => void;
  onSubmit: (note: string) => Promise<string | null>;
}> = ({ title, label, hint, required = true, confirmText, danger, children, onClose, onSubmit }) => {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    const err = await onSubmit(note.trim());
    setBusy(false);
    if (err) setError(err);
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={go} loading={busy} disabled={required && !note.trim()}>{confirmText || t('common.save')}</Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        <Field label={label} required={required} hint={hint}>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </Field>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
};

/** Qabul qilish oynasi: ijrochi muddatga rozi bo'ladi yoki yangi muddat taklif qiladi */
const AcceptModal: React.FC<{ task: KTask; onClose: () => void; onSubmit: (body: Record<string, unknown>) => Promise<string | null> }> = ({ task, onClose, onSubmit }) => {
  const { t } = useTranslation();
  const [propose, setPropose] = useState(false);
  const [due, setDue] = useState(toLocalInput(task.dueDate));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canPropose = !!task.dueDate && new Date(task.dueDate).getTime() > Date.now();
  const go = async () => {
    setBusy(true);
    setError('');
    const err = await onSubmit(propose ? { proposedDueDate: due, note: note.trim() } : {});
    setBusy(false);
    if (err) setError(err);
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t(task.kind === 'REQUEST' ? 'kaizen.accept_request_title' : 'kaizen.accept_title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={go} loading={busy} disabled={propose && (!due || !note.trim())}>{t(propose ? 'kaizen.accept_with_due' : 'kaizen.act_accept')}</Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="font-medium text-fg">{task.title}</p>
        {task.criterion && <p className="text-fg-secondary"><span className="text-fg-muted">{t('kaizen.f_criterion')}: </span>{task.criterion}</p>}
        <p className="text-fg-secondary"><span className="text-fg-muted">{t('kaizen.f_due')}: </span>{task.dueDate ? formatDateTime(task.dueDate) : t('kaizen.no_due')}</p>
        {canPropose && (
          <label className="flex cursor-pointer items-center gap-2 text-fg">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={propose} onChange={(e) => setPropose(e.target.checked)} />
            {t('kaizen.propose_due_check')}
          </label>
        )}
        {propose && (
          <>
            <Field label={t('kaizen.new_due')} required>
              <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
            <Field label={t('kaizen.due_reason')} required hint={t('kaizen.propose_due_hint')}>
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
};

/**
 * Vazifa amallarini bajaruvchi: `run(task, action)` — kerak bo'lsa oynani ochadi, aks holda darhol yuboradi.
 * Xato (masalan Kanban'da ruxsatsiz ko'chirish) — serverdan kelgan matn `banner` da ko'rinadi.
 */
export function useTaskActions(onDone: () => void) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<{ task: KTask; action: TaskAction } | null>(null);
  const [error, setError] = useState('');
  const post = useCallback(
    async (task: KTask, action: TaskAction, body: Record<string, unknown>): Promise<string | null> => {
      try {
        await axios.post(`/api/kaizen/tasks/${task.id}/${action}`, body);
        setError('');
        onDone();
        return null;
      } catch (e) {
        return errText(e, t('common.error'));
      }
    },
    [onDone, t]
  );
  const run = useCallback(
    (task: KTask, action: TaskAction) => {
      // Ruxsat yo'q amal ham serverga yuboriladi — sababini server aytadi
      if (MODAL_ACTIONS.includes(action) && task.actions.includes(action)) setPending({ task, action });
      else void post(task, action, {}).then((err) => err && setError(err));
    },
    [post]
  );
  const close = () => setPending(null);
  const submit = async (body: Record<string, unknown>) => {
    if (!pending) return null;
    const err = await post(pending.task, pending.action, body);
    if (!err) close();
    return err;
  };
  let modal: React.ReactNode = null;
  if (pending?.action === 'accept') modal = <AcceptModal task={pending.task} onClose={close} onSubmit={submit} />;
  else if (pending) {
    const a = pending.action;
    modal = (
      <ReasonModal
        title={`${t(`kaizen.act_${a}`)}: ${pending.task.title}`}
        label={t(`kaizen.note_${a}`)}
        hint={a === 'submit' ? t('kaizen.submit_hint') : a === 'return' ? t('kaizen.return_hint') : undefined}
        required={NOTE_REQUIRED.includes(a)}
        confirmText={t(`kaizen.act_${a}`)}
        danger={a === 'cancel' || a === 'reject'}
        onClose={close}
        onSubmit={(note) => submit(note ? { note } : {})}
      >
        {a === 'submit' && pending.task.criterion && (
          <p className="rounded-control bg-surface-2 p-3 text-sm text-fg-secondary"><span className="text-fg-muted">{t('kaizen.f_criterion')}: </span>{pending.task.criterion}</p>
        )}
      </ReasonModal>
    );
  }
  const banner = error ? (
    <div role="alert" className="flex items-start gap-2 rounded-control border border-danger bg-danger-soft px-3 py-2 text-sm text-danger">
      <span className="flex-1">{error}</span>
      <button type="button" aria-label={t('common.close')} onClick={() => setError('')}><X className="h-4 w-4" /></button>
    </div>
  ) : null;
  return { run, modal, banner };
}

/** Amal tugmalari (kartochka va vazifa oynasi uchun) */
export const ActionButtons: React.FC<{ task: KTask; run: (t: KTask, a: TaskAction) => void; compact?: boolean }> = ({ task, run, compact }) => {
  const { t } = useTranslation();
  // Kartochkada faqat asosiy amallar; bekor qilish / qayta ochish — vazifa oynasida
  const list = task.actions.filter((a) => {
    if (compact && (a === 'cancel' || a === 'reopen')) return false;
    // Qabul qilinmagan vazifada "Topshirish" tugmasi chalg'itmasin
    if (a === 'submit' && task.status === 'YANGI') return false;
    if (a === 'start' && task.status === 'YANGI' && compact) return false;
    return true;
  });
  if (!list.length) return null;
  const variant = (a: TaskAction) => (a === 'cancel' || a === 'reject' ? 'ghost' : a === 'return' || a === 'reopen' ? 'secondary' : 'primary');
  return (
    <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
      {list.map((a) => (
        <Button key={a} size="sm" variant={variant(a)} onClick={() => run(task, a)}>
          {t(a === 'accept' && task.kind === 'REQUEST' ? 'kaizen.act_accept_request' : `kaizen.act_${a}`)}
        </Button>
      ))}
    </div>
  );
};

// ─────────────── Vazifa formasi ───────────────
export interface TaskLinks {
  stores: { id: string; name: string }[];
  employees: { id: string; fullName: string; position: string }[];
}

export const TaskFormModal: React.FC<{
  task: KTask | null;
  people: Person[];
  links: TaskLinks;
  me: Me;
  onClose: () => void;
  onSaved: () => void;
}> = ({ task, people, links, me, onClose, onSaved }) => {
  const { t } = useTranslation();
  const initialDue = toLocalInput(task?.dueDate);
  const [f, setF] = useState({
    title: task?.title || '',
    description: task?.description || '',
    criterion: task?.criterion || '',
    assigneeId: task?.assigneeId || '',
    watcherIds: task?.watcherIds || ([] as string[]),
    priority: task ? (task.priority === 'PAST' ? 'ORTA' : task.priority) : '',
    dueDate: initialDue,
    dueReason: '',
    recurrence: task?.recurrence || 'NONE',
    dealNumber: task?.deal ? String(task.deal.dealNumber) : '',
    storeId: task?.storeId || '',
    employeeId: task?.employeeId || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const target = people.find((p) => p.id === f.assigneeId);
  const isRequest = !!target && target.canAssign === false;
  const dueChanged = !!task && !!initialDue && f.dueDate !== initialDue;
  const ready = f.title.trim() && f.criterion.trim() && f.assigneeId && f.dueDate && f.priority && (!dueChanged || f.dueReason.trim());
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const body: Record<string, unknown> = { ...f, storeId: f.storeId || null, employeeId: f.employeeId || null };
      if (task && !dueChanged && initialDue) delete body.dueDate;
      if (task) await axios.put(`/api/kaizen/tasks/${task.id}`, body);
      else await axios.post('/api/kaizen/tasks', body);
      onSaved();
    } catch (e) {
      setError(errText(e, t('common.error')));
    } finally {
      setBusy(false);
    }
  };
  const addWatcher = (id: string) => id && !f.watcherIds.includes(id) && setF({ ...f, watcherIds: [...f.watcherIds, id] });
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={task ? t('kaizen.edit') : t(isRequest ? 'kaizen.new_request' : 'kaizen.new_task')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={save} loading={busy} disabled={!ready}>{t(!task && isRequest ? 'kaizen.send_request' : 'common.save')}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('kaizen.f_title')} required hint={`${f.title.length}/100`}>
          <Input value={f.title} maxLength={100} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus />
        </Field>
        <Field label={t('kaizen.f_criterion')} required hint={t('kaizen.f_criterion_hint')}>
          <Textarea rows={2} value={f.criterion} onChange={(e) => setF({ ...f, criterion: e.target.value })} />
        </Field>
        <Field label={t('kaizen.f_desc')} hint={t('kaizen.f_desc_hint')}>
          <Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('kaizen.f_assignee')} required>
            <Select value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
              <option value="">—</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}{p.position ? ` — ${p.position}` : ''}{p.id === me.id ? ` (${t('kaizen.myself')})` : p.canAssign === false ? ` · ${t('kaizen.kind_REQUEST')}` : ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('kaizen.f_due')} required>
            <Input type="datetime-local" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
          </Field>
        </div>
        {isRequest && <p className="rounded-control bg-violet-soft p-3 text-sm text-violet">{t('kaizen.request_hint')}</p>}
        {dueChanged && (
          <Field label={t('kaizen.due_reason')} required hint={t('kaizen.due_move_hint')}>
            <Input value={f.dueReason} onChange={(e) => setF({ ...f, dueReason: e.target.value })} />
          </Field>
        )}
        <Field label={t('kaizen.f_priority')} required>
          <SegmentedControl
            fullWidth
            items={PRIORITIES.map((p) => ({ value: p as string, label: t(`kaizen.prio_${p}`) }))}
            value={f.priority}
            onChange={(v) => setF({ ...f, priority: v })}
          />
        </Field>
        <Field label={t('kaizen.f_watchers')} hint={t('kaizen.f_watchers_hint')}>
          <div className="space-y-2">
            {f.watcherIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {f.watcherIds.map((id) => (
                  <Badge key={id} tone="brand">
                    {people.find((p) => p.id === id)?.fullName || '—'}
                    <button type="button" className="ml-1" aria-label={t('common.delete')} onClick={() => setF({ ...f, watcherIds: f.watcherIds.filter((x) => x !== id) })}>
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}
            <Select value="" onChange={(e) => addWatcher(e.target.value)}>
              <option value="">{t('kaizen.add_watcher')}</option>
              {people.filter((p) => p.id !== f.assigneeId && p.id !== me.id && !f.watcherIds.includes(p.id)).map((p) => (
                <option key={p.id} value={p.id}>{p.fullName}</option>
              ))}
            </Select>
          </div>
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-fg-secondary">{t('kaizen.f_links')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('kaizen.f_deal')}>
              <Input inputMode="numeric" placeholder="8204" value={f.dealNumber} onChange={(e) => setF({ ...f, dealNumber: e.target.value })} />
            </Field>
            <Field label={t('kaizen.f_store')}>
              <Select value={f.storeId} onChange={(e) => setF({ ...f, storeId: e.target.value })}>
                <option value="">—</option>
                {links.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label={t('kaizen.f_employee')}>
              <Select value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
                <option value="">—</option>
                {links.employees.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
              </Select>
            </Field>
          </div>
        </fieldset>
        {me.role === 'ADMIN' && !isRequest && (
          <Field label={t('kaizen.f_rec')} hint={f.recurrence !== 'NONE' ? t('kaizen.f_rec_hint') : undefined}>
            <Select value={f.recurrence} onChange={(e) => setF({ ...f, recurrence: e.target.value })}>
              {['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'].map((r) => (
                <option key={r} value={r}>{t(`kaizen.rec_${r}`)}</option>
              ))}
            </Select>
          </Field>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
};

// ─────────────── Vazifa oynasi: tafsilot, amallar, izohlar, tarix ───────────────
interface Comment {
  id: string;
  text: string | null;
  fileName: string | null;
  userName: string | null;
  createdAt: string;
}
interface TaskEvent {
  id: string;
  action: string;
  userName: string | null;
  data: Record<string, any> | null;
  names: Record<string, string>;
  createdAt: string;
}

/** Tarix qatori matni: nima o'zgardi */
function eventDetail(e: TaskEvent, t: (k: string, v?: any) => string): string {
  const d = e.data || {};
  const parts: string[] = [];
  const st = (s: string) => t(`kaizen.status_${s}`);
  if (e.action === 'DUE_MOVED' || e.action === 'DUE_PROPOSED') parts.push(`${d.from ? formatDateTime(d.from) : '—'} → ${d.to ? formatDateTime(d.to) : '—'}`);
  else if (e.action === 'DUE_DECLINED') parts.push(d.proposed ? formatDateTime(d.proposed) : '');
  else if (e.action === 'REASSIGNED') parts.push(`${e.names[d.from] || '—'} → ${e.names[d.to] || '—'}`);
  else if (e.action === 'ESCALATED') parts.push(e.names[d.checkerId] || '');
  else if (e.action === 'EDITED') parts.push((d.fields || []).map((k: string) => t(`kaizen.field_${k}`)).join(', '));
  else if (e.action === 'CREATED') {
    if (d.auto) parts.push(t('kaizen.auto'));
    if (d.assigneeId) parts.push(`${t('kaizen.f_assignee')}: ${e.names[d.assigneeId] || '—'}`);
  } else if (d.from && d.to && typeof d.from === 'string') parts.push(`${st(d.from)} → ${st(d.to)}`);
  if (d.proposedDueDate) parts.push(`${t('kaizen.new_due')}: ${formatDateTime(d.proposedDueDate)}`);
  if (d.sentToManagerId) parts.push(t('kaizen.sent_to_manager', { name: e.names[d.sentToManagerId] || '—' }));
  if (d.lateHours) parts.push(t('kaizen.late_h', { h: d.lateHours }));
  const note = d.note || d.reason;
  if (note) parts.push(`«${note}»`);
  return parts.filter(Boolean).join(' · ');
}

export const TaskDetailModal: React.FC<{
  task: KTask;
  run: (t: KTask, a: TaskAction) => void;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (t: KTask) => void;
}> = ({ task, run, onClose, onChanged, onEdit }) => {
  const { t } = useTranslation();
  const [view, setView] = useState<'comments' | 'history'>('comments');
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [events, setEvents] = useState<TaskEvent[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dueModal, setDueModal] = useState<'propose' | 'decline' | null>(null);
  const [proposeDue, setProposeDue] = useState(toLocalInput(task.dueDate));
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => {
    axios.get(`/api/kaizen/tasks/${task.id}/comments`).then((r) => setComments(r.data)).catch(() => setComments([]));
    axios.get(`/api/kaizen/tasks/${task.id}/events`).then((r) => setEvents(r.data)).catch(() => setEvents([]));
  }, [task.id]);
  // Vazifa holati o'zgarganda (amal bajarilganda) izoh va tarix qayta o'qiladi
  useEffect(load, [load, task.status, task.dueDate, task.proposedDueDate]);

  const send = async (file?: File) => {
    if (!text.trim() && !file) return;
    setBusy(true);
    setError('');
    try {
      let extra = {};
      if (file) {
        const b64 = await new Promise<string>((ok, bad) => {
          const r = new FileReader();
          r.onload = () => ok(String(r.result).replace(/^data:[^;]+;base64,/, ''));
          r.onerror = () => bad(r.error);
          r.readAsDataURL(file);
        });
        extra = { fileName: file.name, mimeType: file.type || 'application/octet-stream', dataBase64: b64 };
      }
      await axios.post(`/api/kaizen/tasks/${task.id}/comments`, { text: text.trim() || null, ...extra });
      setText('');
      load();
      onChanged();
    } catch (e) {
      setError(errText(e, t('common.error')));
    } finally {
      setBusy(false);
    }
  };
  const openFile = async (c: Comment) => {
    try {
      const r = await axios.get(`/api/kaizen/tasks/${task.id}/comments/${c.id}/file`, { responseType: 'blob' });
      const url = URL.createObjectURL(r.data);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(errText(e, t('common.error')));
    }
  };
  const dueOp = async (op: 'propose' | 'agree' | 'decline', body: Record<string, unknown> = {}): Promise<string | null> => {
    try {
      await axios.post(`/api/kaizen/tasks/${task.id}/due/${op}`, body);
      setDueModal(null);
      setError('');
      onChanged();
      return null;
    } catch (e) {
      return errText(e, t('common.error'));
    }
  };
  const row = (label: string, value: React.ReactNode, cls?: string) => (
    <div className={cls}>
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="text-fg">{value}</dd>
    </div>
  );
  return (
    <>
    <Modal open onClose={onClose} size="lg" title={task.title}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-1.5">
          <TaskBadges task={task} size="md" showStatus />
        </div>
        {task.criterion && (
          <div className="rounded-control border border-line bg-surface-2 p-3">
            <p className="text-xs font-medium text-fg-muted">{t('kaizen.f_criterion')}</p>
            <p className="whitespace-pre-wrap text-fg">{task.criterion}</p>
          </div>
        )}
        <dl className="grid gap-3 sm:grid-cols-2">
          {row(t('kaizen.f_assignee'), task.assignee?.fullName || task.assigneeName || '—')}
          {row(t(task.kind === 'REQUEST' ? 'kaizen.sent_by' : 'kaizen.giver'), task.createdByName || t('kaizen.auto'))}
          {row(t('kaizen.f_due'), <span className={cn(task.overdue && 'font-semibold text-danger')}>{task.dueDate ? formatDateTime(task.dueDate) : t('kaizen.no_due')}</span>)}
          {row(t('kaizen.f_priority'), t(`kaizen.prio_${task.priority}`))}
          {task.checkerName && row(t('kaizen.checker'), task.checkerName)}
          {task.watchers.length > 0 && row(t('kaizen.f_watchers'), task.watchers.map((w) => w.fullName).join(', '))}
          {task.storeName && row(t('kaizen.f_store'), task.storeName)}
          {task.employeeName && row(t('kaizen.f_employee'), task.employeeName)}
          {task.lateHours ? row(t('kaizen.late_label'), <span className="text-danger">{t('kaizen.late_h', { h: task.lateHours })}</span>) : null}
        </dl>
        {task.description && <p className="whitespace-pre-wrap rounded-control bg-surface-2 p-3">{task.description}</p>}
        {task.proposedDueDate && (
          <div className="space-y-2 rounded-control bg-warning-soft p-3 text-warning">
            <p>
              <span className="font-semibold">{t('kaizen.due_proposed')}: </span>
              {formatDateTime(task.proposedDueDate)}{task.proposedDueNote ? ` — ${task.proposedDueNote}` : ''}
            </p>
            {task.canDecideDue && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void dueOp('agree').then((err) => err && setError(err))}>{t('kaizen.due_agree')}</Button>
                <Button size="sm" variant="secondary" onClick={() => setDueModal('decline')}>{t('kaizen.due_decline')}</Button>
              </div>
            )}
          </div>
        )}
        {task.resultNote && <p className="rounded-control border border-line p-3"><span className="text-fg-muted">{t('kaizen.result_note')}: </span>{task.resultNote}</p>}
        {task.returnNote && task.status === 'QAYTARILDI' && <p className="rounded-control bg-danger-soft p-3 text-danger">{t('kaizen.return_note')}: {task.returnNote}</p>}
        {task.cancelReason && task.status === 'BEKOR' && <p className="rounded-control bg-surface-2 p-3 text-fg-secondary">{t('kaizen.cancel_reason')}: {task.cancelReason}</p>}
        {task.rejectReason && task.status === 'RAD' && <p className="rounded-control bg-danger-soft p-3 text-danger">{t('kaizen.reject_reason')}: {task.rejectReason}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <ActionButtons task={task} run={run} />
          {task.canProposeDue && !task.proposedDueDate && <Button size="sm" variant="secondary" onClick={() => setDueModal('propose')}>{t('kaizen.propose_due')}</Button>}
          {task.canEdit && <Button size="sm" variant="ghost" onClick={() => onEdit(task)}>{t('kaizen.edit')}</Button>}
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}

        <SegmentedControl
          size="sm"
          items={[
            { value: 'comments', label: t('kaizen.comments'), count: comments?.length },
            { value: 'history', label: t('kaizen.history'), count: events?.length },
          ]}
          value={view}
          onChange={setView}
        />
        {view === 'comments' ? (
          <section className="space-y-2">
            {comments === null ? null : comments.length === 0 ? (
              <p className="text-fg-muted">{t('kaizen.no_comments')}</p>
            ) : (
              <ul className="space-y-2">
                {comments.map((c) => (
                  <li key={c.id} className="rounded-control border border-line px-3 py-2">
                    <p className="text-xs text-fg-muted">{c.userName || '—'} · {formatDateTime(c.createdAt)}</p>
                    {c.text && <p className="whitespace-pre-wrap">{c.text}</p>}
                    {c.fileName && (
                      <button type="button" className="inline-flex items-center gap-1 text-accent hover:underline" onClick={() => openFile(c)}>
                        <Paperclip className="h-3.5 w-3.5" /> {c.fileName}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <Input className="min-w-[10rem] flex-1" value={text} placeholder={t('kaizen.comment_ph')} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
              <input ref={fileRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = ''; }} />
              <Button variant="secondary" leftIcon={<Paperclip className="h-4 w-4" />} onClick={() => fileRef.current?.click()} disabled={busy}>{t('kaizen.attach')}</Button>
              <Button onClick={() => send()} loading={busy} disabled={!text.trim()}>{t('kaizen.comment_send')}</Button>
            </div>
          </section>
        ) : (
          <section>
            {events === null ? null : events.length === 0 ? (
              <p className="text-fg-muted">{t('kaizen.no_history')}</p>
            ) : (
              <ol className="space-y-2 border-l border-line pl-4">
                {events.map((e) => {
                  const detail = eventDetail(e, t);
                  return (
                    <li key={e.id} className="relative">
                      <span className="absolute -left-[1.3rem] top-1.5 h-2 w-2 rounded-full bg-brand" aria-hidden="true" />
                      <p className="text-fg"><span className="font-medium">{t(`kaizen.ev_${e.action}`)}</span>{detail ? ` — ${detail}` : ''}</p>
                      <p className="text-xs text-fg-muted">{e.userName || t('kaizen.system')} · {formatDateTime(e.createdAt)}</p>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        )}
      </div>
    </Modal>
      {dueModal === 'propose' && (
        <ReasonModal
          title={t('kaizen.propose_due')}
          label={t('kaizen.due_reason')}
          hint={t('kaizen.propose_due_hint')}
          onClose={() => setDueModal(null)}
          onSubmit={(note) => dueOp('propose', { dueDate: proposeDue, note })}
        >
          <Field label={t('kaizen.new_due')} required>
            <Input type="datetime-local" value={proposeDue} onChange={(e) => setProposeDue(e.target.value)} />
          </Field>
        </ReasonModal>
      )}
      {dueModal === 'decline' && (
        <ReasonModal
          title={t('kaizen.due_decline')}
          label={t('kaizen.note_optional')}
          required={false}
          confirmText={t('kaizen.due_decline')}
          onClose={() => setDueModal(null)}
          onSubmit={(note) => dueOp('decline', note ? { note } : {})}
        />
      )}
    </>
  );
};
