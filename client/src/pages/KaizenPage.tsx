import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Lightbulb, ListChecks, Plus } from 'lucide-react';
import { Badge, Button, Card, Field, Input, LoadingBlock, Modal, PageHeader, Select, StatCard, Table, TableContainer, TableEmpty, Tabs, Tbody, Td, Textarea, Th, Thead, Tr, cn } from '../components/ui';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../utils/format';
import {
  type KTask,
  type Person,
  MANAGER_ROLES,
  TaskDetailModal,
  TaskFormModal,
  allowedActions,
  errText,
  runAction,
} from '../components/kaizen/TaskModals';

// Vazifalar (Kaizen uslubi, egasi 29.11.2026): Kanban doska, xodimlar takliflari (5 nega, PDCA), natija.
type Tab = 'board' | 'ideas' | 'stats';
const COLUMNS = ['YANGI', 'JARAYONDA', 'TEKSHIRUVDA', 'BAJARILDI'] as const;

export const KaizenPage: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const me = { id: user?.id || '', role: String(user?.role || '') };
  const manager = MANAGER_ROLES.includes(me.role);
  const [tab, setTab] = useState<Tab>('board');
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    axios.get('/api/kaizen/people').then((r) => setPeople(r.data || [])).catch(() => undefined);
  }, []);
  return (
    <div className="space-y-5">
      <PageHeader icon={<ListChecks className="h-5 w-5" />} title={t('kaizen.title')} description={t('kaizen.subtitle')} />
      <Tabs<Tab>
        items={[
          { value: 'board', label: t('kaizen.tab_board') },
          { value: 'ideas', label: t('kaizen.tab_ideas') },
          { value: 'stats', label: t('kaizen.tab_stats') },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'board' && <Board me={me} manager={manager} people={people} />}
      {tab === 'ideas' && <Ideas me={me} manager={manager} people={people} />}
      {tab === 'stats' && <Stats />}
    </div>
  );
};

