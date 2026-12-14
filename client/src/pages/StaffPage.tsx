import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Network, Plus, Pencil, UserRound, Sparkles } from 'lucide-react';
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
  SegmentedControl,
  Select,
  Table,
  TableContainer,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  cn,
  type Tone,
} from '../components/ui';
import { formatDate, formatMoney, toYmdTashkent } from '../utils/format';

interface Employee {
  id: string;
  fullName: string;
  phone: string | null;
  telegram: string | null;
  position: string;
  department: string;
  managerId: string | null;
  userId: string | null;
  username: string | null;
  role: string | null;
  weeklyDayOff: number | null;
  workStart: string | null;
  workEnd: string | null;
  hireDate: string;
  status: string;
  isActive: boolean;
  level?: string | null;
  baseSalary?: number;
}

interface UserOption {
  id: string;
  username: string;
  fullName: string;
  role: string;
}

const STATUS_TONE: Record<string, Tone> = { SINOVDA: 'warning', ISHLAYDI: 'success', BOSHAGAN: 'neutral' };
const EMPTY_FORM = {
  fullName: '', phone: '', telegram: '', position: '', department: 'Asosiy', managerId: '', weeklyDayOff: '', workStart: '', workEnd: '', hireDate: '',
  status: 'ISHLAYDI', userId: '', level: '', baseSalary: '', reason: '',
};

