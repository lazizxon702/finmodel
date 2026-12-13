import React, { useState } from 'react';
import axios from 'axios';
import { Lock, RotateCcw } from 'lucide-react';
import { Badge, Button, Field, Input, Textarea, cn } from '../ui';
import { useTranslation } from '../../context/LanguageContext';
import { formatDateTime, formatMoney } from '../../utils/format';
import type { Deal, Role } from '../../types';
import { MONEY_STATUS_TONE, apiError, dealMoney } from './dealUtils';

interface Props {
  deal: Deal;
  role?: Role | null;
  /** Server o'zgargach ro'yxatni qayta yuklash */
  onChanged?: () => void;
}

const FINANCE_ROLES = new Set(['ADMIN', 'CFO']);

/** Pul holati nishoni (Kutilmoqda / Qisman / Keldi / Yopilgan) */
export const MoneyStatusBadge: React.FC<{ deal: Deal; size?: 'sm' | 'md' }> = ({ deal, size = 'sm' }) => {
  const { t } = useTranslation();
  const money = dealMoney(deal);
  if (!money) return null;
  return (
    <Badge tone={MONEY_STATUS_TONE[money.status] || 'neutral'} size={size} title={t('profitTz.money_title')}>
      {t(`profitTz.status.${money.status}`)}
    </Badge>
  );
};

/** "Tekshirish" belgisi: agent bor, lekin agent summasi 0 (masalan #8549) */
export const MoneyCheckBadge: React.FC<{ deal: Deal }> = ({ deal }) => {
  const { t } = useTranslation();
  const money = dealMoney(deal);
  if (!money?.check) return null;
  return (
    <Badge tone="warning" size="sm" variant="solid" title={t('profitTz.check_hint')}>
      {t('profitTz.check')}
    </Badge>
  );
};

const Row: React.FC<{ label: React.ReactNode; children: React.ReactNode; strong?: boolean }> = ({ label, children, strong }) => (
  <div className="flex items-baseline justify-between gap-4 px-3 py-2">
    <dt className="shrink-0 text-fg-muted">{label}</dt>
    <dd className={cn('min-w-0 text-right tabular-nums text-fg', strong && 'font-semibold')}>{children}</dd>
  </div>
);

const signed = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : <span className={v < 0 ? 'text-danger' : 'text-success'}>{formatMoney(v)}</span>;

/**
 * Batafsil oynadagi "Pul holati" bloki: sxema, ulush D, kelgan/qolgan, agent to'lovi, uch xil foyda.
 * ADMIN/CFO: "Farq bilan yopish" / "Qayta ochish" va agent foizini o'zgartirish.
 */