// ─────────────── Doska ───────────────
const Board: React.FC<{ me: { id: string; role: string }; manager: boolean; people: Person[] }> = ({ me, manager, people }) => {
  const { t } = useTranslation();
  const [scope, setScope] = useState(manager ? 'all' : 'mine');
  const [tasks, setTasks] = useState<KTask[] | null>(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState<{ task: KTask | null } | null>(null);
  const [open, setOpen] = useState<KTask | null>(null);
  const load = useCallback(() => {
    axios.get('/api/kaizen/tasks', { params: { scope } }).then((r) => setTasks(r.data || [])).catch(() => setTasks([]));
  }, [scope]);
  useEffect(load, [load]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (tasks || []).filter((x) => x.status !== 'BEKOR' && (!s || [x.title, x.assignee?.fullName, x.assigneeName, x.deal ? '#' + x.deal.dealNumber : ''].join(' ').toLowerCase().includes(s)));
  }, [tasks, q]);
  const act = async (task: KTask, a: any) => {
    if (await runAction(task, a, t)) load();
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={scope} onChange={(e) => setScope(e.target.value)} className="w-48">
          <option value="mine">{t('kaizen.scope_mine')}</option>
          <option value="given">{t('kaizen.scope_given')}</option>
          {manager && <option value="all">{t('kaizen.scope_all')}</option>}
        </Select>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('kaizen.search')} className="w-64" />
        <Button className="ml-auto" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setForm({ task: null })}>
          {t('kaizen.new_task')}
        </Button>
      </div>
      {tasks === null ? (
        <LoadingBlock />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const list = filtered.filter((x) => x.status === col);
            return (
              <section key={col} className="flex min-h-[8rem] flex-col gap-2 rounded-control bg-surface-2/70 p-2">
                <h3 className="flex items-center justify-between px-1 text-sm font-semibold text-fg">
                  {t(`kaizen.col_${col}`)} <Badge size="sm">{list.length}</Badge>
                </h3>
                {list.length === 0 && <p className="px-1 text-xs text-fg-muted">{t('kaizen.empty_col')}</p>}
                {list.map((x) => (
                  <Card
                    key={x.id}
                    padding="sm"
                    className={cn('cursor-pointer space-y-1.5 text-sm hover:border-accent', x.overdue && 'border-danger')}
                    onClick={() => setOpen(x)}
                  >
                    <p className="font-medium text-fg">{x.title}</p>
                    <div className="flex flex-wrap gap-1">
                      {x.priority === 'YUQORI' && <Badge tone="danger" size="sm">{t('kaizen.prio_YUQORI')}</Badge>}
                      {x.recurrence !== 'NONE' && <Badge tone="info" size="sm">{t(`kaizen.rec_${x.recurrence}`)}</Badge>}
                      {x.deal && <Badge tone="info" size="sm">#{x.deal.dealNumber}</Badge>}
                      {x.idea && <Badge tone="violet" size="sm">{t('kaizen.from_idea', { n: x.idea.number })}</Badge>}
                      {x.commentCount > 0 && <Badge size="sm">💬 {x.commentCount}</Badge>}
                    </div>
                    <p className="text-xs text-fg-muted">
                      {x.assignee?.fullName || x.assigneeName || '—'} ·{' '}
                      <span className={cn(x.overdue && 'font-semibold text-danger')}>{x.dueDate ? formatDate(x.dueDate) : t('kaizen.no_due')}</span>
                    </p>
                    <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
                      {allowedActions(x, me)
                        .filter((a) => a !== 'cancel' && a !== 'reopen')
                        .map((a) => (
                          <Button key={a} size="sm" variant={a === 'return' ? 'secondary' : 'primary'} onClick={() => act(x, a)}>
                            {t(`kaizen.act_${a}`)}
                          </Button>
                        ))}
                    </div>
                  </Card>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {form && <TaskFormModal task={form.task} people={people} me={me} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
      {open && (
        <TaskDetailModal
          task={open}
          me={me}
          onClose={() => setOpen(null)}
          onChanged={load}
          onEdit={(x) => { setOpen(null); setForm({ task: x }); }}
        />
      )}
    </div>
  );
};

// ─────────────── Takliflar ───────────────
interface Idea {
  id: string;
  number: number;
  title: string;
  problem: string;
  proposal: string | null;
  whys: string[] | null;
  rootCause: string | null;
  stage: string;
  authorId: string | null;
  authorName: string | null;
  reviewerName: string | null;
  reviewNote: string | null;
  result: string | null;
  createdAt: string;
  tasks: { id: string; title: string; status: string; assignee: { fullName: string } | null }[];
}
const STAGE_TONE: Record<string, any> = { TAKLIF: 'neutral', QABUL: 'info', BAJARILMOQDA: 'warning', TEKSHIRUV: 'violet', JORIY: 'success', RAD: 'danger' };

const Ideas: React.FC<{ me: { id: string; role: string }; manager: boolean; people: Person[] }> = ({ manager, people }) => {
  const { t } = useTranslation();
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [form, setForm] = useState(false);
  const [accept, setAccept] = useState<Idea | null>(null);
  const load = () => axios.get('/api/kaizen/ideas').then((r) => setIdeas(r.data || [])).catch(() => setIdeas([]));
  useEffect(() => {
    void load();
  }, []);
  const post = async (url: string, body: any) => {
    try {
      await axios.post(url, body);
      await load();
    } catch (e) {
      alert(errText(e, t('common.error')));
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="max-w-2xl text-sm text-fg-secondary">{t('kaizen.ideas_hint')}</p>
        <Button className="ml-auto" leftIcon={<Lightbulb className="h-4 w-4" />} onClick={() => setForm(true)}>
          {t('kaizen.new_idea')}
        </Button>
      </div>
      {ideas === null ? (
        <LoadingBlock />
      ) : ideas.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('kaizen.no_ideas')}</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {ideas.map((i) => (
            <Card key={i.id} className="space-y-2 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="font-semibold text-fg">№{i.number}. {i.title}</p>
                <Badge tone={STAGE_TONE[i.stage]}>{t(`kaizen.stage_${i.stage}`)}</Badge>
              </div>
              <p className="text-xs text-fg-muted">{t('kaizen.idea_by', { name: i.authorName || '—' })} · {formatDate(i.createdAt)}</p>
              <p className="whitespace-pre-wrap">{i.problem}</p>
              {!!i.whys?.length && (
                <ol className="list-decimal space-y-0.5 pl-5 text-fg-secondary">
                  {i.whys.map((w, k) => <li key={k}>{w}</li>)}
                </ol>
              )}
              {i.rootCause && <p><span className="text-fg-muted">{t('kaizen.i_root')}: </span>{i.rootCause}</p>}
              {i.proposal && <p><span className="text-fg-muted">{t('kaizen.i_proposal')}: </span>{i.proposal}</p>}
              {i.reviewNote && <p className="text-fg-secondary">💬 {i.reviewNote}{i.reviewerName ? ` — ${i.reviewerName}` : ''}</p>}
              {i.result && <p className="rounded-control bg-success-soft p-2 text-success">{t('kaizen.i_result')}: {i.result}</p>}
              {i.tasks.length > 0 && (
                <p className="text-xs text-fg-muted">
                  {t('kaizen.idea_tasks')}: {i.tasks.map((x) => `${x.title} (${x.assignee?.fullName || '—'}, ${x.status === 'BEKOR' ? t('kaizen.status_BEKOR') : t(`kaizen.col_${x.status}`)})`).join('; ')}
                </p>
              )}
              {manager && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {['TAKLIF', 'RAD'].includes(i.stage) && <Button size="sm" onClick={() => setAccept(i)}>{t('kaizen.idea_accept')}</Button>}
                  {i.stage === 'TAKLIF' && (
                    <Button size="sm" variant="secondary" onClick={() => { const n = window.prompt(t('kaizen.idea_reject_prompt')); if (n?.trim()) void post(`/api/kaizen/ideas/${i.id}/reject`, { note: n }); }}>
                      {t('kaizen.idea_reject')}
                    </Button>
                  )}
                  {['TEKSHIRUV', 'BAJARILMOQDA', 'QABUL'].includes(i.stage) && (
                    <Button size="sm" variant="secondary" onClick={() => { const r = window.prompt(t('kaizen.idea_done_prompt')); if (r?.trim()) void post(`/api/kaizen/ideas/${i.id}/stage`, { stage: 'JORIY', result: r }); }}>
                      {t('kaizen.idea_done')}
                    </Button>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      {form && <IdeaForm onClose={() => setForm(false)} onSaved={() => { setForm(false); void load(); }} />}
      {accept && <AcceptIdea idea={accept} people={people} onClose={() => setAccept(null)} onSaved={() => { setAccept(null); void load(); }} />}
    </div>
  );
};

const IdeaForm: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const { t } = useTranslation();
  const [f, setF] = useState({ title: '', problem: '', whys: ['', '', '', '', ''], rootCause: '', proposal: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await axios.post('/api/kaizen/ideas', f);
      onSaved();
    } catch (e) {
      alert(errText(e, t('common.error')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="lg" title={t('kaizen.new_idea')} footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button onClick={save} loading={busy} disabled={!f.title.trim() || !f.problem.trim()}>{t('common.save')}</Button></>}>
      <div className="space-y-3">
        <Field label={t('kaizen.i_title')} required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus /></Field>
        <Field label={t('kaizen.i_problem')} required><Textarea rows={3} value={f.problem} onChange={(e) => setF({ ...f, problem: e.target.value })} /></Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-fg">{t('kaizen.i_whys')}</legend>
          {f.whys.map((w, k) => (
            <Input key={k} value={w} placeholder={t('kaizen.i_why_n', { n: k + 1 })} onChange={(e) => setF({ ...f, whys: f.whys.map((x, j) => (j === k ? e.target.value : x)) })} />
          ))}
        </fieldset>
        <Field label={t('kaizen.i_root')}><Input value={f.rootCause} onChange={(e) => setF({ ...f, rootCause: e.target.value })} /></Field>
        <Field label={t('kaizen.i_proposal')}><Textarea rows={2} value={f.proposal} onChange={(e) => setF({ ...f, proposal: e.target.value })} /></Field>
      </div>
    </Modal>
  );
};

const AcceptIdea: React.FC<{ idea: Idea; people: Person[]; onClose: () => void; onSaved: () => void }> = ({ idea, people, onClose, onSaved }) => {
  const { t } = useTranslation();
  const [f, setF] = useState({ title: idea.title, assigneeId: '', dueDate: '', note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await axios.post(`/api/kaizen/ideas/${idea.id}/accept`, f);
      onSaved();
    } catch (e) {
      alert(errText(e, t('common.error')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('kaizen.idea_accept')} footer={<><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button onClick={save} loading={busy}>{t('common.save')}</Button></>}>
      <div className="space-y-3">
        <Field label={t('kaizen.f_title')}><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('kaizen.f_assignee')}>
            <Select value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
              <option value="">—</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
            </Select>
          </Field>
          <Field label={t('kaizen.f_due')}><Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
        </div>
        <Field label="💬"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
};

// ─────────────── Natija ───────────────
const Stats: React.FC = () => {
  const { t } = useTranslation();
  const today = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    setData(null);
    axios.get('/api/kaizen/stats', { params: { from, to } }).then((r) => setData(r.data)).catch(() => setData({ totals: null, people: [] }));
  }, [from, to]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-fg-secondary">{t('kaizen.st_period')}</span>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        <span>—</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
      </div>
      {!data ? (
        <LoadingBlock />
      ) : (
        <>
          {data.totals && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard title={t('kaizen.st_tasks')} value={data.totals.tasks.total} hint={`${t('kaizen.st_done')}: ${data.totals.tasks.done}`} />
              <StatCard title={t('kaizen.st_overdue')} value={data.totals.tasks.overdue} tone={data.totals.tasks.overdue ? 'danger' : 'neutral'} />
              <StatCard title={t('kaizen.st_ideas')} value={data.totals.ideas.submitted} hint={`${t('kaizen.st_accepted')}: ${data.totals.ideas.accepted}`} />
              <StatCard title={t('kaizen.st_implemented')} value={data.totals.ideas.implemented} tone="success" />
            </div>
          )}
          <TableContainer>
            <Table>
              <Thead>
                <Tr>
                  <Th>{t('kaizen.st_person')}</Th>
                  <Th align="right">{t('kaizen.st_tasks')}</Th>
                  <Th align="right">{t('kaizen.st_done')}</Th>
                  <Th align="right">{t('kaizen.st_review')}</Th>
                  <Th align="right">{t('kaizen.st_overdue')}</Th>
                  <Th align="right">{t('kaizen.st_ontime')}</Th>
                  <Th align="right">{t('kaizen.st_ideas')}</Th>
                  <Th align="right">{t('kaizen.st_implemented')}</Th>
                </Tr>
              </Thead>
              <Tbody>
                {data.people.length === 0 && <TableEmpty colSpan={8} title={t('kaizen.st_empty')} />}
                {data.people.map((p: any) => (
                  <Tr key={p.userId}>
                    <Td>{p.fullName}</Td>
                    <Td align="right" numeric>{p.tasks.total}</Td>
                    <Td align="right" numeric>{p.tasks.done}</Td>
                    <Td align="right" numeric>{p.tasks.review}</Td>
                    <Td align="right" numeric className={cn(p.tasks.overdue > 0 && 'font-semibold text-danger')}>{p.tasks.overdue}</Td>
                    <Td align="right" numeric>{p.tasks.done ? `${p.tasks.onTimePct}%` : '—'}</Td>
                    <Td align="right" numeric>{p.ideas.submitted}</Td>
                    <Td align="right" numeric>{p.ideas.implemented}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </TableContainer>
        </>
      )}
    </div>
  );
};
