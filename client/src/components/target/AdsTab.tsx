import React from 'react';
import { Badge, Card, CardHeader, LoadingBlock, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, cn } from '../ui';
import { AdRow, ErrorLine, ExcelButton, Params, T, fmtNum, fmtPct, fmtUsd, romiTone, useMeta } from './shared';

// Qator rangi: CAC yuqori — qizil, agentsiz — to'q sariq, natijasiz — och sariq
const FLAG_ROW: Record<string, string> = {
  CAC_HIGH: 'bg-danger-soft/70',
  NO_AGENT: 'bg-[rgb(255_228_196/0.7)] dark:bg-[rgb(120_60_0/0.35)]',
  NO_RESULT: 'bg-warning-soft/50',
};

export const AdsTab: React.FC<{ params: Params; t: T }> = ({ params, t }) => {
  const { data, loading, error } = useMeta<{ ads: AdRow[] }>('ads', params, t);
  const ads = data?.ads || [];
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <Card padding="none">
          <CardHeader
            bordered
            title={t('target.tab_ads')}
            description={
              <span className="flex flex-wrap gap-2">
                <Badge size="sm" tone="danger">{t('target.flag_CAC_HIGH')}</Badge>
                <Badge size="sm" tone="warning" className="!bg-[rgb(255_228_196)]">{t('target.flag_NO_AGENT')}</Badge>
                <Badge size="sm" tone="warning">{t('target.flag_NO_RESULT')}</Badge>
              </span>
            }
            actions={<ExcelButton path="ads" params={params} t={t} name="target-reklamalar" />}
          />
          <TableContainer bare maxHeightClass="max-h-[70vh]">
            <Table>
              <Thead>
                <Tr>
                  <Th>{t('target.col_campaign')}</Th>
                  <Th>{t('target.col_ad')}</Th>
                  <Th>{t('target.col_agent')}</Th>
                  <Th>{t('target.col_ad_status')}</Th>
                  <Th align="right">{t('target.col_spend_usd')}</Th>
                  <Th align="right">{t('target.col_spend_uzs')}</Th>
                  <Th align="right">{t('target.col_leads')}</Th>
                  <Th align="right">{t('target.col_applications')}</Th>
                  <Th align="right">{t('target.col_approved')}</Th>
                  <Th align="right">{t('target.col_success')}</Th>
                  <Th align="right">{t('target.col_profit')}</Th>
                  <Th align="right">{t('target.col_cpl')}</Th>
                  <Th align="right">{t('target.col_cac')}</Th>
                  <Th align="right">ROMI</Th>
                </Tr>
              </Thead>
              <Tbody>
                {ads.length === 0 && <TableEmpty colSpan={14} title={t('target.empty')} />}
                {ads.map((a) => (
                  <Tr key={a.adId} className={cn(a.flag && FLAG_ROW[a.flag])} title={a.flag ? t(`target.flag_${a.flag}`) : undefined}>
                    <Td className="max-w-[16rem]">
                      <div className="truncate font-medium">{a.campaignName || '—'}</div>
                      {a.adsetName && <div className="truncate text-xs text-fg-muted">{a.adsetName}</div>}
                    </Td>
                    <Td className="max-w-[16rem] truncate">{a.name}</Td>
                    <Td className="whitespace-nowrap">{a.agentName || <span className="text-warning">{t('target.no_agent')}</span>}</Td>
                    <Td className="text-xs text-fg-secondary">{a.status || '—'}</Td>
                    <Td align="right" numeric>{fmtUsd(a.spendCur)}</Td>
                    <Td align="right" numeric>{fmtNum(a.spend)}</Td>
                    <Td align="right" numeric>
                      {fmtNum(a.leads)}
                      {a.metaLeads !== a.leads && <span className="ml-1 text-[11px] text-fg-muted" title={t('target.meta_leads_hint')}>/{fmtNum(a.metaLeads)}</span>}
                    </Td>
                    <Td align="right" numeric>{fmtNum(a.applications)}</Td>
                    <Td align="right" numeric>{fmtNum(a.approved)}</Td>
                    <Td align="right" numeric>{fmtNum(a.success)}</Td>
                    <Td align="right" numeric>{fmtNum(a.profit)}</Td>
                    <Td align="right" numeric>{fmtNum(a.cpl)}</Td>
                    <Td align="right" numeric className={cn(a.flag === 'CAC_HIGH' && 'font-semibold text-danger')}>{fmtNum(a.cac)}</Td>
                    <Td align="right" numeric className={cn('font-semibold', romiTone(a.romi))}>{fmtPct(a.romi)}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </TableContainer>
        </Card>
      ) : null}
    </>
  );
};
