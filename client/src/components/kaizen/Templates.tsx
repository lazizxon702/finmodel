import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Plus } from 'lucide-react';
import { Badge, Button, Field, Input, LoadingBlock, Modal, SegmentedControl, Select, Table, TableContainer, TableEmpty, Tbody, Td, Textarea, Th, Thead, Tr } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { PRIORITIES, type Person, errText } from './TaskModals';

// Takroriy vazifa shablonlari (TZ 3.5) — faqat admin. ERP shu bo'yicha vazifalarni har kuni o'zi yaratadi.
interface Template {
  id: string;
  title: string;
  description: string | null;
  criterion: string;
  assigneeId: string | null;
  assigneeName: string | null;
  position: string | null;
  priority: string;
  repeat: string;
  repeatValue: number | null;
  dueTime: string;
  isActive: boolean;
  lastGeneratedYmd: string | null;
}
const REPEATS = ['DAILY', 'WEEKDAY', 'MONTHDAY', 'MONTH_LAST'] as const;

export const Templates: React.FC<{ people: Person[] }> = ({ people }) => {
  const { t } = useTranslation();
  const [list, setList] = useState<Template[] | null>(null);
  const [positions, setPositions] = useState<string[]>([]);
  const [form, setForm] = useState<{ tpl: Template | null } | null>(null);
  const [del, setDel] = useState<Template | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    axios
      .get('/api/kaizen/templates')
      .then((r) => {
        setList(r.data.templates || []);
        setPositions(r.data.positions || []);
      })
      .catch((e) => {
        setList([]);
        setMsg({ ok: false, text: errText(e, t('common.error')) });
      });
  }, [t]);
  useEffect(load, [load]);
  const call = async (fn: () => Promise<any>, okText?: (data: any) => string) => {
    setBusy(true);
    try {
      const r = await fn();
      setMsg(okText ? { ok: true, text: okText(r.data) } : null);
      load();
    } catch (e) {
      setMsg({ ok: false, text: errText(e, t('common.error')) });
    } finally {
      setBusy(false);
    }
  };
  const repeatText = (x: Template) =>
    x.repeat === 'WEEKDAY' ? t(`kaizen.wd_${x.repeatValue}`) : x.repeat === 'MONTHDAY' ? t('kaizen.tpl_monthday_n', { n: x.repeatValue ?? '' }) : t(`kaizen.tpl_rep_${x.repeat}`);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="max-w-2xl text-sm text-fg-secondary">{t('kaizen.tpl_hint')}</p>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy} onClick={() => call(() => axios.post('/api/kaizen/templates/seed'), (d) => t('kaizen.tpl_seeded', { added: d.added, skipped: d.skipped }))}>
            {t('kaizen.tpl_seed')}
          </Button>
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setForm({ tpl: null })}>{t('kaizen.tpl_new')}</Button>
        </div>
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-success' : 'text-sm text-danger'}>{msg.text}</p>}
      {list === null ? (
        <LoadingBlock />
      ) : (
        <TableContainer>
          <Table>
            <Thead>
              <Tr>
                <Th>{t('kaizen.f_title')}</Th>
                <Th>{t('kaizen.f_assignee')}</Th>
                <Th>{t('kaizen.tpl_repeat')}</Th>
                <Th>{t('kaizen.tpl_time')}</Th>
                <Th>{t('kaizen.status')}</Th>
                <Th align="right" />
              </Tr>
            </Thead>
            <Tbody>
              {list.length === 0 && <TableEmpty colSpan={6} title={t('kaizen.tpl_empty')} />}
              {list.map((x) => (
                <Tr key={x.id}>
                  <Td>
                    <span className="font-medium text-fg">{x.title}</span>
                    <span className="block max-w-md text-xs text-fg-muted">{x.criterion}</span>
                  </Td>
                  <Td>
                    {x.position && <span className="block text-fg">{x.position}</span>}
                    {x.assigneeName ? (
                      <span className={x.position ? 'text-xs text-fg-muted' : 'text-fg'}>{x.assigneeName}</span>
                    ) : (
                      <Badge tone="danger" size="sm">{t('kaizen.tpl_no_assignee')}</Badge>
                    )}
                  </Td>
                  <Td>{repeatText(x)}</Td>
                  <Td numeric>{x.dueTime}</Td>
                  <Td>
                    <Badge tone={x.isActive ? 'success' : 'neutral'} size="sm" dot>{t(x.isActive ? 'kaizen.tpl_active' : 'kaizen.tpl_off')}</Badge>
                  </Td>
                  <Td align="right">
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => call(() => axios.put(`/api/kaizen/templates/${x.id}`, { isActive: !x.isActive }))}>
                        {t(x.isActive ? 'kaizen.tpl_disable' : 'kaizen.tpl_enable')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setForm({ tpl: x })}>{t('kaizen.edit')}</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDel(x)}>{t('common.delete')}</Button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </TableContainer>
      )}
      {form && <TemplateForm tpl={form.tpl} people={people} positions={positions} onClose={() => setForm(null)} onSaved={() => { setForm(null); setMsg(null); load(); }} />}
      {del && (
        <Modal
          open
          size="sm"
          onClose={() => setDel(null)}
          title={t('kaizen.tpl_delete_title')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDel(null)}>{t('common.cancel')}</Button>
              <Button variant="danger" loading={busy} onClick={() => { const id = del.id; setDel(null); void call(() => axios.delete(`/api/kaizen/templates/${id}`)); }}>{t('common.delete')}</Button>
            </>
          }
        >
          <p className="text-sm text-fg-secondary">{t('kaizen.tpl_delete_text', { title: del.title })}</p>
        </Modal>
      )}
    </div>
  );
};

