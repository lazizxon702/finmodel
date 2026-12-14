import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { FilePlus2 } from 'lucide-react';
import { Badge, Button, Field, LoadingBlock, Modal, Select, Textarea } from '../ui';
import { ErrorLine, LeadView, MANUAL_STATUSES, T, TargetOptions, apiErr, statusTone, useMeta } from './shared';

interface LeadDetail extends LeadView {
  log: { from: string | null; to: string; reason: string | null; by: string; at: string }[];
}

/** "Chek yaratish": Bitimlar sahifasi shu parametrlar bilan yangi chek formasini ochadi */
export function newDealUrl(l: { id: string; fullName: string | null; phone: string | null }) {
  const q = new URLSearchParams({ newDealFromLead: l.id, name: l.fullName || '', phone: l.phone || '' });
  return `/deals?${q.toString()}`;
}

/** Lid kartochkasi: ma'lumot, holatni o'zgartirish, agentni almashtirish, holatlar tarixi */
export const LeadDetailModal: React.FC<{ leadId: string; options: TargetOptions; t: T; onClose: () => void; onChanged: () => void }> = ({
  leadId,
  options,
  t,
  onClose,
  onChanged,
}) => {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useMeta<LeadDetail>(`leads/${leadId}`, {}, t);
  const scope = options.scope;
  const canEdit = scope.canEdit;
  const canReassign = scope.manage || scope.isHead;

  const [status, setStatus] = useState('');
  const [reason, setReason] = useState('');
  const [agentId, setAgentId] = useState('');
  const [busy, setBusy] = useState<'' | 'status' | 'agent'>('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!data) return;
    setStatus((MANUAL_STATUSES as readonly string[]).includes(data.status) ? data.status : '');
    setReason(data.rejectReason || '');
    setAgentId(data.agentId || '');
  }, [data]);

  const saveStatus = async () => {
    if (!status) return;
    if (status === 'CLIENT_REFUSED' && !reason.trim()) {
      setErr(t('target.reason_required'));
      return;
    }
    setBusy('status');
    setErr('');
    try {
      await axios.put(`/api/meta/leads/${leadId}/status`, { status, reason: reason.trim() || null });
      reload();
      onChanged();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy('');
    }
  };

  const saveAgent = async () => {
    setBusy('agent');
    setErr('');
    try {
      await axios.put(`/api/meta/leads/${leadId}/agent`, { agentId: agentId || null });
      reload();
      onChanged();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy('');
    }
  };

  const agents = scope.isHead ? options.agents : options.agents.filter((a) => a.isActive || a.id === data?.agentId);

  return (
    <Modal open onClose={onClose} size="lg" title={data ? `${t('target.lead')} №${data.leadNumber}` : t('target.lead')}>
      <ErrorLine text={error || err} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <Info label={t('target.col_name')} value={data.fullName || '—'} />
            <Info label={t('target.col_phone')} value={data.phone || '—'} />
            <Info label={t('target.col_date')} value={data.leadAtLabel} />
            <Info label={t('target.col_source')} value={[data.channel, data.source === 'FORM' ? t('target.source_form') : data.source].filter(Boolean).join(' · ')} />
            <Info label={t('target.col_agent')} value={data.agentName || t('target.no_agent')} />
            <Info label={t('target.col_ad')} value={data.adName || '—'} />
            <Info
              label={t('target.col_status')}
              value={<Badge tone={statusTone(data.status)}>{t(`target.status_${data.status}`)}</Badge>}
            />
            <Info label={t('target.col_deal')} value={data.deal ? `#${data.deal.dealNumber}${data.deal.agentName ? ` (${data.deal.agentName})` : ''}` : '—'} />
            {data.rejectReason && <Info label={t('target.col_reason')} value={data.rejectReason} />}
            {data.note && <Info label={t('target.note')} value={data.note} />}
          </dl>
          {data.crossAgent && <p className="rounded-control bg-warning-soft px-3 py-2 text-xs text-warning">{data.crossAgent}</p>}

          {canEdit && !data.deal && (
            <Button variant="soft" leftIcon={<FilePlus2 className="h-4 w-4" />} onClick={() => navigate(newDealUrl(data))}>
              {t('target.create_deal')}
            </Button>
          )}

          {canEdit && (
            <section className="rounded-card border border-line p-4">
              <h4 className="mb-3 text-sm font-semibold">{t('target.change_status')}</h4>
              {data.deal ? (
                <p className="text-sm text-fg-muted">{t('target.status_locked')}</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t('target.col_status')}>
                    <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                      <option value="">—</option>
                      {MANUAL_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {t(`target.status_${s}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('target.col_reason')} required={status === 'CLIENT_REFUSED'}>
                    <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('target.reason_ph')} />
                  </Field>
                  <div className="sm:col-span-2">
                    <Button onClick={saveStatus} loading={busy === 'status'} disabled={!status}>
                      {t('common.save')}
                    </Button>
                  </div>
                </div>
              )}
            </section>
          )}

          {canReassign && (
            <section className="rounded-card border border-line p-4">
              <h4 className="mb-3 text-sm font-semibold">{t('target.reassign')}</h4>
              <div className="flex flex-wrap items-end gap-3">
                <Field label={t('target.col_agent')} className="min-w-[14rem] flex-1">
                  <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                    {scope.manage && <option value="">{t('target.no_agent')}</option>}
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button variant="secondary" onClick={saveAgent} loading={busy === 'agent'} disabled={agentId === (data.agentId || '')}>
                  {t('common.save')}
                </Button>
              </div>
            </section>
          )}

          <section>
            <h4 className="mb-2 text-sm font-semibold">{t('target.status_log')}</h4>
            {data.log.length === 0 ? (
              <p className="text-sm text-fg-muted">—</p>
            ) : (
              <ol className="space-y-1.5 text-sm">
                {data.log.map((s, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-xs text-fg-muted">{s.at}</span>
                    {s.from && s.from !== s.to && (
                      <>
                        <Badge size="sm" tone={statusTone(s.from)}>{t(`target.status_${s.from}`)}</Badge>
                        <span className="text-fg-muted">→</span>
                      </>
                    )}
                    <Badge size="sm" tone={statusTone(s.to)}>{t(`target.status_${s.to}`)}</Badge>
                    <span className="text-xs text-fg-secondary">{s.by}</span>
                    {s.reason && <span className="text-xs text-fg-muted">— {s.reason}</span>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      ) : null}
    </Modal>
  );
};

const Info: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-xs text-fg-muted">{label}</dt>
    <dd className="break-words font-medium text-fg">{value}</dd>
  </div>
);
