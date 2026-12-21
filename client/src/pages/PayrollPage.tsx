import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Banknote } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { LoadingBlock, PageHeader, SegmentedControl } from '../components/ui';
import { MonthSwitcher, currentYm } from '../components/performance/shared';
import { KpiPersonView, type PayrollPerson, type PayrollStatus } from '../components/payroll/KpiPersonView';
import { PayrollTeam, type PayrollMonthData } from '../components/payroll/PayrollTeam';
import { KpiSettings } from '../components/payroll/KpiSettings';

// Registratorlar ish haqi KPI (egasi TZ, 21.12.2026).
//   REGISTRATURA — "Mening ish haqim" (/api/payroll/me); CFO/ADMIN — hamma registratorlar, tasdiq, to'lov, sozlamalar.
const FIN_ROLES = ['ADMIN', 'CFO'];
const REFRESH_MS = 60_000;

interface MeData { ym: string; status: PayrollStatus; frozen: boolean; person: PayrollPerson | null }

export const PayrollPage: React.FC = () => {
  const { t, language } = useTranslation();
  const { user } = useAuth();
  const role = user?.role || '';
  const isFin = FIN_ROLES.includes(role);
  const [ym, setYm] = useState(currentYm());
  const [tab, setTab] = useState<'team' | 'settings'>('team');
  const [me, setMe] = useState<MeData | null>(null);
  const [team, setTeam] = useState<PayrollMonthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      setError('');
      try {
        if (isFin) setTeam((await axios.get('/api/payroll', { params: { month: ym } })).data);
        else setMe((await axios.get('/api/payroll/me', { params: { month: ym } })).data);
      } catch (e: any) {
        setError(e?.response?.data?.error || t('pay.load_error'));
      } finally {
        setLoading(false);
      }
    },
    [isFin, ym, t]
  );

  useEffect(() => {
    load();
  }, [load]);
  // Moliyachi chekni tasdiqlasa/rad etsa — sahifa o'zi yangilanadi
  useEffect(() => {
    const id = window.setInterval(() => document.visibilityState === 'visible' && load(true), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [load]);

  let body: React.ReactNode;
  if (isFin && tab === 'settings') body = <KpiSettings t={t} canEdit={role === 'ADMIN'} />;
  else if (loading) body = <LoadingBlock />;
  else if (error) body = <p className="rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">{error}</p>;
  else if (isFin && team) body = <PayrollTeam data={team} t={t} isAdmin={role === 'ADMIN'} reload={() => load(true)} />;
  else if (me?.person) body = <KpiPersonView ym={me.ym} status={me.status} frozen={me.frozen} person={me.person} t={t} />;
  else body = <p className="py-10 text-center text-sm text-fg-muted">{t('pay.no_data_me')}</p>;

  return (
    <div>
      <PageHeader icon={<Banknote />} title={isFin ? t('title.payroll') : t('pay.my_title')} description={isFin ? t('pay.subtitle') : t('pay.subtitle_me')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <MonthSwitcher ym={ym} onChange={setYm} t={t} language={language} />
        {isFin && (
          <SegmentedControl
            items={[
              { value: 'team' as const, label: t('pay.tab_team') },
              { value: 'settings' as const, label: t('pay.tab_settings') },
            ]}
            value={tab}
            onChange={setTab}
          />
        )}
      </div>
      {body}
    </div>
  );
};

export default PayrollPage;