const TemplateForm: React.FC<{ tpl: Template | null; people: Person[]; positions: string[]; onClose: () => void; onSaved: () => void }> = ({ tpl, people, positions, onClose, onSaved }) => {
  const { t } = useTranslation();
  const [target, setTarget] = useState<'position' | 'person'>(tpl?.assigneeId ? 'person' : 'position');
  const [f, setF] = useState({
    title: tpl?.title || '',
    criterion: tpl?.criterion || '',
    description: tpl?.description || '',
    position: tpl?.position || '',
    assigneeId: tpl?.assigneeId || '',
    priority: tpl ? (tpl.priority === 'PAST' ? 'ORTA' : tpl.priority) : 'ORTA',
    repeat: tpl?.repeat || 'DAILY',
    repeatValue: tpl?.repeatValue ? String(tpl.repeatValue) : '',
    dueTime: tpl?.dueTime || '18:00',
    isActive: tpl?.isActive ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needValue = f.repeat === 'WEEKDAY' || f.repeat === 'MONTHDAY';
  const ready = f.title.trim() && f.criterion.trim() && (target === 'position' ? f.position.trim() : f.assigneeId) && f.dueTime && (!needValue || f.repeatValue);
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const body = {
        ...f,
        assigneeId: target === 'person' ? f.assigneeId : null,
        position: target === 'position' ? f.position.trim() : null,
        repeatValue: needValue ? Number(f.repeatValue) : null,
      };
      if (tpl) await axios.put(`/api/kaizen/templates/${tpl.id}`, body);
      else await axios.post('/api/kaizen/templates', body);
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
      size="lg"
      title={t(tpl ? 'kaizen.tpl_edit' : 'kaizen.tpl_new')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={save} loading={busy} disabled={!ready}>{t('common.save')}</Button>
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
        <Field label={t('kaizen.f_desc')}>
          <Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <Field label={t('kaizen.tpl_target')} required>
          <div className="space-y-2">
            <SegmentedControl
              items={[
                { value: 'position', label: t('kaizen.tpl_by_position') },
                { value: 'person', label: t('kaizen.tpl_by_person') },
              ]}
              value={target}
              onChange={setTarget}
            />
            {target === 'position' ? (
              <>
                <Input list="kaizen-positions" value={f.position} placeholder={t('kaizen.tpl_position_ph')} onChange={(e) => setF({ ...f, position: e.target.value })} />
                <datalist id="kaizen-positions">
                  {positions.map((p) => <option key={p} value={p} />)}
                </datalist>
              </>
            ) : (
              <Select value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
                <option value="">—</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.position ? ` — ${p.position}` : ''}</option>)}
              </Select>
            )}
          </div>
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('kaizen.tpl_repeat')} required>
            <Select value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value, repeatValue: '' })}>
              {REPEATS.map((r) => <option key={r} value={r}>{t(`kaizen.tpl_rep_${r}`)}</option>)}
            </Select>
          </Field>
          {f.repeat === 'WEEKDAY' && (
            <Field label={t('kaizen.tpl_weekday')} required>
              <Select value={f.repeatValue} onChange={(e) => setF({ ...f, repeatValue: e.target.value })}>
                <option value="">—</option>
                {[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{t(`kaizen.wd_${d}`)}</option>)}
              </Select>
            </Field>
          )}
          {f.repeat === 'MONTHDAY' && (
            <Field label={t('kaizen.tpl_monthday')} required>
              <Input type="number" min={1} max={31} value={f.repeatValue} onChange={(e) => setF({ ...f, repeatValue: e.target.value })} />
            </Field>
          )}
          <Field label={t('kaizen.tpl_time')} required>
            <Input type="time" value={f.dueTime} onChange={(e) => setF({ ...f, dueTime: e.target.value })} />
          </Field>
        </div>
        <Field label={t('kaizen.f_priority')}>
          <SegmentedControl fullWidth items={PRIORITIES.map((p) => ({ value: p as string, label: t(`kaizen.prio_${p}`) }))} value={f.priority} onChange={(v) => setF({ ...f, priority: v })} />
        </Field>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-fg">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
          {t('kaizen.tpl_active')}
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
};
