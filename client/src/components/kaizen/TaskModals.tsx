import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Paperclip } from 'lucide-react';
import { Badge, Button, Field, Input, Modal, Select, Textarea, cn } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatDateTime } from '../../utils/format';

export interface KTask {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  dueDate: string | null;
  recurrence: string;
  assigneeId: string | null;
  assigneeName: string | null;
  assignee: { id: string; fullName: string } | null;
  createdById: string | null;
  createdByName: string | null;
  resultNote: string | null;
  returnNote: string | null;
  deal: { id: string; dealNumber: number } | null;
  idea: { id: string; number: number; title: string } | null;
  overdue: boolean;
  commentCount: number;
  createdAt: string;
}
export interface Person {
  id: string;
  fullName: string;
  role: string;
}
export type TaskAction = 'start' | 'submit' | 'approve' | 'return' | 'cancel' | 'reopen';
export const MANAGER_ROLES = ['ADMIN', 'MANAGER', 'COO', 'CFO', 'HR_MANAGER'];

export const errText = (e: any, f: string) => e?.response?.data?.error || f;

/** Server qoidasi bilan bir xil (kaizen.service taskTransition) — tugmalarni ko'rsatish uchun */
export function allowedActions(t: KTask, me: { id: string; role: string }): TaskAction[] {
  const manager = MANAGER_ROLES.includes(me.role);
  const owner = me.role === 'ADMIN' || t.createdById === me.id || (!t.createdById && manager);
  const assignee = t.assigneeId === me.id || (!t.assigneeId && manager);
  const out: TaskAction[] = [];
  if (assignee && t.status === 'YANGI') out.push('start');
  if (assignee && (t.status === 'JARAYONDA' || t.status === 'YANGI')) out.push('submit');
  if (owner && t.status === 'TEKSHIRUVDA') out.push('approve', 'return');
  if (owner && !['BAJARILDI', 'BEKOR'].includes(t.status)) out.push('cancel');
  if (owner && ['BAJARILDI', 'BEKOR'].includes(t.status)) out.push('reopen');
  return out;
}

/** Amalni bajaradi (qaytarishda sabab so'raladi). Muvaffaqiyatli bo'lsa true */
export async function runAction(t: KTask, action: TaskAction, tr: (k: string) => string): Promise<boolean> {
  let note: string | null = null;
  if (action === 'return') {
    note = window.prompt(tr('kaizen.return_prompt')) || '';
    if (!note.trim()) return false;
  }
  if (action === 'submit') note = window.prompt(tr('kaizen.submit_prompt')) || '';
  try {
    await axios.post(`/api/kaizen/tasks/${t.id}/${action}`, note ? { note } : {});
    return true;
  } catch (e) {
    alert(errText(e, tr('common.error')));
    return false;
  }
}

const ymd = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 5 * 3600000).toISOString().slice(0, 10) : '');

