import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { ListChecks, Plus } from 'lucide-react';
import { Button, LoadingBlock, PageHeader, Tabs } from '../components/ui';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { CLOSED, type KTask, MANAGER_ROLES, type Person, TaskDetailModal, TaskFormModal, type TaskLinks, seesAll, useTaskActions } from '../components/kaizen/TaskModals';
import { GivenTasks, Kanban, MyTasks } from '../components/kaizen/TaskViews';
import { TeamStats } from '../components/kaizen/TeamStats';
import { Templates } from '../components/kaizen/Templates';
import { Ideas } from '../components/kaizen/Ideas';

// Vazifalar (TZ 1-bosqich, 3-bo'lim; Kaizen takliflari — egasi, 29.11.2026):
// Mening vazifalarim · Men bergan · Kanban · Xodimlar natijasi · Takliflar · Shablonlar (admin).
type Tab = 'my' | 'given' | 'board' | 'team' | 'ideas' | 'templates';

export const KaizenPage: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const me = useMemo(() => ({ id: user?.id || '', role: String(user?.role || '') }), [user?.id, user?.role]);
  const ideaManager = MANAGER_ROLES.includes(me.role);
  const [tab, setTab] = useState<Tab>('my');
  const [people, setPeople] = useState<Person[]>([]);
  const [links, setLinks] = useState<TaskLinks>({ stores: [], employees: [] });
  const [tasks, setTasks] = useState<KTask[] | null>(null);
  const [form, setForm] = useState<{ task: KTask | null } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    axios.get('/api/kaizen/people').then((r) => setPeople(r.data || [])).catch(() => undefined);
    axios.get('/api/kaizen/links').then((r) => setLinks({ stores: r.data?.stores || [], employees: r.data?.employees || [] })).catch(() => undefined);
  }, []);
  const load = useCallback(() => {
    axios.get('/api/kaizen/tasks', { params: { scope: 'all' } }).then((r) => setTasks(r.data || [])).catch(() => setTasks((prev) => prev || []));
  }, []);
  useEffect(load, [load]);
  const { run, modal, banner } = useTaskActions(load);

  const list = tasks || [];
  const open = openId ? list.find((x) => x.id === openId) || null : null;
  const counts = useMemo(() => {
    const mine = list.filter((x) => x.assigneeId === me.id && !CLOSED.includes(x.status) && x.status !== 'TEKSHIRUVDA').length;
    const waiting = list.filter((x) => (x.status === 'TEKSHIRUVDA' && x.actions.includes('approve')) || x.canDecideDue).length;
    return { mine, waiting };
  }, [list, me.id]);
  const taskTab = tab === 'my' || tab === 'given' || tab === 'board';
  const view = { tasks: list, me, run, onOpen: (x: KTask) => setOpenId(x.id) };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<ListChecks className="h-5 w-5" />}
        title={t('kaizen.title')}
        description={t('kaizen.subtitle')}
        actions={
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setForm({ task: null })}>
            {t('kaizen.new_task')}
          </Button>
        }
      />
      <Tabs<Tab>
        items={[
          { value: 'my', label: t('kaizen.tab_my'), count: counts.mine || undefined },
          { value: 'given', label: t('kaizen.tab_given'), count: counts.waiting || undefined },
          { value: 'board', label: t('kaizen.tab_board') },
          { value: 'team', label: t(seesAll(me.role) ? 'kaizen.tab_team' : 'kaizen.tab_stats') },
          { value: 'ideas', label: t('kaizen.tab_ideas') },
          ...(me.role === 'ADMIN' ? [{ value: 'templates' as const, label: t('kaizen.tab_templates') }] : []),
        ]}
        value={tab}
        onChange={setTab}
      />
      {taskTab && banner}
      {taskTab && tasks === null && <LoadingBlock />}
      {tab === 'my' && tasks !== null && <MyTasks {...view} />}
      {tab === 'given' && tasks !== null && <GivenTasks {...view} />}
      {tab === 'board' && tasks !== null && <Kanban {...view} people={people} />}
      {tab === 'team' && <TeamStats people={people} />}
      {tab === 'ideas' && <Ideas manager={ideaManager} people={people} />}
      {tab === 'templates' && me.role === 'ADMIN' && <Templates people={people} />}

      {form && (
        <TaskFormModal
          task={form.task}
          people={people}
          links={links}
          me={me}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            load();
          }}
        />
      )}
      {open && (
        <TaskDetailModal
          task={open}
          run={run}
          onClose={() => setOpenId(null)}
          onChanged={load}
          onEdit={(x) => {
            setOpenId(null);
            setForm({ task: x });
          }}
        />
      )}
      {modal}
    </div>
  );
};
