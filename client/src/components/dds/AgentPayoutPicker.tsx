import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Badge, Field, SegmentedControl, Select, cn } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatMoney } from '../../utils/format';
import { PayPeriodPicker, usePeriodLabel } from './PayPeriod';
import { DealChecklist, manualTotal, type ChecklistItem } from './DealChecklist';

export interface AgentDeal {
  dealId: string;
  dealNumber: number;
  date: string;
  agencyName: string;
  agentName: string | null;
  storeName: string;
  providerName: string;
  withdrawnLimit: number;
  agentPct: number;
  agentAmount: number;
  paid: number;
  left: number;
  shareReceived: boolean;
  check: boolean;
}

export interface AgentPayoutState {
  agencyId: string;
  dealIds: string[];
  manual: boolean;
  amounts: Record<string, number>;
  onlyReceived: boolean;
  /** Umumiy summa (sukut): chek tanlanmaydi, eng eski chekdan yopiladi (egasi, 25.12.2026) */
  lump: boolean;
  /** Davr; null — to'lov sanasining oyi */
  period: string | null;
}

interface AgentDebt {
  totals: { count: number; expected: number; paid: number; advance: number; debt: number };
  others: { ym: string; debt: number; advance: number }[];
}

export const emptyAgentPayout = (): AgentPayoutState => ({ agencyId: '', dealIds: [], manual: false, amounts: {}, onlyReceived: false, lump: true, period: null });

interface Props {
  value: AgentPayoutState;
  onChange: (p: Partial<AgentPayoutState>) => void;
  /** Yuklangan cheklar (forma tekshiruvi uchun) */
  onDeals: (deals: AgentDeal[]) => void;
  deals: AgentDeal[];
  amount: number;
  /** To'lov sanasining oyi */
  defaultPeriod: string;
  disabled?: boolean;
  error?: string;
}

/** Tanlangan cheklar qoldig'i yig'indisi */
export const agentSelectedLeft = (deals: AgentDeal[], ids: string[]) => deals.filter((d) => ids.includes(d.dealId)).reduce((s, d) => s + d.left, 0);

/**
 * "Agent ulushini to'lash" (kutilgan chiqimlar): agentlik → to'lanmagan agent ulushi bor cheklar.
 * Summa tanlangan cheklar qoldig'idan oshmaydi; qo'lda taqsimlashda yig'indi summaga teng bo'lishi kerak.
 */
