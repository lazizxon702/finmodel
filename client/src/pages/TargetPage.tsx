import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Lock, Target } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { DateRangeFilter, EmptyState, LoadingBlock, PageHeader, SegmentedControl, Select, Tabs, defaultDateRange, type DateRangeValue } from '../components/ui';
import { AdsTab } from '../components/target/AdsTab';
import { AgentCardModal } from '../components/target/AgentCardModal';
import { LeadDetailModal } from '../components/target/LeadDetailModal';
import { LeadsTab } from '../components/target/LeadsTab';
import { LossesTab } from '../components/target/LossesTab';
import { SettingsTab } from '../components/target/SettingsTab';
import { SummaryTab } from '../components/target/SummaryTab';
import { ErrorLine, Params, TargetOptions, apiErr } from '../components/target/shared';

type TabKey = 'agents' | 'ads' | 'leads' | 'losses' | 'settings';
type Ref = { id: string; name: string };

/**
 * Target (Meta Ads agentlar bo'yicha, TZ 15.12.2026): agentlar jadvali, agent kartochkasi, reklamalar, lidlar, yo'qotishlar, sozlamalar.
 * Kirish doirasini server belgilaydi (Jahongir agentligidan tashqaridagilarga 403).
 */
export const TargetPage: React.FC = () => {
  const { t } = useTranslation();
  const [options, setOptions] = useState<TargetOptions | null>(null);
  const [denied, setDenied] = useState(false);
  const [optError, setOptError] = useState('');
  const [optTick, setOptTick] = useState(0);
  const [providers, setProviders] = useState<Ref[]>([]);
  const [stores, setStores] = useState<Ref[]>([]);

  const [tab, setTab] = useState<TabKey>('agents');
  const [range, setRange] = useState<DateRangeValue>(() => defaultDateRange('month'));
  const [mode, setMode] = useState<'lead' | 'deal'>('lead');
  const [agentId, setAgentId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [providerId, setProviderId] = useState('');
  const [storeId, setStoreId] = useState('');

  const [card, setCard] = useState<{ agentId: string | null; name: string } | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [leadsRefresh, setLeadsRefresh] = useState(0);

  useEffect(() => {
    axios
      .get('/api/meta/options')
      .then((r) => setOptions(r.data))
      .catch((e) => {
        if (e?.response?.status === 403) setDenied(true);
        else setOptError(apiErr(e, t('target.load_error')));
      });
  }, [t, optTick]);

  useEffect(() => {
    // Provayder/do'kon filtri uchun spravochnik (ochilmasa — filtrlar yashirin qoladi)
    axios.get('/api/references/providers').then((r) => setProviders(r.data || [])).catch(() => undefined);
    axios.get('/api/references/stores').then((r) => setStores(r.data || [])).catch(() => undefined);
  }, []);

  if (denied) {
    return (
      <div>
        <PageHeader icon={<Target />} title={t('title.target')} />
        <EmptyState icon={<Lock />} title={t('target.denied')} description={t('target.denied_hint')} />
      </div>
    );
  }
  if (!options) {
    return (
      <div>
        <PageHeader icon={<Target />} title={t('title.target')} description={t('target.subtitle')} />
        <ErrorLine text={optError} />
        {!optError && <LoadingBlock />}
      </div>
    );
  }

  const scope = options.scope;
  const params: Params = {
    from: range.startDate || undefined,
    to: range.endDate || undefined,
    mode,
    agentId: agentId || undefined,
    campaignId: campaignId || undefined,
    providerId: providerId || undefined,
    storeId: storeId || undefined,
  };
  const tabs: { value: TabKey; label: string }[] = [
    { value: 'agents', label: t('target.tab_agents') },
    { value: 'ads', label: t('target.tab_ads') },
    { value: 'leads', label: t('target.tab_leads') },
    { value: 'losses', label: t('target.tab_losses') },
    ...(scope.manage ? [{ value: 'settings' as TabKey, label: t('target.tab_settings') }] : []),
  ];
  const showFilters = tab !== 'settings';
  // Agent o'zi — o'zini tanlash ma'nosiz (server baribir o'zinikini qaytaradi)
  const showAgentFilter = options.agents.length > 1;

  return (
    <div>
      <PageHeader icon={<Target />} title={t('title.target')} description={t('target.subtitle')} />
      {showFilters && (
        <div className="mb-4 space-y-2">
          <DateRangeFilter value={range} onChange={setRange} modes={['today', 'week', 'month']} />
          <div className="flex flex-wrap items-center gap-2">
            {tab !== 'leads' && (
              <SegmentedControl
                size="sm"
                items={[
                  { value: 'lead', label: t('target.mode_lead') },
                  { value: 'deal', label: t('target.mode_deal') },
                ]}
                value={mode}
                onChange={setMode}
                ariaLabel={t('target.mode')}
              />
            )}
            {showAgentFilter && (
              <Select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="w-auto" aria-label={t('target.col_agent')}>
                <option value="">{t('target.all_agents')}</option>
                {options.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            )}
            {options.campaigns.length > 0 && (
              <Select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className="w-auto max-w-[16rem]" aria-label={t('target.col_campaign')}>
                <option value="">{t('target.all_campaigns')}</option>
                {options.campaigns.map((c) => (
                  <option key={c.campaignId} value={c.campaignId}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
            {tab !== 'leads' && providers.length > 0 && (
              <Select value={providerId} onChange={(e) => setProviderId(e.target.value)} className="w-auto" aria-label={t('target.provider')}>
                <option value="">{t('target.all_providers')}</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
            {tab !== 'leads' && stores.length > 0 && (
              <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-auto" aria-label={t('target.store')}>
                <option value="">{t('target.all_stores')}</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
        </div>
      )}
      <Tabs items={tabs} value={tab} onChange={setTab} className="mb-4" ariaLabel={t('title.target')} />

      {tab === 'agents' && <SummaryTab params={params} t={t} onOpenAgent={(id, name) => setCard({ agentId: id, name })} />}
      {tab === 'ads' && <AdsTab params={params} t={t} />}
      {tab === 'leads' && <LeadsTab params={params} options={options} t={t} onOpenLead={setLeadId} refreshKey={leadsRefresh} />}
      {tab === 'losses' && <LossesTab params={params} t={t} />}
      {tab === 'settings' && scope.manage && <SettingsTab t={t} onChanged={() => setOptTick((x) => x + 1)} />}

      {card && <AgentCardModal agentId={card.agentId} name={card.name} params={params} t={t} onClose={() => setCard(null)} onOpenLead={setLeadId} />}
      {leadId && <LeadDetailModal leadId={leadId} options={options} t={t} onClose={() => setLeadId(null)} onChanged={() => setLeadsRefresh((x) => x + 1)} />}
    </div>
  );
};

export default TargetPage;
