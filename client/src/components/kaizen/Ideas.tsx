import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Lightbulb } from 'lucide-react';
import { Badge, Button, Card, Field, Input, LoadingBlock, Modal, Select, Textarea } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatDate } from '../../utils/format';
import { type Person, ReasonModal, errText } from './TaskModals';

// Kaizen takliflari (egasi, 29.11.2026): 5 nega, PDCA bosqichlari. Qoidalar o'zgarmagan — faqat alohida faylga ko'chirildi
// va sabab so'rash window.prompt o'rniga kichik oynada.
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

export const Ideas: React.FC<{ manager: boolean; people: Person[] }> = ({ manager, people }) => {
  const { t } = useTranslation();
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [form, setForm] = useState(false);
  const [accept, setAccept] = useState<Idea | null>(null);
  const [ask, setAsk] = useState<{ idea: Idea; kind: 'reject' | 'done' } | null>(null);
  const load = () => axios.get('/api/kaizen/ideas').then((r) => setIdeas(r.data || [])).catch(() => setIdeas([]));
  useEffect(() => {
    void load();
  }, []);
  const post = async (url: string, body: any): Promise<string | null> => {
    try {
      await axios.post(url, body);
      setAsk(null);
      await load();
      return null;
    } catch (e) {
      return errText(e, t('common.error'));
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
                  {t('kaizen.idea_tasks')}: {i.tasks.map((x) => `${x.title} (${x.assignee?.fullName || '—'}, ${t(`kaizen.status_${x.status}`)})`).join('; ')}
                </p>
              )}
              {manager && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {['TAKLIF', 'RAD'].includes(i.stage) && <Button size="sm" onClick={() => setAccept(i)}>{t('kaizen.idea_accept')}</Button>}
                  {i.stage === 'TAKLIF' && (
                    <Button size="sm" variant="secondary" onClick={() => setAsk({ idea: i, kind: 'reject' })}>
                      {t('kaizen.idea_reject')}
                    </Button>
                  )}
                  {['TEKSHIRUV', 'BAJARILMOQDA', 'QABUL'].includes(i.stage) && (
                    <Button size="sm" variant="secondary" onClick={() => setAsk({ idea: i, kind: 'done' })}>
                      {t('kaizen.idea_done')}
                    </Button>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      {ask && (
        <ReasonModal
          title={`${t(ask.kind === 'reject' ? 'kaizen.idea_reject' : 'kaizen.idea_done')}: №${ask.idea.number}`}
          label={t(ask.kind === 'reject' ? 'kaizen.idea_reject_prompt' : 'kaizen.idea_done_prompt')}
          confirmText={t(ask.kind === 'reject' ? 'kaizen.idea_reject' : 'kaizen.idea_done')}
          danger={ask.kind === 'reject'}
          onClose={() => setAsk(null)}
          onSubmit={(note) =>
            ask.kind === 'reject'
              ? post(`/api/kaizen/ideas/${ask.idea.id}/reject`, { note })
              : post(`/api/kaizen/ideas/${ask.idea.id}/stage`, { stage: 'JORIY', result: note })
          }
        />
      )}
      {form && <IdeaForm onClose={() => setForm(false)} onSaved={() => { setForm(false); void load(); }} />}
      {accept && <AcceptIdea idea={accept} people={people} onClose={() => setAccept(null)} onSaved={() => { setAccept(null); void load(); }} />}
    </div>
  );
};

const IdeaForm: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const { t } = useTranslation();
  const [error, setError] = useState('');
  const [f, setF] = useState({ title: '', problem: '', whys: ['', '', '', '', ''], rootCause: '', proposal: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await axios.post('/api/kaizen/ideas', f);
      onSaved();
    } catch (e) {
      setError(errText(e, t('common.error')));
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
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
};

const AcceptIdea: React.FC<{ idea: Idea; people: Person[]; onClose: () => void; onSaved: () => void }> = ({ idea, people, onClose, onSaved }) => {
  const { t } = useTranslation();
  const [error, setError] = useState('');
  const [f, setF] = useState({ title: idea.title, assigneeId: '', dueDate: '', note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await axios.post(`/api/kaizen/ideas/${idea.id}/accept`, f);
      onSaved();
    } catch (e) {
      setError(errText(e, t('common.error')));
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
          <Field label={t('kaizen.f_due')}><Input type="datetime-local" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></Field>
        </div>
        <Field label={t('kaizen.note_optional')}><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
};
