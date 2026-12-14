import React from 'react';
import { Badge, LoadingBlock, Modal, StatCard, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, cn } from '../ui';
import { DailyChart } from './DailyChart';
import { AdRow, AgentRow, DailyPoint, ErrorLine, LeadView, Params, T, fmtNum, fmtPct, fmtUsd, romiTone, statusTone, useMeta } from './shared';

interface AgentCardData {
  row: AgentRow;
  funnel: { key: string; label: string; value: number; pctOfPrev: number | null }[];
  daily: DailyPoint[];
  ads: AdRow[];
  leads: LeadView[];
}

/** Agent kartochkasi (TZ 2-ekran): voronka, kunlik grafik, reklamalar va lidlar */
export const AgentCardModal: React.FC<{ agentId: string | null; name: string; params: Params; t: T; onClose: () => void; onOpenLead: (id: string) => void }> = ({
  agentId,
  name,
  params,
  t,
  onClose,
  onOpenLead,
}) => {
  const { agentId: _omit, ...rest } = params;
  const { data, loading, error } = useMeta<AgentCardData>(`agent/${agentId || 'none'}`, rest, t);
  const r = data?.row;
  const maxFunnel = data ? Math.max(1, ...data.funnel.map((f) => f.value)) : 1;

  return (
    <Modal open onClose={onClose} size="full" title={agentId ? name : t('target.no_agent')} description={t('target.card_subtitle')}>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data && r ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard title={t('target.col_spend_uzs')} value={fmtNum(r.counts.spend)} hint={fmtUsd(r.spendCur)} />
            <StatCard title={t('target.col_success')} value={fmtNum(r.counts.success)} hint={`${t('target.col_cac')}: ${fmtNum(r.metrics.cac)}`} tone="success" />
            <StatCard title={t('target.col_profit_after')} value={fmtNum(r.metrics.profitAfterAds)} tone={r.metrics.profitAfterAds >= 0 ? 'success' : 'danger'} />
            <StatCard title="ROMI" value={fmtPct(r.metrics.romi)} tone={r.metrics.romi == null ? 'neutral' : r.metrics.romi >= 0 ? 'success' : 'danger'} />
          </div>

          {/* Voronka: 8 qadam, har birida oldingi qadamdan % */}
          <section>
            <h4 className="mb-2 text-sm font-semibold text-fg">{t('target.funnel')}</h4>
            <div className="space-y-1.5">
              {data.funnel.map((f) => (
                <div key={f.key} className="flex items-center gap-3 text-sm">
                  <span className="w-44 shrink-0 text-fg-secondary">{f.label}</span>
                  <div className="h-6 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max(1.5, (f.value / maxFunnel) * 100)}%` }} />
                  </div>
                  <span className="w-24 shrink-0 text-right font-semibold tabular-nums">{fmtNum(f.value)}</span>
                  <span className="w-20 shrink-0 text-right text-xs tabular-nums text-fg-muted">{f.pctOfPrev == null ? '' : fmtPct(f.pctOfPrev)}</span>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h4 className="mb-2 text-sm font-semibold text-fg">{t('target.chart_title')}</h4>
            <DailyChart data={data.daily} t={t} height={200} />
          </section>

          <section>
            <h4 className="mb-2 text-sm font-semibold text-fg">{t('target.tab_ads')}</h4>
            <TableContainer maxHeightClass="max-h-[40vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('target.col_ad')}</Th>
                    <Th align="right">{t('target.col_spend_uzs')}</Th>
                    <Th align="right">{t('target.col_leads')}</Th>
                    <Th align="right">{t('target.col_success')}</Th>
                    <Th align="right">{t('target.col_cpl')}</Th>
                    <Th align="right">{t('target.col_cac')}</Th>
                    <Th align="right">ROMI</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.ads.length === 0 && <TableEmpty colSpan={7} title={t('target.empty')} />}
                  {data.ads.map((a) => (
                    <Tr key={a.adId}>
                      <Td>
                        <div className="font-medium">{a.name}</div>
                        <div className="text-xs text-fg-muted">{[a.campaignName, a.adsetName].filter(Boolean).join(' / ')}</div>
                      </Td>
                      <Td align="right" numeric>{fmtNum(a.spend)}</Td>
                      <Td align="right" numeric>{fmtNum(a.leads)}</Td>
                      <Td align="right" numeric>{fmtNum(a.success)}</Td>
                      <Td align="right" numeric>{fmtNum(a.cpl)}</Td>
                      <Td align="right" numeric>{fmtNum(a.cac)}</Td>
                      <Td align="right" numeric className={romiTone(a.romi)}>{fmtPct(a.romi)}</Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </TableContainer>
          </section>

          <section>
            <h4 className="mb-2 text-sm font-semibold text-fg">
              {t('target.tab_leads')} <span className="font-normal text-fg-muted">({data.leads.length})</span>
            </h4>
            <TableContainer maxHeightClass="max-h-[45vh]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>№</Th>
                    <Th>{t('target.col_date')}</Th>
                    <Th>{t('target.col_name')}</Th>
                    <Th>{t('target.col_phone')}</Th>
                    <Th>{t('target.col_status')}</Th>
                    <Th>{t('target.col_deal')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.leads.length === 0 && <TableEmpty colSpan={6} title={t('target.empty')} />}
                  {data.leads.map((l) => (
                    <Tr key={l.id} clickable onClick={() => onOpenLead(l.id)}>
                      <Td numeric>{l.leadNumber}</Td>
                      <Td numeric className="text-xs">{l.leadAtLabel}</Td>
                      <Td>{l.fullName || '—'}</Td>
                      <Td numeric>{l.phone || '—'}</Td>
                      <Td>
                        <Badge size="sm" tone={statusTone(l.status)}>{t(`target.status_${l.status}`)}</Badge>
                      </Td>
                      <Td className={cn('text-xs', l.crossAgent && 'text-warning')}>
                        {l.deal ? <span className="font-semibold">#{l.deal.dealNumber}</span> : '—'}
                        {l.crossAgent && <div>{l.crossAgent}</div>}
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </TableContainer>
          </section>
        </div>
      ) : null}
    </Modal>
  );
};
