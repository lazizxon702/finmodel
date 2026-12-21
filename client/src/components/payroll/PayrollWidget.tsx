import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { Banknote } from 'lucide-react';
import { Badge, Card, CardHeader, StatCard } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { isPathAllowed } from '../Sidebar';
import { currentYm, money } from '../performance/shared';
import { STATUS_TONE, type PayrollStatus } from './KpiPersonView';

// Bosh dashbord: registratorlar ish haqi (KPI) — joriy oy qisqacha (/api/payroll/brief)
interface Brief {
  ym: string;
  status: PayrollStatus;
  totals: { fix: number; bonusCapped: number; penalties: number; total: number; approved: number; pending: number; errors: number; pendingBonus: number };
  people: { userId: string; fullName: string; total: number; bonusCapped: number; bonusCap: number; approved: number; errors: number }[];
}

export const PayrollWidget: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [data, setData] = useState<Brief | null>(null);
  useEffect(() => {
    let alive = true;
    axios
      .get('/api/payroll/brief', { params: { month: currentYm() } })
      .then((r) => alive && setData(r.data))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, []);
  if (!data || !data.people.length) return null;
  const T0 = data.totals;
  return (
    <Card>
      <CardHeader
        title={t('pay.widget_title')}
        description={t('pay.widget_hint')}
        icon={<Banknote className="h-5 w-5" />}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={STATUS_TONE[data.status]} size="sm">{t(`pay.status_${data.status}`)}</Badge>
            {isPathAllowed(user?.role, '/payroll') && <Link to="/payroll" className="text-sm font-medium text-accent hover:underline">{t('pay.open_payroll')}</Link>}
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard variant="plain" title={t('pay.team_total')} value={money(T0.total)} tone="success" />
        <StatCard variant="plain" title={t('pay.bonus_capped')} value={money(T0.bonusCapped)} hint={t('pay.deals_n', { n: T0.approved })} />
        <StatCard variant="plain" title={t('pay.penalties')} value={T0.penalties ? `−${money(T0.penalties)}` : money(0)} tone={T0.penalties ? 'danger' : 'neutral'} hint={t('pay.errors_n', { n: T0.errors })} />
        <StatCard variant="plain" title={t('pay.pending_title')} value={money(T0.pendingBonus)} hint={t('pay.deals_n', { n: T0.pending })} />
      </div>
      <ul className="mt-3 space-y-2 text-sm">
        {data.people.map((p) => (
          <li key={p.userId} className="flex items-center gap-3">
            <span className="w-28 truncate">{p.fullName}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (p.bonusCapped / Math.max(1, p.bonusCap)) * 100)}%` }} />
            </span>
            <span className="w-28 text-right font-semibold">{money(p.total)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
};
