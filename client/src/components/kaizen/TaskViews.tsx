import React, { useMemo, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { Badge, Card, EmptyState, Input, Select, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, cn } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatDateTime, toYmdTashkent, todayYmd } from '../../utils/format';
import { ActionButtons, CLOSED, type KTask, type Me, PRIORITIES, type Person, STATUS_TONE, TaskBadges, type TaskAction } from './TaskModals';

// Vazifalar ko'rinishlari (TZ 3.7): "Mening vazifalarim", "Men bergan vazifalar", Kanban.
interface ViewProps {
  tasks: KTask[];
  me: Me;
  run: (t: KTask, a: TaskAction) => void;
  onOpen: (t: KTask) => void;
}

const PRIORITY_ORDER: Record<string, number> = { SHOSHILINCH: 0, YUQORI: 1, ORTA: 2, PAST: 2 };
const byDue = (a: KTask, b: KTask) =>
  (a.dueDate ? new Date(a.dueDate).getTime() : Infinity) - (b.dueDate ? new Date(b.dueDate).getTime() : Infinity) ||
  (PRIORITY_ORDER[a.priority] ?? 2) - (PRIORITY_ORDER[b.priority] ?? 2);

/** Vazifa kartochkasi (ro'yxat va Kanban uchun) */
export const TaskCard: React.FC<{
  task: KTask;
  run: (t: KTask, a: TaskAction) => void;
  onOpen: (t: KTask) => void;
  showStatus?: boolean;
  showGiver?: boolean;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent, t: KTask) => void;
  onDragEnd?: () => void;
}> = ({ task, run, onOpen, showStatus, showGiver, draggable, onDragStart, onDragEnd }) => {
  const { t } = useTranslation();
  return (
    <Card
      padding="sm"
      draggable={draggable}
      onDragStart={draggable && onDragStart ? (e) => onDragStart(e, task) : undefined}
      onDragEnd={onDragEnd}
      className={cn(
        'cursor-pointer space-y-1.5 text-sm transition-colors hover:border-accent',
        task.overdue && 'border-danger',
        task.kind === 'REQUEST' && !task.overdue && 'border-violet',
        draggable && 'active:cursor-grabbing'
      )}
      onClick={() => onOpen(task)}
    >
      <p className="font-medium text-fg">{task.title}</p>
      <div className="flex flex-wrap gap-1">
        <TaskBadges task={task} showStatus={showStatus} />
        {task.commentCount > 0 && <Badge size="sm" icon={<MessageSquare className="h-3 w-3" />}>{task.commentCount}</Badge>}
      </div>
      <p className="text-xs text-fg-muted">
        {showGiver ? `${t(task.kind === 'REQUEST' ? 'kaizen.sent_by' : 'kaizen.giver')}: ${task.createdByName || t('kaizen.auto')}` : task.assignee?.fullName || task.assigneeName || '—'} ·{' '}
        <span className={cn(task.overdue && 'font-semibold text-danger')}>{task.dueDate ? formatDateTime(task.dueDate) : t('kaizen.no_due')}</span>
      </p>
      <ActionButtons task={task} run={run} compact />
    </Card>
  );
};

// ─────────────── Mening vazifalarim: Bugun / Muddati o'tgan / Kelgusi / Tekshiruvda ───────────────
export const MyTasks: React.FC<ViewProps> = ({ tasks, me, run, onOpen }) => {
  const { t } = useTranslation();
  const groups = useMemo(() => {
    const mine = tasks.filter((x) => x.assigneeId === me.id && !CLOSED.includes(x.status)).sort(byDue);
    const today = todayYmd();
    const review = mine.filter((x) => x.status === 'TEKSHIRUVDA');
    const work = mine.filter((x) => x.status !== 'TEKSHIRUVDA');
    const overdue = work.filter((x) => x.overdue);
    const todays = work.filter((x) => !x.overdue && x.dueDate && toYmdTashkent(x.dueDate) === today);
    const later = work.filter((x) => !x.overdue && !(x.dueDate && toYmdTashkent(x.dueDate) === today));
    return [
      { key: 'overdue', list: overdue, tone: 'danger' as const },
      { key: 'today', list: todays, tone: 'brand' as const },
      { key: 'later', list: later, tone: 'neutral' as const },
      { key: 'review', list: review, tone: 'violet' as const },
    ];
  }, [tasks, me.id]);
  if (groups.every((g) => g.list.length === 0)) return <EmptyState title={t('kaizen.my_empty')} description={t('kaizen.my_empty_hint')} />;
  return (
    <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
      {groups.map((g) => (
        <section key={g.key} className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
            {t(`kaizen.grp_${g.key}`)} <Badge size="sm" tone={g.list.length ? g.tone : 'neutral'}>{g.list.length}</Badge>
          </h3>
          {g.list.length === 0 && <p className="text-xs text-fg-muted">{t('kaizen.empty_col')}</p>}
          {g.list.map((x) => <TaskCard key={x.id} task={x} run={run} onOpen={onOpen} showStatus showGiver />)}
        </section>
      ))}
    </div>
  );
};