export const TaskFormModal: React.FC<{
  task: KTask | null;
  people: Person[];
  me: { id: string; role: string };
  onClose: () => void;
  onSaved: () => void;
}> = ({ task, people, me, onClose, onSaved }) => {
  const { t } = useTranslation();
  const [f, setF] = useState({
    title: task?.title || '',
    description: task?.description || '',
    assigneeId: task?.assigneeId || (MANAGER_ROLES.includes(me.role) ? '' : me.id),
    priority: task?.priority || 'ORTA',
    dueDate: ymd(task?.dueDate || null),
    recurrence: task?.recurrence || 'NONE',
    dealNumber: task?.deal ? String(task.deal.dealNumber) : '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const body = { ...f, assigneeId: f.assigneeId || null };
      if (task) await axios.put(`/api/kaizen/tasks/${task.id}`, body);
      else await axios.post('/api/kaizen/tasks', body);
      onSaved();
    } catch (e) {
      setError(errText(e, t('common.error')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={task ? t('kaizen.edit') : t('kaizen.new_task')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={save} loading={busy} disabled={!f.title.trim()}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('kaizen.f_title')} required>
          <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus />
        </Field>
        <Field label={t('kaizen.f_desc')}>
          <Textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('kaizen.f_assignee')}>
            <Select value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })} disabled={!MANAGER_ROLES.includes(me.role)}>
              <option value="">—</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.fullName}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('kaizen.f_priority')}>
            <Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
              {['PAST', 'ORTA', 'YUQORI'].map((p) => (
                <option key={p} value={p}>{t(`kaizen.prio_${p}`)}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('kaizen.f_due')}>
            <Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
          </Field>
          <Field label={t('kaizen.f_rec')} hint={f.recurrence !== 'NONE' ? t('kaizen.f_rec_hint') : undefined}>
            <Select value={f.recurrence} onChange={(e) => setF({ ...f, recurrence: e.target.value })}>
              {['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'].map((r) => (
                <option key={r} value={r}>{t(`kaizen.rec_${r}`)}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('kaizen.f_deal')}>
            <Input inputMode="numeric" placeholder="8204" value={f.dealNumber} onChange={(e) => setF({ ...f, dealNumber: e.target.value })} />
          </Field>
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
};

interface Comment {
  id: string;
  text: string | null;
  fileName: string | null;
  userName: string | null;
  createdAt: string;
}

export const TaskDetailModal: React.FC<{
  task: KTask;
  me: { id: string; role: string };
  onClose: () => void;
  onChanged: () => void;
  onEdit: (t: KTask) => void;
}> = ({ task, me, onClose, onChanged, onEdit }) => {
  const { t } = useTranslation();
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = () => axios.get(`/api/kaizen/tasks/${task.id}/comments`).then((r) => setComments(r.data)).catch(() => setComments([]));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);
  const owner = me.role === 'ADMIN' || task.createdById === me.id;
  const send = async (file?: File) => {
    if (!text.trim() && !file) return;
    setBusy(true);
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
      await load();
      onChanged();
    } catch (e) {
      alert(errText(e, t('common.error')));
    } finally {
      setBusy(false);
    }
  };
  const openFile = async (c: Comment) => {
    const r = await axios.get(`/api/kaizen/tasks/${task.id}/comments/${c.id}/file`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const act = async (a: TaskAction) => {
    if (await runAction(task, a, t)) {
      onChanged();
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title={task.title}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge tone={task.status === 'BAJARILDI' ? 'success' : task.status === 'TEKSHIRUVDA' ? 'warning' : 'neutral'}>
            {task.status === 'BEKOR' ? t('kaizen.status_BEKOR') : t(`kaizen.col_${task.status}`)}
          </Badge>
          <Badge tone={task.priority === 'YUQORI' ? 'danger' : 'neutral'}>{t(`kaizen.prio_${task.priority}`)}</Badge>
          {task.recurrence !== 'NONE' && <Badge tone="info">{t(`kaizen.rec_${task.recurrence}`)}</Badge>}
          {task.overdue && <Badge tone="danger">{t('kaizen.overdue')}</Badge>}
          {task.deal && <Badge tone="info">#{task.deal.dealNumber}</Badge>}
          {task.idea && <Badge tone="violet">{t('kaizen.from_idea', { n: task.idea.number })}</Badge>}
        </div>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div><dt className="text-fg-muted">{t('kaizen.f_assignee')}</dt><dd>{task.assignee?.fullName || task.assigneeName || '—'}</dd></div>
          <div><dt className="text-fg-muted">{t('kaizen.f_due')}</dt><dd className={cn(task.overdue && 'text-danger')}>{task.dueDate ? formatDateTime(task.dueDate) : t('kaizen.no_due')}</dd></div>
          {task.createdByName && <div className="text-fg-muted sm:col-span-2">{t('kaizen.given_by', { name: task.createdByName })}</div>}
        </dl>
        {task.description && <p className="whitespace-pre-wrap rounded-control bg-surface-2 p-3">{task.description}</p>}
        {task.resultNote && <p className="rounded-control border border-line p-3"><span className="text-fg-muted">{t('kaizen.result_note')}: </span>{task.resultNote}</p>}
        {task.returnNote && task.status === 'JARAYONDA' && <p className="rounded-control bg-warning-soft p-3 text-warning"><span>{t('kaizen.return_note')}: </span>{task.returnNote}</p>}
        <div className="flex flex-wrap gap-2">
          {allowedActions(task, me).map((a) => (
            <Button key={a} size="sm" variant={a === 'approve' || a === 'start' || a === 'submit' ? 'primary' : 'secondary'} onClick={() => act(a)}>
              {t(`kaizen.act_${a}`)}
            </Button>
          ))}
          {owner && !['BAJARILDI', 'BEKOR'].includes(task.status) && (
            <Button size="sm" variant="ghost" onClick={() => onEdit(task)}>{t('kaizen.edit')}</Button>
          )}
        </div>
        <section className="space-y-2">
          <h3 className="font-semibold">{t('kaizen.comments')}</h3>
          {comments === null ? null : comments.length === 0 ? (
            <p className="text-fg-muted">{t('kaizen.no_comments')}</p>
          ) : (
            <ul className="space-y-2">
              {comments.map((c) => (
                <li key={c.id} className="rounded-control border border-line px-3 py-2">
                  <p className="text-xs text-fg-muted">{c.userName || '—'} · {formatDateTime(c.createdAt)}</p>
                  {c.text && <p className="whitespace-pre-wrap">{c.text}</p>}
                  {c.fileName && (
                    <button type="button" className="text-accent hover:underline" onClick={() => openFile(c)}>
                      📎 {c.fileName}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input value={text} placeholder={t('kaizen.comment_ph')} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
            <input ref={fileRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); e.target.value = ''; }} />
            <Button variant="secondary" leftIcon={<Paperclip className="h-4 w-4" />} onClick={() => fileRef.current?.click()} disabled={busy}>{t('kaizen.attach')}</Button>
            <Button onClick={() => send()} loading={busy} disabled={!text.trim()}>{t('kaizen.comment_send')}</Button>
          </div>
        </section>
      </div>
    </Modal>
  );
};