export const DealMoneyBlock: React.FC<Props> = ({ deal, role, onChanged }) => {
  const { t } = useTranslation();
  const money = dealMoney(deal);
  const anyDeal = deal as any;
  const canManage = FINANCE_ROLES.has(String(role || ''));
  const approved = (deal.approvalStatus || 'APPROVED') === 'APPROVED';

  const [closing, setClosing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);

  // Agent foizi (foizda: 10 = 10%); bo'sh — qoidadagi foiz
  const overrideFrac = anyDeal.agentPctOverride === null || anyDeal.agentPctOverride === undefined ? null : Number(anyDeal.agentPctOverride);
  const [pctText, setPctText] = useState(overrideFrac === null ? '' : String(Math.round(overrideFrac * 10000) / 100));
  const [pctReason, setPctReason] = useState('');
  const [pctBusy, setPctBusy] = useState(false);

  if (!money) return null;

  const scheme = money.scheme || anyDeal.shareScheme || null;
  const shareValue = Number(anyDeal.shareValue);
  const counterparty: string = anyDeal.shareCounterparty || '';
  const closedAt: string | null = anyDeal.moneyClosedAt || null;
  const closeNote: string = anyDeal.moneyCloseNote || '';

  const run = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'success', text: okText });
      setClosing(false);
      setNote('');
      onChanged?.();
    } catch (e) {
      setMsg({ tone: 'danger', text: apiError(e, t) });
    } finally {
      setBusy(false);
    }
  };

  const closeWithDiff = () => {
    if (note.trim().length < 3) return setMsg({ tone: 'danger', text: t('profitTz.close_note_required') });
    void run(() => axios.post(`/api/deals/${deal.id}/money-close`, { note: note.trim() }), t('profitTz.closed_done'));
  };
  const reopen = () => {
    if (!window.confirm(t('profitTz.reopen_confirm'))) return;
    void run(() => axios.delete(`/api/deals/${deal.id}/money-close`), t('profitTz.reopened_done'));
  };

  const savePct = async () => {
    const raw = pctText.trim().replace(',', '.');
    const value = raw === '' ? null : Number(raw);
    if (value !== null && (!isFinite(value) || value < 0 || value > 100)) {
      return setMsg({ tone: 'danger', text: t('profitTz.agent_pct_invalid') });
    }
    // Tasdiqlangan chek: server sabab so'raydi (kamida 5 belgi)
    if (approved && pctReason.trim().length < 5) return setMsg({ tone: 'danger', text: t('profitTz.agent_pct_reason_required') });
    setPctBusy(true);
    setMsg(null);
    try {
      await axios.put(`/api/deals/${deal.id}`, {
        agentPctOverride: value,
        ...(approved ? { editReason: pctReason.trim() } : {}),
      });
      setMsg({ tone: 'success', text: t('profitTz.agent_pct_saved') });
      setPctReason('');
      onChanged?.();
    } catch (e: any) {
      const code = e?.response?.data?.code;
      setMsg({ tone: 'danger', text: code === 'AGENT_PAID' ? t('profitTz.agent_paid_error') : apiError(e, t) });
    } finally {
      setPctBusy(false);
    }
  };

  const schemeLabel = scheme ? t(`profitTz.scheme.${scheme}`) : t('profitTz.scheme.none');
  const schemeValue = scheme === 'PERCENT' || scheme === 'MINUS' ? (isFinite(shareValue) && shareValue > 0 ? ` ${Math.round(shareValue * 10000) / 100}%` : '') : '';

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-fg">{t('profitTz.money_title')}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <MoneyStatusBadge deal={deal} size="md" />
          <MoneyCheckBadge deal={deal} />
        </div>
      </div>

      <p className="mb-2 text-xs text-fg-secondary">
        <span className="font-medium text-fg">{schemeLabel + schemeValue}</span>
        {counterparty && <span className="ml-1">· {t('profitTz.counterparty')}: {counterparty}</span>}
      </p>

      <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
        <dl className="divide-y divide-line rounded-control border border-line text-sm">
          <Row
            label={
              <span>
                {t('profitTz.share_d')}
                {money.estimated && (
                  <Badge tone="warning" size="sm" className="ml-1.5" title={t('profitTz.estimated_hint')}>
                    {t('profitTz.estimated')}
                  </Badge>
                )}
              </span>
            }
            strong
          >
            {formatMoney(money.shareAmount)}
          </Row>
          <Row label={t('profitTz.received')}>{formatMoney(money.received)}</Row>
          <Row label={t('profitTz.share_left')}>
            <span className={money.shareLeft > 0 ? 'text-warning' : undefined}>{formatMoney(money.shareLeft)}</span>
          </Row>
          <Row label={t('profitTz.agent_a')}>{formatMoney(Number(deal.agentAmount) || 0)}</Row>
          <Row label={t('profitTz.agent_paid')}>{formatMoney(money.agentPaid)}</Row>
          <Row label={t('profitTz.agent_left')}>
            <span className={money.agentLeft > 0 ? 'text-warning' : undefined}>{formatMoney(money.agentLeft)}</span>
          </Row>
        </dl>
        <dl className="divide-y divide-line rounded-control border border-line text-sm">
          <Row label={t('profitTz.profit_expected')} strong>
            {signed(money.expectedProfit)}
          </Row>
          <Row label={t('profitTz.profit_gross')}>{signed(money.grossProfit)}</Row>
          <Row label={t('profitTz.profit_net')}>{signed(money.netProfit)}</Row>
          {(money.status === 'CLOSED' || money.received > 0) && money.difference !== 0 && (
            <Row label={t('profitTz.difference')}>{signed(money.difference)}</Row>
          )}
          <p className="px-3 py-2 text-[11px] leading-snug text-fg-muted">{t('profitTz.formula')}</p>
        </dl>
      </div>

      {closedAt && (
        <div className="mt-3 flex flex-wrap items-start justify-between gap-2 rounded-control bg-surface-2 px-3 py-2 text-sm">
          <p className="min-w-0 break-words">
            <span className="font-medium text-fg">{t('profitTz.closed_with_diff', { date: formatDateTime(closedAt) })}</span>
            {closeNote && <span className="block text-fg-secondary">{closeNote}</span>}
          </p>
          {canManage && (
            <Button size="sm" variant="secondary" leftIcon={<RotateCcw className="h-4 w-4" />} loading={busy} onClick={reopen}>
              {t('profitTz.reopen')}
            </Button>
          )}
        </div>
      )}

      {canManage && approved && !closedAt && money.status !== 'CLOSED' && (
        <div className="mt-3">
          {!closing ? (
            <Button size="sm" variant="secondary" leftIcon={<Lock className="h-4 w-4" />} onClick={() => setClosing(true)}>
              {t('profitTz.close_diff')}
            </Button>
          ) : (
            <div className="space-y-2 rounded-control border border-line p-3">
              <Field label={t('profitTz.close_note')} required hint={t('profitTz.close_note_hint')}>
                <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setClosing(false)}>
                  {t('common.cancel')}
                </Button>
                <Button size="sm" loading={busy} onClick={closeWithDiff}>
                  {t('profitTz.close_diff')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {canManage && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label={t('profitTz.agent_pct')} className="w-36">
            <Input inputMode="decimal" value={pctText} onChange={(e) => setPctText(e.target.value)} placeholder="—" className="tabular-nums" />
          </Field>
          {approved && (
            <Field label={t('profitTz.agent_pct_reason')} className="min-w-[12rem] flex-1">
              <Input value={pctReason} onChange={(e) => setPctReason(e.target.value)} />
            </Field>
          )}
          <Button variant="secondary" loading={pctBusy} onClick={savePct}>
            {t('common.save')}
          </Button>
          <p className="w-full text-[11px] text-fg-muted">{t('profitTz.agent_pct_hint')}</p>
        </div>
      )}

      {msg && <p className={cn('mt-2 text-xs', msg.tone === 'danger' ? 'text-danger' : 'text-success')}>{msg.text}</p>}
    </section>
  );
};