/** Xodimlar: tuzilma daraxti (kim kimga bo'ysunadi) va ma'lumotnoma. Tahrir — admin va HR; oklad/daraja — faqat admin. */
export const StaffPage: React.FC = () => {
  const { t } = useTranslation();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [viewMode, setViewMode] = useState<'tree' | 'list'>('tree');
  const [users, setUsers] = useState<UserOption[]>([]);
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await axios.get('/api/staff');
      setEmployees(res.data.employees || []);
      setCanEdit(!!res.data.canEdit);
      setIsAdmin(!!res.data.isAdmin);
      if (res.data.canEdit) {
        axios
          .get('/api/staff/users')
          .then((r) => setUsers(r.data || []))
          .catch(() => undefined);
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || t('staff.error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const byId = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const children = useMemo(() => {
    const map = new Map<string, Employee[]>();
    for (const e of employees) {
      // Rahbari ko'rinmaydigan (yoki yo'q) xodim daraxtning yuqorisida turadi
      const key = e.managerId && byId.has(e.managerId) ? e.managerId : '';
      map.set(key, [...(map.get(key) || []), e]);
    }
    return map;
  }, [employees, byId]);

  const openNew = () => {
    setForm(EMPTY_FORM);
    setFormError('');
    setEditing('new');
  };
  const openEdit = (e: Employee) => {
    setForm({
      fullName: e.fullName,
      phone: e.phone || '',
      telegram: e.telegram || '',
      position: e.position,
      department: e.department || 'Asosiy',
      managerId: e.managerId || '',
      weeklyDayOff: e.weeklyDayOff ? String(e.weeklyDayOff) : '',
      workStart: e.workStart || '',
      workEnd: e.workEnd || '',
      hireDate: toYmdTashkent(e.hireDate),
      status: e.status,
      userId: e.userId || '',
      level: e.level || '',
      baseSalary: e.baseSalary ? String(e.baseSalary) : '',
      reason: '',
    });
    setFormError('');
    setEditing(e);
  };

  const save = async () => {
    setSaving(true);
    setFormError('');
    try {
      const body: Record<string, unknown> = { ...form };
      if (!isAdmin) {
        delete body.level;
        delete body.baseSalary;
      }
      if (editing === 'new') await axios.post('/api/staff', body);
      else if (editing) await axios.put(`/api/staff/${editing.id}`, body);
      setEditing(null);
      setNotice(t('staff.saved'));
      await load();
    } catch (e: any) {
      setFormError(e?.response?.data?.error || t('staff.error'));
    } finally {
      setSaving(false);
    }
  };

  const seed = async () => {
    if (!window.confirm(t('staff.seed_confirm'))) return;
    try {
      const res = await axios.post('/api/staff/seed');
      setNotice(t('staff.seed_done', { count: res.data.created }));
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || t('staff.error'));
    }
  };

  const set = (k: keyof typeof EMPTY_FORM) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  // Daraxt tuguni: kartochka + bo'ysunuvchilar (chapdan chiziq bilan)
  const Node: React.FC<{ e: Employee; depth: number }> = ({ e, depth }) => {
    const kids = children.get(e.id) || [];
    return (
      <li>
        <div
          className={cn(
            'flex items-center gap-3 rounded-card border border-line bg-surface px-3.5 py-2.5 shadow-raised',
            !e.isActive && 'opacity-60'
          )}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-accent">
            <UserRound className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-fg">{e.fullName}</p>
            <p className="truncate text-xs text-fg-muted">
              {e.position}
              {kids.length > 0 && ` · ${t('staff.reports', { count: kids.length })}`}
            </p>
          </div>
          <div className="hidden shrink-0 items-center gap-2 sm:flex">
            {e.username ? <Badge tone="info">{e.username}</Badge> : <Badge tone="neutral">{t('staff.no_login')}</Badge>}
            <Badge tone={STATUS_TONE[e.status] || 'neutral'} dot>
              {t(`staff.status.${e.status}`, e.status)}
            </Badge>
          </div>
          {canEdit && (
            <Button variant="ghost" size="icon" aria-label={t('staff.edit_title')} onClick={() => openEdit(e)}>
              <Pencil className="h-4 w-4" />
            </Button>
          )}
        </div>
        {kids.length > 0 && (
          <ul className="ml-5 mt-2 space-y-2 border-l-2 border-line pl-4 sm:ml-8">
            {kids.map((k) => (
              <Node key={k.id} e={k} depth={depth + 1} />
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div>
      <PageHeader
        icon={<Network />}
        title={t('title.staff')}
        description={t('staff.subtitle')}
        actions={
          <>
            <SegmentedControl
              size="sm"
              items={[
                { value: 'tree', label: t('staff.view_tree') },
                { value: 'list', label: t('staff.view_list') },
              ]}
              value={viewMode}
              onChange={setViewMode}
            />
            {isAdmin && (
              <Button variant="secondary" leftIcon={<Sparkles className="h-4 w-4" />} onClick={seed}>
                {t('staff.seed')}
              </Button>
            )}
            {canEdit && (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={openNew}>
                {t('staff.add')}
              </Button>
            )}
          </>
        }
      />

      {notice && <p className="mb-3 rounded-control bg-success-soft px-4 py-2.5 text-sm font-medium text-success">{notice}</p>}
      {error && (
        <p role="alert" className="mb-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {error}
        </p>
      )}

      {loading ? (
        <LoadingBlock />
      ) : employees.length === 0 ? (
        <Card>
          <EmptyState title={t('staff.empty')} icon={<Network />} />
        </Card>
      ) : viewMode === 'tree' ? (
        <ul className="max-w-4xl space-y-2">
          {(children.get('') || []).map((e) => (
            <Node key={e.id} e={e} depth={0} />
          ))}
        </ul>
      ) : (
        <Card padding="none">
          <TableContainer bare>
            <Table>
              <Thead>
                <Tr>
                  <Th>{t('staff.f_name')}</Th>
                  <Th>{t('staff.f_position')}</Th>
                  <Th>{t('staff.f_manager')}</Th>
                  <Th>{t('staff.f_phone')}</Th>
                  <Th>{t('staff.f_dayoff')}</Th>
                  <Th>{t('staff.f_hours')}</Th>
                  <Th>{t('staff.f_hire')}</Th>
                  <Th>{t('staff.f_login')}</Th>
                  <Th>{t('staff.f_status')}</Th>
                  {isAdmin && <Th>{t('staff.f_level')}</Th>}
                  {isAdmin && <Th align="right">{t('staff.f_salary')}</Th>}
                  {canEdit && <Th />}
                </Tr>
              </Thead>
              <Tbody>
                {employees.map((e) => (
                  <Tr key={e.id}>
                    <Td className="font-medium">{e.fullName}</Td>
                    <Td>{e.position}</Td>
                    <Td>{(e.managerId && byId.get(e.managerId)?.fullName) || <span className="text-fg-muted">—</span>}</Td>
                    <Td>{e.phone || '—'}</Td>
                    <Td>{e.weeklyDayOff ? t(`weekday.${e.weeklyDayOff}`) : '—'}</Td>
                    <Td>{e.workStart || e.workEnd ? `${e.workStart || '…'}–${e.workEnd || '…'}` : <span className="text-fg-muted">{t('staff.f_hours_common')}</span>}</Td>
                    <Td>{formatDate(e.hireDate)}</Td>
                    <Td>{e.username || '—'}</Td>
                    <Td>
                      <Badge tone={STATUS_TONE[e.status] || 'neutral'} dot>
                        {t(`staff.status.${e.status}`, e.status)}
                      </Badge>
                    </Td>
                    {isAdmin && <Td>{e.level ? t(`staff.level.${e.level}`, e.level) : '—'}</Td>}
                    {isAdmin && (
                      <Td align="right" numeric>
                        {e.baseSalary ? formatMoney(e.baseSalary) : '—'}
                      </Td>
                    )}
                    {canEdit && (
                      <Td>
                        <Button variant="ghost" size="icon" aria-label={t('staff.edit_title')} onClick={() => openEdit(e)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      </Td>
                    )}
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </TableContainer>
        </Card>
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? t('staff.new_title') : t('staff.edit_title')}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              {t('staff.cancel')}
            </Button>
            <Button onClick={save} loading={saving}>
              {t('staff.save')}
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t('staff.f_name')} required>
            <Input value={form.fullName} onChange={set('fullName')} maxLength={200} />
          </Field>
          <Field label={t('staff.f_position')} required>
            <Input value={form.position} onChange={set('position')} maxLength={100} list="staff-positions" />
            <datalist id="staff-positions">
              {[...new Set(employees.map((e) => e.position))].map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </Field>
          <Field label={t('staff.f_phone')}>
            <Input value={form.phone} onChange={set('phone')} inputMode="tel" />
          </Field>
          <Field label={t('staff.f_telegram')}>
            <Input value={form.telegram} onChange={set('telegram')} placeholder="@username" />
          </Field>
          <Field label={t('staff.f_manager')}>
            <Select value={form.managerId} onChange={set('managerId')}>
              <option value="">{t('staff.f_manager_none')}</option>
              {employees
                .filter((e) => editing === 'new' || (editing && e.id !== editing.id))
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} — {e.position}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label={t('staff.f_department')}>
            <Input value={form.department} onChange={set('department')} maxLength={100} />
          </Field>
          <Field label={t('staff.f_dayoff')}>
            <Select value={form.weeklyDayOff} onChange={set('weeklyDayOff')}>
              <option value="">{t('staff.f_dayoff_none')}</option>
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>
                  {t(`weekday.${d}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('staff.f_hours')} hint={t('staff.f_hours_hint')}>
            <div className="flex items-center gap-2">
              <Input type="time" value={form.workStart} onChange={set('workStart')} aria-label={t('staff.f_work_start')} />
              <span className="text-fg-muted">—</span>
              <Input type="time" value={form.workEnd} onChange={set('workEnd')} aria-label={t('staff.f_work_end')} />
            </div>
          </Field>
          <Field label={t('staff.f_hire')}>
            <Input type="date" value={form.hireDate} onChange={set('hireDate')} />
          </Field>
          <Field label={t('staff.f_status')}>
            <Select value={form.status} onChange={set('status')}>
              {['SINOVDA', 'ISHLAYDI', 'BOSHAGAN'].map((s) => (
                <option key={s} value={s}>
                  {t(`staff.status.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('staff.f_login')} hint={t('staff.f_login_hint')}>
            <Select value={form.userId} onChange={set('userId')}>
              <option value="">{t('staff.f_login_none')}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} ({u.username})
                </option>
              ))}
            </Select>
          </Field>
          {isAdmin && (
            <>
              <Field label={t('staff.f_level')} hint={t('staff.ceo_only')}>
                <Select value={form.level} onChange={set('level')}>
                  <option value="">{t('staff.f_level_none')}</option>
                  {['STAJYOR', 'ASOSIY', 'KUCHLI'].map((s) => (
                    <option key={s} value={s}>
                      {t(`staff.level.${s}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('staff.f_salary')} hint={t('staff.ceo_only')}>
                <Input value={form.baseSalary} onChange={set('baseSalary')} inputMode="numeric" />
              </Field>
            </>
          )}
        </div>
        {editing !== 'new' && (
          <div className="mt-4">
            <Field label={t('staff.f_reason')} required>
              <Input value={form.reason} onChange={set('reason')} maxLength={500} />
            </Field>
          </div>
        )}
        {formError && (
          <p role="alert" className="mt-4 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
            {formError}
          </p>
        )}
      </Modal>
    </div>
  );
};

export default StaffPage;
