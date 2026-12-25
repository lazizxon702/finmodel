import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useTranslation } from '../../context/LanguageContext';
import { AmountInput } from '../AmountInput';
import { Button, Field, Input, Modal, SegmentedControl, Select, cn, controlClass } from '../ui';
import { formatMoney } from '../../utils/format';
import { apiErrorMessage } from '../dashboard/period';
import { ProviderMonths } from './ProviderMonths';
import { ProviderRates } from './ProviderRates';

interface Counterparty {
  id: string;
  name: string;
  group: string;
  returnPct: number | null;
  matchNames: string | null;
}
interface DebtCard {
  id: string;
  counterpartyId: string;
  counterpartyName: string | null;
  kind: 'THEY_OWE' | 'WE_OWE' | 'CAPITAL';
  title: string | null;
  amount: number;
  paid: number;
  left: number;
  dueDate: string | null;
  closedAt: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Moliyachi / admin: kartochka ochadi, foizni o'zgartiradi. Boshqalar faqat ko'radi. */
  canEdit: boolean;
}

type Tab = 'cards' | 'months' | 'agents' | 'providers';
const KINDS: DebtCard['kind'][] = ['THEY_OWE', 'WE_OWE', 'CAPITAL'];
const dmy = (s: string | null) => (s ? String(s).slice(0, 10).split('-').reverse().join('.') : '—');

/**
 * Kirim TZ: qarz / kapital kartochkalari (bizga qarzdorlar, biz olgan qarzlar, investor kapitali)
 * va provayder kartochkalari (qaytarish foizi, qaysi do'kon/provayder nomlari shu kontragentga tegishli).
 */