// ─────────────── Men bergan vazifalar ───────────────
export const GivenTasks: React.FC<ViewProps> = ({ tasks, me, run, onOpen }) => {
  const { t } = useTranslation();
  const [showClosed, setShowClosed] = useState(false);
  const given = useMemo(() => tasks.filter((x) => x.createdById === me.id && x.assigneeId !== me.id), [tasks, me.id]);
  // Mendan harakat kutayotganlar: tekshirish kerak yoki muddat taklifi bor (boshqalar bergan, menga o'tgan tekshiruv ham)
  const waiting = useMemo(
    () => tasks.filter((x) => (x.status === 'TEKSHIRUVDA' && x.actions.includes('approve')) || x.canDecideDue).sort(byDue),
    [tasks]
  );
  const waitingIds = new Set(waiting.map((x) => x.id));
  const open = given.filter((x) => !CLOSED.includes(x.status) && !waitingIds.has(x.id)).sort(byDue);
  const closed = given.filter((x) => CLOSED.includes(x.status)).sort((a, b) => (b.completedAt || b.createdAt).localeCompare(a.completedAt || a.createdAt));
  const rows = showClosed ? [...open, ...closed] : open;
  return (
    <div className="space-y-5">
      {waiting.length > 0 && (
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-fg">
            {t('kaizen.grp_waiting')} <Badge size="sm" tone="violet">{waiting.length}</Badge>
          </h3>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {waiting.map((x) => <TaskCard key={x.id} task={x} run={run} onOpen={onOpen} showStatus />)}
          </div>
        </section>
      )}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold text-fg">{t('kaizen.grp_given')}</h3>
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-fg-secondary">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
            {t('kaizen.show_closed', { n: closed.length })}
          </label>
        </div>
        <TableContainer>
          <Table>
            <Thead>
              <Tr>
                <Th>{t('kaizen.f_title')}</Th>
                <Th>{t('kaizen.f_assignee')}</Th>
                <Th>{t('kaizen.status')}</Th>
                <Th>{t('kaizen.f_due')}</Th>
                <Th>{t('kaizen.f_priority')}</Th>
              </Tr>
            </Thead>
            <Tbody>
              {rows.length === 0 && <TableEmpty colSpan={5} title={t('kaizen.given_empty')} />}
              {rows.map((x) => (
                <Tr key={x.id} className="cursor-pointer" onClick={() => onOpen(x)}>
                  <Td>
                    <span className="font-medium text-fg">{x.title}</span>
                    {x.kind === 'REQUEST' && <Badge className="ml-2" tone="violet" size="sm">{t('kaizen.kind_REQUEST')}</Badge>}
                  </Td>
                  <Td>{x.assignee?.fullName || x.assigneeName || '—'}</Td>
                  <Td>
                    <Badge tone={STATUS_TONE[x.status] || 'neutral'} size="sm">{t(`kaizen.status_${x.status}`)}</Badge>
                    {x.overdue && <Badge className="ml-1" tone="danger" variant="solid" size="sm">{t('kaizen.overdue')}</Badge>}
                    {!x.overdue && !!x.lateHours && <Badge className="ml-1" tone="danger" size="sm">{t('kaizen.late_h', { h: x.lateHours })}</Badge>}
                  </Td>
                  <Td numeric className={cn(x.overdue && 'font-semibold text-danger')}>{x.dueDate ? formatDateTime(x.dueDate) : '—'}</Td>
                  <Td>{t(`kaizen.prio_${x.priority}`)}</Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </TableContainer>
      </section>
    </div>
  );
};

// ─────────────── Kanban: holat bo'yicha, sudrab ko'chirish (faqat ruxsat etilgan o'tishlar) ───────────────
const COLUMNS = ['YANGI', 'QABUL', 'JARAYONDA', 'TEKSHIRUVDA', 'BAJARILDI'] as const;
type Column = (typeof COLUMNS)[number];
const DONE_LIMIT = 30;
/** Qaytarilgan vazifa "Jarayonda" ustunida (belgi bilan) turadi */
const columnOf = (status: string): Column | null => (status === 'QAYTARILDI' ? 'JARAYONDA' : (COLUMNS as readonly string[]).includes(status) ? (status as Column) : null);
/** Ustunga ko'chirish qaysi amalga to'g'ri keladi. Ruxsatni server hal qiladi. */
function actionForDrop(task: KTask, col: Column): TaskAction | null {
  if (columnOf(task.status) === col) return null;
  switch (col) {
    case 'YANGI':
      return 'reopen';
    case 'QABUL':
      return 'accept';
    case 'JARAYONDA':
      return task.status === 'TEKSHIRUVDA' ? 'return' : 'start';
    case 'TEKSHIRUVDA':
      return 'submit';
    case 'BAJARILDI':
      return 'approve';
  }
}

export const Kanban: React.FC<ViewProps & { people: Person[] }> = ({ tasks, me, run, onOpen, people }) => {
  const { t } = useTranslation();
  const [scope, setScope] = useState<'all' | 'mine' | 'given'>('all');
  const [person, setPerson] = useState('');
  const [priority, setPriority] = useState('');
  const [q, setQ] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Column | null>(null);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return tasks.filter(
      (x) =>
        (scope === 'all' || (scope === 'mine' ? x.assigneeId === me.id : x.createdById === me.id)) &&
        (!person || x.assigneeId === person) &&
        (!priority || x.priority === priority || (priority === 'ORTA' && x.priority === 'PAST')) &&
        (!s || [x.title, x.assignee?.fullName, x.assigneeName, x.createdByName, x.deal ? '#' + x.deal.dealNumber : ''].join(' ').toLowerCase().includes(s))
    );
  }, [tasks, scope, person, priority, q, me.id]);
  const assignees = useMemo(() => {
    const ids = new Set(tasks.map((x) => x.assigneeId));
    return people.filter((p) => ids.has(p.id));
  }, [tasks, people]);
  const drop = (col: Column) => {
    const task = tasks.find((x) => x.id === dragId);
    setDragId(null);
    setOver(null);
    if (!task) return;
    const action = actionForDrop(task, col);
    if (action) run(task, action);
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="w-44">
          <option value="all">{t('kaizen.scope_all')}</option>
          <option value="mine">{t('kaizen.scope_mine')}</option>
          <option value="given">{t('kaizen.scope_given')}</option>
        </Select>
        {assignees.length > 1 && (
          <Select value={person} onChange={(e) => setPerson(e.target.value)} className="w-48">
            <option value="">{t('kaizen.flt_person')}</option>
            {assignees.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
          </Select>
        )}
        <Select value={priority} onChange={(e) => setPriority(e.target.value)} className="w-40">
          <option value="">{t('kaizen.flt_priority')}</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{t(`kaizen.prio_${p}`)}</option>)}
        </Select>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('kaizen.search')} className="w-56" />
      </div>
      <p className="text-xs text-fg-muted">{t('kaizen.drag_hint')}</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {COLUMNS.map((col) => {
          let list = filtered.filter((x) => columnOf(x.status) === col);
          list = col === 'BAJARILDI' ? list.sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || '')) : list.sort(byDue);
          const shown = col === 'BAJARILDI' ? list.slice(0, DONE_LIMIT) : list;
          return (
            <section
              key={col}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (over !== col) setOver(col);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === col ? null : o));
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop(col);
              }}
              className={cn(
                'flex min-h-[10rem] flex-col gap-2 rounded-card border border-transparent bg-surface-2/70 p-2 transition-colors',
                over === col && 'border-accent bg-brand-soft'
              )}
            >
              <h3 className="flex items-center justify-between px-1 text-sm font-semibold text-fg">
                {t(`kaizen.status_${col}`)} <Badge size="sm" tone={STATUS_TONE[col]}>{list.length}</Badge>
              </h3>
              {list.length === 0 && <p className="px-1 text-xs text-fg-muted">{t('kaizen.empty_col')}</p>}
              {shown.map((x) => (
                <div key={x.id} className={cn(dragId === x.id && 'opacity-50')}>
                  <TaskCard
                    task={x}
                    run={run}
                    onOpen={onOpen}
                    draggable
                    onDragStart={(e, task) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', task.id);
                      setDragId(task.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOver(null);
                    }}
                  />
                </div>
              ))}
              {shown.length < list.length && <p className="px-1 text-xs text-fg-muted">{t('kaizen.more_done', { n: list.length - shown.length })}</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
};