export const AgentPayoutPicker: React.FC<Props> = ({ value, onChange, onDeals, deals, amount, defaultPeriod, disabled, error }) => {
  const { t } = useTranslation();
  const [agencies, setAgencies] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [debt, setDebt] = useState<AgentDebt | null>(null);
  const periodLabel = usePeriodLabel();
  const period = value.period || defaultPeriod;

  useEffect(() => {
    axios
      .get('/api/dds/agent-months')
      .then((res) =>
        setAgencies(
          (Array.isArray(res.data?.providers) ? res.data.providers : [])
            .filter((a: any) => a && a.id)
            .map((a: any) => ({ id: String(a.id), name: String(a.name || '') }))
            .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name))
        )
      )
      .catch(() => setLoadError(true));
  }, []);

  useEffect(() => {
    onDeals([]);
    if (!value.agencyId || value.lump) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    axios
      .get('/api/dds/agent-deals', { params: { agencyId: value.agencyId, ...(value.onlyReceived ? { onlyReceived: 1 } : {}) } })
      .then((res) => !cancelled && onDeals(Array.isArray(res.data?.deals) ? res.data.deals : []))
      .catch(() => !cancelled && setLoadError(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.agencyId, value.onlyReceived, value.lump]);

  // Umumiy summa: tanlangan davr bo'yicha agentga qarzimiz
  useEffect(() => {
    setDebt(null);
    if (!value.agencyId || !value.lump) return;
    let cancelled = false;
    setLoadError(false);
    axios
      .get('/api/dds/agent-months', { params: { agencyId: value.agencyId, period } })
      .then((res) => !cancelled && setDebt(res.data))
      .catch(() => !cancelled && setLoadError(true));
    return () => {
      cancelled = true;
    };
  }, [value.agencyId, value.lump, period]);

  const items: ChecklistItem[] = useMemo(
    () =>
      deals.map((d) => ({
        id: d.dealId,
        dealNumber: d.dealNumber,
        date: d.date,
        searchText: [d.agentName, d.storeName, d.providerName].filter(Boolean).join(' '),
        subtitle: [d.agentName, d.storeName, d.providerName].filter(Boolean).join(' · '),
        left: d.left,
        badge: (
          <>
            {d.shareReceived && <Badge size="sm" tone="success">{t('ddsPage.ap_share_received')}</Badge>}
            {d.check && <Badge size="sm" tone="warning">{t('ddsPage.ap_check')}</Badge>}
          </>
        ),
        metrics: [
          { label: t('ddsPage.ap_limit'), value: formatMoney(d.withdrawnLimit) },
          { label: t('ddsPage.ap_pct'), value: `${d.agentPct}%` },
          { label: t('ddsPage.ap_accrued'), value: formatMoney(d.agentAmount) },
          { label: t('ddsPage.ap_paid'), value: formatMoney(d.paid) },
        ],
      })),
    [deals, t]
  );

  const selectedLeft = agentSelectedLeft(deals, value.dealIds);
  const manualSum = manualTotal(value.dealIds, value.amounts);
  const over = amount > selectedLeft + 0.5;
  const agencyName = agencies.find((a) => a.id === value.agencyId)?.name || '';
  const net = debt ? Math.round(debt.totals.debt > 0.5 ? debt.totals.debt : -debt.totals.advance) : 0;
  const after = net - amount;

  return (
    <div className="space-y-3 rounded-control border border-line bg-surface-2/50 p-3">
      <Field label={t('ddsPage.ap_agency')} required htmlFor="dds-ap-agency" error={error || (loadError ? t('common.load_error') : undefined)}>
        <Select
          id="dds-ap-agency"
          value={value.agencyId}
          disabled={disabled}
          onChange={(e) => onChange({ agencyId: e.target.value, dealIds: [], amounts: {}, period: null })}
        >
          <option value="">{t('ddsPage.inc_choose')}</option>
          {agencies.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
      </Field>
      {value.agencyId && (
        <SegmentedControl<'LUMP' | 'DEALS'>
          ariaLabel={t('ddsPage.lump_mode')}
          fullWidth
          value={value.lump ? 'LUMP' : 'DEALS'}
          onChange={(v) => onChange({ lump: v === 'LUMP', dealIds: [], amounts: {} })}
          items={[
            { value: 'LUMP', label: t('ddsPage.lump_on'), disabled },
            { value: 'DEALS', label: t('ddsPage.lump_off'), disabled },
          ]}
        />
      )}
      {value.agencyId && value.lump && (
        <>
          <PayPeriodPicker key={value.agencyId} id="dds-ap-period" required value={period} disabled={disabled} onChange={(p) => onChange({ period: p })} />
          {!debt ? (
            !loadError && <p className="text-xs text-fg-muted">{t('common.loading')}</p>
          ) : (
            <div className="space-y-1 rounded-control border border-line bg-surface px-3 py-2 text-sm">
              <p className="flex justify-between gap-3">
                <span className="text-fg-secondary">
                  {t('agentMonths.accrued')} <span className="text-xs text-fg-muted">· {t('payPeriod.cheques', { count: debt.totals.count })}</span>
                </span>
                <span className="tabular-nums">{formatMoney(debt.totals.expected)}</span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-fg-secondary">{t('agentMonths.paid')}</span>
                <span className="tabular-nums">{formatMoney(debt.totals.paid)}</span>
              </p>
              <p className="flex justify-between gap-3 border-t border-line pt-1">
                <span className="font-medium">{t(net >= 0 ? 'agentMonths.total' : 'agentMonths.total_advance', { name: agencyName })}</span>
                <b className="tabular-nums">{formatMoney(Math.abs(net))}</b>
              </p>
              {amount > 0 && (
                <p className="flex justify-between gap-3">
                  <span className="text-fg-secondary">{t(after >= 0 ? 'ddsPage.lump_left' : 'ddsPage.lump_prepaid_after')}</span>
                  <b className={cn('tabular-nums', after < 0 && 'text-info')}>{formatMoney(Math.abs(after))}</b>
                </p>
              )}
              {debt.others.length > 0 && (
                <details className="border-t border-line pt-1 text-xs text-fg-muted">
                  <summary className="cursor-pointer">{t('payPeriod.others', { amount: formatMoney(debt.others.reduce((s, m) => s + m.debt, 0)) })}</summary>
                  {debt.others.map((m) => (
                    <p key={m.ym} className="flex justify-between gap-3 pl-4 pt-1">
                      <span>{periodLabel(m.ym)}</span>
                      <span className="tabular-nums">{m.debt > 0.5 ? formatMoney(m.debt) : `${t('providerMonths.advance')} ${formatMoney(m.advance)}`}</span>
                    </p>
                  ))}
                </details>
              )}
              <p className="text-xs text-fg-muted">{t('ddsPage.lump_hint')}</p>
            </div>
          )}
        </>
      )}
      {value.agencyId && !value.lump && (
        <>
          <div className="flex flex-wrap items-center gap-4 text-xs text-fg-secondary">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={value.onlyReceived} disabled={disabled} onChange={(e) => onChange({ onlyReceived: e.target.checked, dealIds: [], amounts: {} })} />
              {t('ddsPage.ap_only_received')}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={value.manual} disabled={disabled} onChange={(e) => onChange({ manual: e.target.checked, amounts: {} })} />
              {t('ddsPage.chk_manual')}
            </label>
          </div>
          {loading ? (
            <p className="text-xs text-fg-muted">{t('common.loading')}</p>
          ) : deals.length === 0 ? (
            <p className="text-xs text-fg-muted">{t('ddsPage.ap_empty')}</p>
          ) : (
            <DealChecklist
              name="dds-ap-deal"
              items={items}
              selected={value.dealIds}
              onSelect={(dealIds) => onChange({ dealIds })}
              manual={value.manual}
              amounts={value.amounts}
              onAmounts={(amounts) => onChange({ amounts })}
              disabled={disabled}
            />
          )}
          {value.dealIds.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span>
                {t('ddsPage.ap_selected', { count: value.dealIds.length })}: <b className="tabular-nums">{formatMoney(selectedLeft)}</b>
              </span>
              {amount > 0 && (
                <span className={cn(over && 'font-semibold text-danger')}>
                  {over ? t('ddsPage.ap_over', { left: formatMoney(selectedLeft) }) : t('ddsPage.chk_diff_after', { rest: formatMoney(selectedLeft - amount) })}
                </span>
              )}
              {value.manual && (
                <span className={cn(Math.abs(manualSum - amount) > 0.5 && 'font-semibold text-danger')}>
                  {t('ddsPage.chk_manual_total', { sum: formatMoney(manualSum), amount: formatMoney(amount) })}
                </span>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
