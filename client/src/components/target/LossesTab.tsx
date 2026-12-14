import React from 'react';
import { Badge, Card, CardHeader, LoadingBlock, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr } from '../ui';
import { ErrorLine, ExcelButton, Params, T, fmtNum, statusTone, useMeta } from './shared';

interface LossesData {
  byAgent: { agentId: string | null; agentName: string; leads: number; noAction: number; noAnswer: number; clientRefused: number; providerRefused: number; duplicate: number; qualifiedNoDeal: number; dealNotSuccess: number }[];
  byCampaign: { campaignId: string; campaignName: string; leads: number; lost: number; clientRefused: number; providerRefused: number; noAnswer: number; duplicate: number }[];
  reasons: { status: string; reason: string; count: number }[];
}

/** Yo'qotish sabablari (TZ 5-ekran): agent, kampaniya va sabablar kesimida */
export const LossesTab: React.FC<{ params: Params; t: T }> = ({ params, t }) => {
  const { data, loading, error } = useMeta<LossesData>('losses', params, t);
  const N = (v: number) => (
    <Td align="right" numeric className={v > 0 ? undefined : 'text-fg-muted'}>
      {fmtNum(v)}
    </Td>
  );
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <div className="space-y-4">
          <Card padding="none">
            <CardHeader bordered title={t('target.losses_by_agent')} actions={<ExcelButton path="losses" params={params} t={t} name="target-yoqotishlar" />} />
            <TableContainer bare>
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('target.col_agent')}</Th>
                    <Th align="right">{t('target.col_leads')}</Th>
                    <Th align="right">{t('target.loss_no_action')}</Th>
                    <Th align="right">{t('target.status_NO_ANSWER')}</Th>
                    <Th align="right">{t('target.status_CLIENT_REFUSED')}</Th>
                    <Th align="right">{t('target.status_PROVIDER_REFUSED')}</Th>
                    <Th align="right">{t('target.status_DUPLICATE')}</Th>
                    <Th align="right">{t('target.loss_qualified_no_deal')}</Th>
                    <Th align="right">{t('target.loss_deal_not_success')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.byAgent.length === 0 && <TableEmpty colSpan={9} title={t('target.empty')} />}
                  {data.byAgent.map((r) => (
                    <Tr key={r.agentId || '__none'}>
                      <Td className="font-medium">{r.agentId ? r.agentName : t('target.no_agent')}</Td>
                      <Td align="right" numeric className="font-semibold">
                        {fmtNum(r.leads)}
                      </Td>
                      {N(r.noAction)}
                      {N(r.noAnswer)}
                      {N(r.clientRefused)}
                      {N(r.providerRefused)}
                      {N(r.duplicate)}
                      {N(r.qualifiedNoDeal)}
                      {N(r.dealNotSuccess)}
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>

          {data.byCampaign.length > 0 && (
            <Card padding="none">
              <CardHeader bordered title={t('target.losses_by_campaign')} />
              <TableContainer bare>
                <Table>
                  <Thead>
                    <Tr>
                      <Th>{t('target.col_campaign')}</Th>
                      <Th align="right">{t('target.col_leads')}</Th>
                      <Th align="right">{t('target.loss_lost')}</Th>
                      <Th align="right">{t('target.status_NO_ANSWER')}</Th>
                      <Th align="right">{t('target.status_CLIENT_REFUSED')}</Th>
                      <Th align="right">{t('target.status_PROVIDER_REFUSED')}</Th>
                      <Th align="right">{t('target.status_DUPLICATE')}</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {data.byCampaign.map((r) => (
                      <Tr key={r.campaignId}>
                        <Td className="font-medium">{r.campaignName}</Td>
                        <Td align="right" numeric className="font-semibold">
                          {fmtNum(r.leads)}
                        </Td>
                        <Td align="right" numeric className="text-danger">
                          {fmtNum(r.lost)}
                        </Td>
                        {N(r.noAnswer)}
                        {N(r.clientRefused)}
                        {N(r.providerRefused)}
                        {N(r.duplicate)}
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </TableContainer>
            </Card>
          )}

          <Card padding="none">
            <CardHeader bordered title={t('target.losses_reasons')} />
            <TableContainer bare>
              <Table>
                <Thead>
                  <Tr>
                    <Th>{t('target.col_status')}</Th>
                    <Th>{t('target.col_reason')}</Th>
                    <Th align="right">{t('target.count')}</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.reasons.length === 0 && <TableEmpty colSpan={3} title={t('target.empty')} />}
                  {data.reasons.map((r, i) => (
                    <Tr key={i}>
                      <Td>
                        <Badge size="sm" tone={statusTone(r.status)}>{t(`target.status_${r.status}`)}</Badge>
                      </Td>
                      <Td>{r.reason}</Td>
                      <Td align="right" numeric className="font-semibold">
                        {fmtNum(r.count)}
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </TableContainer>
          </Card>
        </div>
      ) : null}
    </>
  );
};