export const IncomeDirectoryModal: React.FC<Props> = ({ open, onClose, canEdit }) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('cards');
  const [cards, setCards] = useState<DebtCard[]>([]);
  const [cps, setCps] = useState<Counterparty[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Yangi kartochka
  const [form, setForm] = useState({ counterpartyId: '', kind: 'THEY_OWE' as DebtCard['kind'], amount: 0, dueDate: '', title: '' });
  // Provayder tahriri: id → { pct, names }
  const [edits, setEdits] = useState<Record<string, { pct: string; names: string }>>({});

  const load = useCallback(async () => {
    setError(null);
    try {
      const [c, m] = await Promise.all([axios.get('/api/dds/debt-cards'), axios.get('/api/dds/income-meta')]);
      setCards(c.data?.cards || []);
      const list: Counterparty[] = m.data?.counterparties || [];
      setCps(list);
      setEdits(Object.fromEntries(list.map((x) => [x.id, { pct: x.returnPct ? String(Math.round(x.returnPct * 1000) / 10) : '', names: x.matchNames || '' }])));
    } catch (err) {
      setError(apiErrorMessage(err, t('common.load_error')));
    }
  }, [t]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const createCard = async () => {
    if (!form.counterpartyId || !(form.amount > 0)) return setError(t('incomeDirectory.card_required'));
    setSaving(true);
    setError(null);
    try {
      await axios.post('/api/dds/debt-cards', { ...form, dueDate: form.dueDate || undefined, title: form.title.trim() || undefined });
      setForm({ counterpartyId: '', kind: 'THEY_OWE', amount: 0, dueDate: '', title: '' });
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, t('common.save_error')));
    } finally {
      setSaving(false);
    }
  };

  const saveProvider = async (cp: Counterparty) => {
    const e = edits[cp.id];
    setSaving(true);
    setError(null);
    try {
      await axios.put(`/api/dds/counterparties/${cp.id}`, { returnPct: e.pct.trim() === '' ? null : Number(e.pct.replace(',', '.')), matchNames: e.names });
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, t('common.save_error')));
    } finally {
      setSaving(false);
    }
  };

  const providers = cps.filter((c) => c.group === 'PROVIDER');

  return (
    <Modal open={open} onClose={onClose} size="xl" title={t('incomeDirectory.title')}>
      <div className="space-y-4">
        <SegmentedControl<Tab>
          ariaLabel={t('incomeDirectory.title')}
          value={tab}
          onChange={setTab}
          items={[
            { value: 'cards', label: t('incomeDirectory.tab_cards') },
            { value: 'months', label: t('incomeDirectory.tab_months') },
            { value: 'agents', label: t('agentMonths.tab') },
            { value: 'providers', label: t('incomeDirectory.tab_providers') },
          ]}
        />
        {error && (
          <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}

        {tab === 'cards' && (
          <>
            {canEdit && (
              <div className="grid gap-3 rounded-control border border-line bg-surface-2/50 p-3 sm:grid-cols-2 lg:grid-cols-5">
                <Field label={t('incomeDirectory.cp')} htmlFor="idm-cp">
                  <Select id="idm-cp" value={form.counterpartyId} onChange={(e) => setForm({ ...form, counterpartyId: e.target.value })}>
                    <option value="">—</option>
                    {cps.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('incomeDirectory.kind')} htmlFor="idm-kind">
                  <Select id="idm-kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as DebtCard['kind'] })}>
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(`incomeDirectory.kind_${k}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('incomeDirectory.amount')} htmlFor="idm-amount">
                  <AmountInput id="idm-amount" value={form.amount} onChange={(amount) => setForm({ ...form, amount })} className={cn(controlClass, 'tabular-nums')} />
                </Field>
                <Field label={t('incomeDirectory.due')} htmlFor="idm-due">
                  <Input id="idm-due" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
                </Field>
                <div className="flex items-end">
                  <Button onClick={createCard} loading={saving} className="w-full">
                    {t('incomeDirectory.card_add')}
                  </Button>
                </div>
              </div>
            )}
            <div className="max-h-[50vh] overflow-auto rounded-control border border-line">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface-2 text-left text-xs text-fg-secondary">
                  <tr>
                    <th className="px-3 py-2">{t('incomeDirectory.cp')}</th>
                    <th className="px-3 py-2">{t('incomeDirectory.kind')}</th>
                    <th className="px-3 py-2 text-right">{t('incomeDirectory.amount')}</th>
                    <th className="px-3 py-2 text-right">{t('incomeDirectory.paid')}</th>
                    <th className="px-3 py-2 text-right">{t('incomeDirectory.left')}</th>
                    <th className="px-3 py-2">{t('incomeDirectory.due')}</th>
                  </tr>
                </thead>
                <tbody>
                  {cards.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-fg-muted">
                        {t('incomeDirectory.cards_empty')}
                      </td>
                    </tr>
                  )}
                  {cards.map((c) => (
                    <tr key={c.id} className={cn('border-t border-line', c.closedAt && 'text-fg-muted')}>
                      <td className="px-3 py-2 font-medium">{c.counterpartyName}</td>
                      <td className="px-3 py-2">
                        {t(`incomeDirectory.kind_${c.kind}`)}
                        {c.closedAt ? ` · ${t('incomeDirectory.closed')}` : ''}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatMoney(c.amount)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.kind === 'THEY_OWE' ? formatMoney(c.paid) : '—'}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatMoney(c.left)}</td>
                      <td className="px-3 py-2 tabular-nums">{dmy(c.dueDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'months' && <ProviderMonths />}
        {tab === 'agents' && <ProviderMonths kind="agent" />}

        {tab === 'providers' && (
          <>
            {canEdit && <ProviderRates providers={providers} />}
            <p className="text-xs leading-relaxed text-fg-muted">{t('incomeDirectory.providers_hint')}</p>
            <div className="max-h-[55vh] space-y-2 overflow-auto">
              {providers.map((cp) => {
                const e = edits[cp.id] || { pct: '', names: '' };
                return (
                  <div key={cp.id} className="grid items-end gap-3 rounded-control border border-line p-3 sm:grid-cols-[10rem_7rem_1fr_auto]">
                    <p className="pb-2 font-medium">{cp.name}</p>
                    <Field label={t('incomeDirectory.pct')} htmlFor={`idm-pct-${cp.id}`}>
                      <Input
                        id={`idm-pct-${cp.id}`}
                        inputMode="decimal"
                        placeholder="87"
                        value={e.pct}
                        disabled={!canEdit}
                        onChange={(ev) => setEdits({ ...edits, [cp.id]: { ...e, pct: ev.target.value } })}
                      />
                    </Field>
                    <Field label={t('incomeDirectory.names')} htmlFor={`idm-names-${cp.id}`}>
                      <Input
                        id={`idm-names-${cp.id}`}
                        placeholder="Iman rebus, Imanum"
                        value={e.names}
                        disabled={!canEdit}
                        onChange={(ev) => setEdits({ ...edits, [cp.id]: { ...e, names: ev.target.value } })}
                      />
                    </Field>
                    {canEdit && (
                      <Button variant="secondary" onClick={() => saveProvider(cp)} loading={saving}>
                        {t('common.save')}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

export default IncomeDirectoryModal;
