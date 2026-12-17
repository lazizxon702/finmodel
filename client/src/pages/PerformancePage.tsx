import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Gauge } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { LoadingBlock, PageHeader, SegmentedControl } from '../components/ui';
import { type Brief } from '../components/performance/shared';
import { DateRangeFilter, defaultDateRange } from '../components/ui/DateRangeFilter';
import { todayYmd } from '../utils/format';
import { OverviewTab, StaffTab, type OverviewData } from '../components/performance/OverviewTab';
import { FixTab } from '../components/performance/FixTab';
import { PersonDashboard } from '../components/performance/PersonDashboard';

// Samaradorlik (egasi, 16.12.2026). Rahbarlar: umumiy dashbord, xodimlar, fiksa (ADMIN/COO/CFO);
// operator va registrator — faqat o'z dashbordi (/api/performance/me).
const LEAD_ROLES = ['ADMIN', 'COO', 'CFO', 'MANAGER', 'VIEWER'];
const FIX_ROLES = ['ADMIN', 'COO', 'CFO'];

type TabKey = 'overview' | 'staff' | 'fix';

export const PerformancePage: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const role = user?.role || 'OPERATOR';
  const isLead = LEAD_ROLES.includes(role);
  const canFix = FIX_ROLES.includes(role);

  // Davr (egasi, 17.12.2026): istalgan sanalar — bir oy ichida (fiksa oylik hisoblanadi)
  const [range, setRange] = useState(() => defaultDateRange('month'));
  const from = range.startDate || `${todayYmd().slice(0, 7)}-01`;
  const to = range.endDate || todayYmd();
  const ym = from.slice(0, 7);
  const [tab, setTab] = useState<TabKey>('overview');
  const [person, setPerson] = useState<Brief | null>(null);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isLead) return;
    let alive = true;
    setLoading(true);
    setError('');
    axios
      .get('/api/performance/overview', { params: { ym, from, to } })
      .then((res) => alive && setOverview(res.data))
      .catch((e) => alive && (setOverview(null), setError(e?.response?.data?.error || t('perf.load_error'))))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [ym, from, to, isLead, t]);

  const header = (
    <PageHeader
      icon={<Gauge />}
      title={t('title.performance')}
      description={isLead ? t('perf.subtitle') : t('perf.subtitle_me')}
    />
  );

  const crossMonth = !!range.endDate && range.endDate.slice(0, 7) !== from.slice(0, 7);
  const filter = (
    <div className="mb-4 space-y-2">
      <DateRangeFilter value={range} onChange={setRange} modes={['today', 'week', 'month']} />
      {crossMonth && <p className="text-xs text-warning">{t('perf.one_month_hint')}</p>}
    </div>
  );

  if (!isLead) {
    return (
      <div>
        {header}
        {filter}
        <PersonDashboard ym={ym} from={from} to={to} t={t} />
      </div>
    );
  }

  const tabs = [
    { value: 'overview' as const, label: t('perf.tab_overview') },
    { value: 'staff' as const, label: t('perf.tab_staff') },
    ...(canFix ? [{ value: 'fix' as const, label: t('perf.tab_fix') }] : []),
  ];

  let body: React.ReactNode;
  if (person) {
    body = <PersonDashboard ym={ym} from={from} to={to} t={t} userId={person.userId} onBack={() => setPerson(null)} />;
  } else if (tab === 'fix') {
    body = <FixTab ym={ym} from={from} to={to} t={t} />;
  } else if (loading) {
    body = <LoadingBlock />;
  } else if (error || !overview) {
    body = <p className="rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">{error || t('perf.load_error')}</p>;
  } else if (tab === 'staff') {
    body = <StaffTab data={overview} t={t} onOpen={setPerson} />;
  } else {
    body = <OverviewTab data={overview} t={t} onOpen={setPerson} />;
  }

  return (
    <div>
      {header}
      {filter}
      {!person && (
        <div className="mb-4 max-w-full overflow-x-auto">
          <SegmentedControl items={tabs} value={tab} onChange={setTab} />
        </div>
      )}
      {body}
    </div>
  );
};

export default PerformancePage;
