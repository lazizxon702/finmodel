import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { FilePlus2, Plus, Search } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Field, Input, LoadingBlock, Modal, Select, Table, TableContainer, TableEmpty, Tbody, Td, Textarea, Th, Thead, Tr, cn } from '../ui';
import { newDealUrl } from './LeadDetailModal';
import { ErrorLine, ExcelButton, LEAD_CHANNELS, LEAD_STATUSES, LeadView, Params, T, TargetOptions, apiErr, statusTone, useMeta } from './shared';

interface LeadsData {
  total: number;
  page: number;
  pageSize: number;
  items: LeadView[];
  statusCounts: Record<string, number>;
  canEdit: boolean;
}

/** Lidlar ish ro'yxati (TZ 4-ekran) */
export const LeadsTab: React.FC<{ params: Params; options: TargetOptions; t: T; onOpenLead: (id: string) => void; refreshKey: number }> = ({
  params,
  options,
  t,
  onOpenLead,
  refreshKey,
}) => {
  const navigate = useNavigate();
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);

  // Qidiruv matni 400 ms kutib yuboriladi
  useEffect(() => {
    const h = setTimeout(() => setQ(qInput.trim()), 400);
    return () => clearTimeout(h);
  }, [qInput]);
  useEffect(() => setPage(1), [status, source, q, JSON.stringify(params)]);

  const query: Params = {
    from: params.from,
    to: params.to,
    agentId: params.agentId,
    campaignId: params.campaignId,
    status: status || undefined,
    source: source || undefined,
    q: q || undefined,
    page,
    _r: refreshKey || undefined,
  };
  const { data, loading, error, reload } = useMeta<LeadsData>('leads', query, t);
  const { _r, page: _p, ...excelParams } = query;
  const counts = data?.statusCounts || {};
  const totalAll = Object.values(counts).reduce((s, n) => s + n, 0);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const canEdit = !!data?.canEdit;

  return (
    <>
      {/* Holat bo'yicha tez filtr (sonlari bilan) */}
      <div className="mb-3 flex flex-wrap gap-1.5">
        <Chip active={!status} onClick={() => setStatus('')} label={t('target.all')} count={totalAll} />
        {LEAD_STATUSES.map((s) => (
          <Chip key={s} active={status === s} onClick={() => setStatus(s)} label={t(`target.status_${s}`)} count={counts[s] || 0} tone={statusTone(s)} />
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-72">
          <Input leftIcon={<Search className="h-4 w-4" />} value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder={t('target.search_ph')} />
        </div>
        <Select value={source} onChange={(e) => setSource(e.target.value)} className="w-auto" aria-label={t('target.col_source')}>
          <option value="">{t('target.all_sources')}</option>
          <option value="FORM">{t('target.source_form')}</option>
          <option value="MESSAGE">{t('target.source_manual')}</option>
        </Select>
      </div>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <Card padding="none">
          <CardHeader
            bordered
            title={t('target.tab_leads')}
            description={t('target.leads_total', { count: data.total })}
            actions={
              <>
                {canEdit && (
                  <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
                    {t('target.add_lead')}
                  </Button>
                )}
                <ExcelButton path="leads" params={excelParams} t={t} name="target-lidlar" />
              </>
            }
          />
          <TableContainer bare maxHeightClass="max-h-[65vh]">
            <Table>
              <Thead>
                <Tr>
                  <Th>№</Th>
                  <Th>{t('target.col_date')}</Th>
                  <Th>{t('target.col_agent')}</Th>
                  <Th>{t('target.col_source')}</Th>
                  <Th>{t('target.col_ad')}</Th>
                  <Th>{t('target.col_name')}</Th>
                  <Th>{t('target.col_phone')}</Th>
                  <Th>{t('target.col_status')}</Th>
                  <Th>{t('target.col_reason')}</Th>
                  <Th>{t('target.col_deal')}</Th>
                  {canEdit && <Th />}
                </Tr>
              </Thead>
              <Tbody>
                {data.items.length === 0 && <TableEmpty colSpan={canEdit ? 11 : 10} title={t('target.empty')} />}
                {data.items.map((l) => (
                  <Tr key={l.id} clickable onClick={() => onOpenLead(l.id)}>
                    <Td numeric>{l.leadNumber}</Td>
                    <Td numeric className="text-xs">{l.leadAtLabel}</Td>
                    <Td className="whitespace-nowrap">{l.agentName || <span className="text-warning">{t('target.no_agent')}</span>}</Td>
                    <Td className="whitespace-nowrap text-xs">{l.channel || (l.source === 'FORM' ? t('target.source_form') : l.source)}</Td>
                    <Td className="max-w-[12rem] truncate text-xs text-fg-secondary">{l.adName || '—'}</Td>
                    <Td className="whitespace-nowrap">{l.fullName || '—'}</Td>
                    <Td numeric>{l.phone || '—'}</Td>
                    <Td>
                      <Badge size="sm" tone={statusTone(l.status)}>{t(`target.status_${l.status}`)}</Badge>
                    </Td>
                    <Td className="max-w-[12rem] truncate text-xs">{l.rejectReason || '—'}</Td>
                    <Td className={cn('whitespace-nowrap text-xs', l.crossAgent && 'text-warning')} title={l.crossAgent || undefined}>
                      {l.deal ? <span className="font-semibold">#{l.deal.dealNumber}</span> : '—'}
                      {l.crossAgent && ' ⚠'}
                    </Td>
                    {canEdit && (
                      <Td align="right" onClick={(e) => e.stopPropagation()}>
                        {!l.deal && (
                          <Button size="sm" variant="ghost" leftIcon={<FilePlus2 className="h-4 w-4" />} onClick={() => navigate(newDealUrl(l))}>
                            {t('target.create_deal')}
                          </Button>
                        )}
                      </Td>
                    )}
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </TableContainer>
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2 text-sm">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                ←
              </Button>
              <span className="tabular-nums text-fg-secondary">
                {page} / {pages}
              </span>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                →
              </Button>
            </div>
          )}
        </Card>
      ) : null}
      {adding && (
        <AddLeadModal
          options={options}
          t={t}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </>
  );
};

const Chip: React.FC<{ active: boolean; onClick: () => void; label: string; count: number; tone?: string }> = ({ active, onClick, label, count }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
      active ? 'border-accent bg-brand-soft text-accent' : 'border-line bg-surface text-fg-secondary hover:border-line-strong hover:text-fg'
    )}
  >
    {label}
    <span className="tabular-nums text-fg-muted">{count}</span>
  </button>
);

/** Xabar/qo'ng'iroqdan kelgan lidni qo'lda qo'shish */
const AddLeadModal: React.FC<{ options: TargetOptions; t: T; onClose: () => void; onSaved: () => void }> = ({ options, t, onClose, onSaved }) => {
  const scope = options.scope;
  const chooseAgent = scope.manage || scope.isHead;
  const [form, setForm] = useState({ fullName: '', phone: '', channel: LEAD_CHANNELS[0], adId: '', agentId: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const ads = options.ads.filter((a) => !form.agentId || !a.agentId || a.agentId === form.agentId);

  const save = async () => {
    if (!form.phone.trim()) {
      setErr(t('target.lead_need_contact'));
      return;
    }
    if (chooseAgent && scope.isHead && !form.agentId) {
      setErr(t('target.choose_agent'));
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await axios.post('/api/meta/leads', {
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        channel: form.channel,
        adId: form.adId || null,
        ...(chooseAgent ? { agentId: form.agentId || null } : {}),
        note: form.note.trim() || undefined,
      });
      onSaved();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('target.add_lead')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <ErrorLine text={err} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('target.col_name')}>
          <Input value={form.fullName} onChange={set('fullName')} />
        </Field>
        <Field label={t('target.col_phone')} required>
          <Input value={form.phone} onChange={set('phone')} placeholder="+998 90 123 45 67" inputMode="tel" />
        </Field>
        <Field label={t('target.channel')}>
          <Select value={form.channel} onChange={set('channel')}>
            {LEAD_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        {chooseAgent && (
          <Field label={t('target.col_agent')} required={scope.isHead}>
            <Select value={form.agentId} onChange={set('agentId')}>
              <option value="">{scope.manage ? t('target.no_agent') : '—'}</option>
              {options.agents
                .filter((a) => a.isActive)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        <Field label={`${t('target.col_ad')} (${t('target.optional')})`} className="sm:col-span-2">
          <Select value={form.adId} onChange={set('adId')}>
            <option value="">—</option>
            {ads.map((a) => (
              <option key={a.adId} value={a.adId}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('target.note')} className="sm:col-span-2">
          <Textarea rows={2} value={form.note} onChange={set('note')} />
        </Field>
      </div>
    </Modal>
  );
};
