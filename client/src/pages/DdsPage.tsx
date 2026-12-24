import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowDownUp,
  ArrowUpRight,
  Building,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  BookUser,
  CreditCard,
  Layers,
  Lock,
  Pencil,
  PieChart,
  Plus,
  SlidersHorizontal,
  Receipt,
  RefreshCw,
  Scale,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DateRangeFilter,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Select,
  StatCard,
  Table,
  TableContainer,
  TableEmpty,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  cn,
  defaultDateRange,
  type DateRangeValue,
  type Tone,
} from '../components/ui';
import { apiErrorMessage, periodLabel, rangeParams } from '../components/dashboard/period';
import { CheckTransferModal, type CheckTransferResult } from '../components/dds/CheckTransferModal';
import { DdsFormModal } from '../components/dds/DdsFormModal';
import { CashOpeningModal } from '../components/dds/CashOpeningModal';
import { DayCloseModal } from '../components/dds/DayCloseModal';
import { usePeriodLabel } from '../components/dds/PayPeriod';
import { IncomeDirectoryModal } from '../components/dds/IncomeDirectoryModal';
import { DdsEditModal } from '../components/dds/DdsEditModal';
import { DdsCriteriaModal } from '../components/dds/DdsCriteriaModal';
import {
  DDS_ACCOUNTS,
  DDS_CHECK_TRANSFER_ROLES,
  DDS_DELETE_ROLES,
  DDS_SOURCES,
  DDS_SYNC_ROLES,
  DDS_WRITE_ROLES,
  DEFAULT_CATEGORIES,
  type DdsBalances,
  type DdsSource,
} from '../components/dds/constants';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { useRealtime } from '../context/SocketContext';
import { DdsTransaction } from '../types';
import { formatDateTime, formatMoney, formatNumber, formatPercent } from '../utils/format';

const SOURCE_TONE: Record<DdsSource, Tone> = {
  MANUAL: 'neutral',
  DEAL_CHECK: 'info',
  TRUST_PAYMENT: 'brand',
  STORE_PAYMENT: 'success',
  QODIR_PAYMENT: 'success',
  SYNC: 'warning',
};

interface Notice {
  tone: 'success' | 'danger';
  text: string;
}

/** Bog'langan cheklar ro'yxati: umumiy summa yuzlab chekni yopishi mumkin — ko'pi bilan 10 tasi ko'rsatiladi */
const dealList = (links: { dealNumber?: number | null }[]) => {
  const nums = links.filter((l) => l.dealNumber).map((l) => '#' + l.dealNumber);
  return nums.length > 10 ? `${nums.slice(0, 10).join(', ')} … +${nums.length - 10}` : nums.join(', ');
};

export const DdsPage: React.FC = () => {
  const { user } = useAuth();
  const { t, language } = useTranslation();
  const payPeriodLabel = usePeriodLabel();
  const role = user?.role || '';
  const isAdmin = role === 'ADMIN';
  const canWrite = DDS_WRITE_ROLES.includes(role);
  const canDelete = DDS_DELETE_ROLES.includes(role);
  const canSync = DDS_SYNC_ROLES.includes(role);
  const canTransferChecks = DDS_CHECK_TRANSFER_ROLES.includes(role);

  const [transactions, setTransactions] = useState<DdsTransaction[]>([]);
  const [totalOnServer, setTotalOnServer] = useState(0);
  const [summary, setSummary] = useState<any>(null);
  const [balances, setBalances] = useState<DdsBalances | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Filtrlar
  // Davr: standart "Hammasi" (sana chegarasiz) — avvalgi ko'rinish saqlanadi; "dan–gacha" qo'lda tanlanadi
  const [range, setRange] = useState<DateRangeValue>(() => defaultDateRange('month'));
  const [typeFilter, setTypeFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [showCategoryBreakdown, setShowCategoryBreakdown] = useState(false);

  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);

  // Modallar
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [checkTransferOpen, setCheckTransferOpen] = useState(false);
  const [openingOpen, setOpeningOpen] = useState(false);
  const [dayCloseOpen, setDayCloseOpen] = useState(false);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [reviewOnly, setReviewOnly] = useState(false);
  // Tahrirlash va qo'shimcha mezonlar (egasi, 15.12.2026)
  const [editTarget, setEditTarget] = useState<DdsTransaction | null>(null);
  const [criteriaOpen, setCriteriaOpen] = useState(false);
  const canConfirm = role === 'ADMIN' || role === 'CFO';
  const canCloseDay = ['ADMIN', 'CFO', 'CASHIER', 'MANAGER'].includes(role || '');
  const canSetOpening = role === 'ADMIN' || role === 'CFO';
  const [syncingDds, setSyncingDds] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DdsTransaction | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearCode, setClearCode] = useState('');
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  const requestId = useRef(0);

  // Qidiruv matni yozib bo'lingach so'rov yuboriladi (har harfda emas)
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchCategories = useCallback(async () => {
    try {
      const res = await axios.get('/api/dds/categories');
      if (Array.isArray(res.data) && res.data.length > 0) {
        // Server ro'yxati oldinda (tizim kategoriyalari boshida), so'ng boshlang'ich ro'yxatdan yetishmaganlari
        setCategories((prev) => Array.from(new Set<string>([...res.data, ...prev])));
      }
    } catch {
      // Kategoriyalar yuklanmasa boshlang'ich ro'yxat bilan ishlayveradi
    }
  }, []);

  // silent = true — real vaqt hodisasi yoki saqlashdan keyingi jim yangilash (jadval o'chib-yonmaydi)
  const fetchDdsData = useCallback(
    async (silent = false) => {
      const id = ++requestId.current;
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        // Davr (startDate/endDate) ikkala so'rovga ham yuboriladi; bo'sh sana — chegarasiz
        const dateParams = rangeParams(range);
        const [txRes, sumRes] = await Promise.all([
          axios.get('/api/dds', {
            params: {
              ...dateParams,
              type: typeFilter || undefined,
              account: accountFilter || undefined,
              source: sourceFilter || undefined,
              search: search || undefined,
              review: reviewOnly ? 1 : undefined,
              limit: 500,
              sortOrder: 'desc',
            },
          }),
          axios.get('/api/dds/summary', { params: dateParams }),
        ]);
        if (id !== requestId.current) return; // eskirgan javob

        const rows: DdsTransaction[] = (txRes.data.transactions || []).filter(
          (tx: DdsTransaction) => Number(tx.amount) > 0 || (tx.description && tx.description.trim() !== '')
        );
        setTransactions(rows);
        setTotalOnServer(Number(txRes.data.pagination?.total) || rows.length);
        setSummary(sumRes.data);
        if (sumRes.data?.balances) setBalances(sumRes.data.balances);
        setLoadError(null);
      } catch (err) {
        if (id !== requestId.current || silent) return;
        setLoadError(apiErrorMessage(err, t('common.load_error')));
      } finally {
        if (id === requestId.current && !silent) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [typeFilter, accountFilter, sourceFilter, search, reviewOnly, range.startDate, range.endDate]
  );

  useEffect(() => {
    fetchDdsData();
  }, [fetchDdsData]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  useRealtime('dds:updated', () => {
    fetchDdsData(true);
    fetchCategories();
  });

  const handleSyncDdsFromSheets = async () => {
    if (syncingDds) return;
    setSyncingDds(true);
    setNotice(null);
    try {
      const res = await axios.post('/api/sync/dds');
      setNotice({
        tone: 'success',
        text: t('ddsPage.sync_done', {
          count: formatNumber(res.data?.importedCount),
          income: formatMoney(res.data?.totalIncome),
          expense: formatMoney(res.data?.totalExpense),
          net: formatMoney(res.data?.netCashflow),
        }),
      });
      fetchDdsData(true);
      fetchCategories();
    } catch (err) {
      setNotice({ tone: 'danger', text: `${t('ddsPage.sync_error')}: ${apiErrorMessage(err, t('errors.server'))}` });
    } finally {
      setSyncingDds(false);
    }
  };

  const handleEdited = (result: { tx: DdsTransaction; balances: DdsBalances; changed: string[] }) => {
    if (result?.balances) setBalances(result.balances);
    setNotice({ tone: 'success', text: result.changed?.length ? t('ddsEdit.saved', { tx: result.tx.txNumber }) : t('ddsEdit.nothing') });
    fetchDdsData(true);
  };

  const handleCreated = (created: any) => {
    setIsFormOpen(false);
    // Javobdagi yangi qoldiqlar darhol ko'rsatiladi; ro'yxat fon rejimida yangilanadi
    if (created?.balances) setBalances(created.balances);
    setNotice({
      tone: 'success',
      text: created?.buyerName
        ? t('ddsPage.saved_buyer', { name: created.buyerName, amount: formatMoney((created.debtBefore || 0) - (created.debtAfter || 0)), left: formatMoney(created.debtAfter || 0) })
        : created?.trust
        ? t('ddsPage.saved_trust', { tx: created.txNumber, balance: formatMoney(created.trust.balance) })
        : created?.linked?.agentDeals > 0
        ? t('ddsPage.saved_agent', { tx: created.txNumber, count: created.linked.agentDeals })
        : created?.linked?.debtLeft != null
        ? created.linked.advance > 0
          ? t('ddsPage.saved_lump_prepaid', { tx: created.txNumber, month: payPeriodLabel(created.linked.payMonth), advance: formatMoney(created.linked.advance) })
          : t('ddsPage.saved_lump', { tx: created.txNumber, month: payPeriodLabel(created.linked.payMonth), left: formatMoney(created.linked.debtLeft) })
        : created?.linked?.advance > 0
        ? t('ddsPage.saved_advance', { tx: created.txNumber, deals: created.linked.deals || 0, advance: formatMoney(created.linked.advance) })
        : t('ddsPage.saved', { tx: created?.txNumber || '' }),
    });
    if (created?.categoryName) setCategories((prev) => Array.from(new Set([...prev, created.categoryName])));
    fetchDdsData(true);
  };

  // Moliyachi tasdig'i: "tasdiq kutmoqda" belgisi olinadi
  const confirmTx = async (tx: DdsTransaction) => {
    try {
      await axios.post(`/api/dds/${tx.id}/confirm`);
      setTransactions((prev) => prev.map((x) => (x.id === tx.id ? { ...x, needsReview: false } : x)));
      setNotice({ tone: 'success', text: t('ddsPage.review_confirmed') });
    } catch (err) {
      setNotice({ tone: 'danger', text: apiErrorMessage(err, t('common.save_error')) });
    }
  };

  // Asos faylini yangi oynada ochish (token sarlavhada ketishi uchun blob orqali)
  const openProof = async (tx: DdsTransaction) => {
    try {
      const list = await axios.get(`/api/dds/${tx.id}/attachments`);
      const first = list.data?.attachments?.[0];
      if (!first) return;
      const file = await axios.get(`/api/dds/attachments/${first.id}`, { responseType: 'blob' });
      const url = URL.createObjectURL(file.data);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setNotice({ tone: 'danger', text: apiErrorMessage(err, t('common.load_error')) });
    }
  };

  // Cheklar DDS'ga yozilgach: oyna ochiq qoladi (natijani ko'rsatadi), sahifa esa fon rejimida yangilanadi
  const handleChecksApplied = (result: CheckTransferResult) => {
    if (result?.balances) setBalances(result.balances);
    setNotice({
      tone: result.failed.length > 0 ? 'danger' : 'success',
      text:
        t('ddsPage.ct_done', {
          created: formatNumber(result.created),
          skipped: formatNumber(result.skipped),
          total: formatMoney(result.total),
        }) + (result.failed.length > 0 ? ` ${t('ddsPage.ct_failed_title', { count: formatNumber(result.failed.length) })}` : ''),
    });
    fetchDdsData(true);
    fetchCategories();
  };

  const [stornoReason, setStornoReason] = useState('');
  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      // Kirim o'chirilmaydi — storno (teskari yozuv, sabab bilan); chiqim avvalgidek o'chiriladi
      const isIncomeRow = deleteTarget.type === 'INCOME' && !deleteTarget.transferPairId;
      const res = isIncomeRow
        ? await axios.post(`/api/dds/${deleteTarget.id}/storno`, { reason: stornoReason.trim() })
        : await axios.delete(`/api/dds/${deleteTarget.id}`);
      if (res.data?.balances) setBalances(res.data.balances);
      const goneIds: string[] = Array.isArray(res.data?.deletedIds) ? res.data.deletedIds : [deleteTarget.id];
      if (!isIncomeRow) setTransactions((prev) => prev.filter((tx) => !goneIds.includes(tx.id)));
      setStornoReason('');
      setNotice({ tone: 'success', text: t(isIncomeRow ? 'ddsPage.storno_done' : 'ddsPage.deleted', { tx: deleteTarget.txNumber }) });
      setDeleteTarget(null);
      fetchDdsData(true);
    } catch (err) {
      setDeleteError(apiErrorMessage(err, t('common.delete_error')));
    } finally {
      setDeleting(false);
    }
  };

  const handleClearAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (clearing || !clearCode) return;
    setClearing(true);
    setClearError(null);
    try {
      // Kod serverda tekshiriladi; faqat ADMIN roli bajara oladi
      const res = await axios.delete('/api/dds/all', { data: { confirmCode: clearCode } });
      if (res.data?.balances) setBalances(res.data.balances);
      setClearOpen(false);
      setClearCode('');
      setNotice({ tone: 'success', text: t('ddsPage.cleared') });
      fetchDdsData(true);
    } catch (err) {
      setClearError(apiErrorMessage(err, t('ddsPage.clear_error')));
    } finally {
      setClearing(false);
    }
  };

  const resetFilters = () => {
    setRange(defaultDateRange('month'));
    setTypeFilter('');
    setAccountFilter('');
    setSourceFilter('');
    setSearchInput('');
    setSearch('');
  };

  // Joriy filtr bo'yicha ko'rsatilgan yozuvlar aylanmasi
  const totalCount = transactions.length;
  // Storno qilingan yozuv va uning teskari yozuvi, ichki o'tkazma — aylanmaga kirmaydi (server /summary bilan bir xil;
  // egasi, 21.12.2026: "storno qilinganda umumiydan kamaymayapti")
  const liveTx = transactions.filter((tx) => !tx.stornedAt && !tx.stornoOfId && !tx.transferPairId);
  const filteredIncome = liveTx.filter((tx) => tx.type === 'INCOME').reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const filteredExpense = liveTx.filter((tx) => tx.type === 'EXPENSE').reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const filteredNetFlow = filteredIncome - filteredExpense;
  const avgCheck = totalCount > 0 ? Math.round((filteredIncome + filteredExpense) / totalCount) : 0;

  const hasDateFilter = !!(range.startDate || range.endDate);
  const hasFilters = !!(typeFilter || accountFilter || sourceFilter || searchInput || hasDateFilter);
  const colCount = canDelete ? 10 : 9;
  const breakdown: any[] = summary?.categoriesBreakdown || [];

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        icon={<ArrowDownUp />}
        title={t('ddsPage.title')}
        description={t('ddsPage.subtitle')}
        actions={
          <>
            {canSync && (
              <Button
                variant="secondary"
                onClick={handleSyncDdsFromSheets}
                loading={syncingDds}
                leftIcon={<RefreshCw className="h-4 w-4" />}
                title={t('ddsPage.sync_hint')}
              >
                {t('ddsPage.sync')}
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => setShowCategoryBreakdown((v) => !v)}
              aria-expanded={showCategoryBreakdown}
              leftIcon={<PieChart className="h-4 w-4" />}
              rightIcon={showCategoryBreakdown ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            >
              {t('ddsPage.breakdown')}
            </Button>
            {canCloseDay && (
              <Button variant="secondary" onClick={() => setDayCloseOpen(true)} leftIcon={<Lock className="h-4 w-4" />}>
                {t('ddsPage.day_close_btn')}
              </Button>
            )}
            {canConfirm && (
              <Button variant="secondary" onClick={() => setCriteriaOpen(true)} leftIcon={<SlidersHorizontal className="h-4 w-4" />}>
                {t('ddsEdit.criteria_btn')}
              </Button>
            )}
            {canWrite && (
              <Button variant="secondary" onClick={() => setDirectoryOpen(true)} leftIcon={<BookUser className="h-4 w-4" />}>
                {t('ddsPage.debt_cards_btn')}
              </Button>
            )}
            <Button variant={reviewOnly ? 'primary' : 'secondary'} onClick={() => setReviewOnly((v) => !v)} aria-pressed={reviewOnly}>
              {t('ddsPage.review_filter')}
            </Button>
            {canTransferChecks && (
              <Button variant="secondary" onClick={() => setCheckTransferOpen(true)} leftIcon={<Receipt className="h-4 w-4" />}>
                {t('ddsPage.check_transfer')}
              </Button>
            )}
            {isAdmin && (
              <Button
                variant="ghost"
                className="text-danger hover:bg-danger-soft hover:text-danger"
                onClick={() => {
                  setClearCode('');
                  setClearError(null);
                  setClearOpen(true);
                }}
                leftIcon={<Trash2 className="h-4 w-4" />}
              >
                {t('ddsPage.clear_all')}
              </Button>
            )}
            {canWrite && (
              <Button onClick={() => setIsFormOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
                {t('ddsPage.add')}
              </Button>
            )}
          </>
        }
      />

      {notice && (
        <div
          role={notice.tone === 'danger' ? 'alert' : 'status'}
          className={cn(
            'flex items-start gap-2.5 rounded-card border border-line px-4 py-3 text-sm',
            notice.tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'
          )}
        >
          {notice.tone === 'danger' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <p className="min-w-0 flex-1">{notice.text}</p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label={t('common.close')}
            className="-my-1.5 -mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-control hover:bg-surface/40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Hisob qoldiqlari — AccountBalance (haqiqiy joriy qoldiq, filtrga bog'liq emas) */}
      <section aria-label={t('ddsPage.balances_title')} className="space-y-2">
        {/* Oy boshidagi qoldiq — ko'zga tashlanadigan qator. Kassa shu sanadan hisoblanadi: hozirgi qoldiq = shu summa + keyingi yozuvlar */}
        {summary?.cashStart && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-card border border-line bg-surface px-4 py-3">
            <div className="min-w-[12rem] max-w-sm">
              <div className="text-sm font-semibold text-fg">
                {t('ddsPage.opening_strip_title', { date: String(summary.cashStart).split('-').reverse().join('.') })}
              </div>
              <div className="text-[11px] text-fg-muted">{t('ddsPage.opening_strip_hint')}</div>
            </div>
            {(
              [
                ['CASH', t('ddsPage.balance_cash')],
                ['BANK_CARD', t('ddsPage.balance_card')],
                ['SETTLEMENT_ACCOUNT', t('ddsPage.balance_settlement')],
              ] as const
            ).map(([k, label]) => (
              <div key={k}>
                <div className="text-[11px] text-fg-muted">{label}</div>
                <div className="font-semibold tabular-nums text-fg">{formatMoney(summary.opening?.[k] || 0)}</div>
              </div>
            ))}
            <div>
              <div className="text-[11px] text-fg-muted">{t('ddsPage.balance_total')}</div>
              <div className="text-lg font-bold tabular-nums text-fg">
                {formatMoney((summary.opening?.CASH || 0) + (summary.opening?.BANK_CARD || 0) + (summary.opening?.SETTLEMENT_ACCOUNT || 0))}
              </div>
            </div>
            {canSetOpening && (
              <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setOpeningOpen(true)}>
                {t('ddsPage.opening_change')}
              </Button>
            )}
          </div>
        )}
        {summary?.cashStart && <div className="pt-1 text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('ddsPage.current_title')}</div>}
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          <StatCard title={t('ddsPage.balance_cash')} value={formatMoney(balances?.CASH)} icon={<Wallet />} tone="info" />
          <StatCard title={t('ddsPage.balance_card')} value={formatMoney(balances?.BANK_CARD)} icon={<CreditCard />} tone="violet" />
          <StatCard title={t('ddsPage.balance_settlement')} value={formatMoney(balances?.SETTLEMENT_ACCOUNT)} icon={<Building />} tone="brand" />
          <StatCard
            title={t('ddsPage.balance_total')}
            value={formatMoney(balances?.total)}
            icon={<Scale />}
            tone="success"
            className="border-line-strong"
          />
        </div>
        {summary && summary.balancesInSync === false && (
          <p className="flex items-start gap-2 rounded-control bg-warning-soft px-3 py-2 text-xs text-warning">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{t('ddsPage.balances_drift', { diff: formatMoney(summary.balanceDrift?.total) })}</span>
          </p>
        )}
      </section>

      {/* Ko'rsatilgan yozuvlar aylanmasi */}
      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <StatCard title={t('ddsPage.flow_income')} value={formatMoney(filteredIncome)} tone="success" icon={<ArrowDownLeft />} />
        <StatCard title={t('ddsPage.flow_expense')} value={formatMoney(filteredExpense)} tone="danger" icon={<ArrowUpRight />} />
        <StatCard
          title={t('ddsPage.flow_net')}
          value={formatMoney(filteredNetFlow)}
          tone={filteredNetFlow < 0 ? 'danger' : 'brand'}
          hint={t('ddsPage.flow_net_hint')}
          icon={<ArrowDownUp />}
        />
        <StatCard
          title={t('ddsPage.flow_count')}
          value={formatNumber(totalCount)}
          hint={t('ddsPage.flow_avg', { value: formatMoney(avgCheck) })}
          icon={<Layers />}
          tone="violet"
        />
      </div>

      {showCategoryBreakdown && (
        <Card>
          <CardHeader title={t('ddsPage.breakdown_title')} description={t('ddsPage.breakdown_count', { count: breakdown.length, period: periodLabel(range, t) })} />
          {breakdown.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('ddsPage.breakdown_empty')}</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {breakdown.map((cat) => (
                <div key={cat.categoryName} className="rounded-control border border-line bg-surface-2 p-3">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate font-medium text-fg" title={cat.categoryName}>
                      {cat.categoryName}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-fg">{formatMoney(cat.amount)}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-fg-muted">
                    <span>{cat.expenseType ? t(`ddsPage.class_${cat.expenseType}`) : cat.classification}</span>
                    <span className="tabular-nums">{formatPercent(cat.sharePct)}</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface" aria-hidden="true">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (cat.sharePct || 0) * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <Card padding="none">
        {/* Davr filtri (dan–gacha): tez tugmalar + qo'lda sana oralig'i; tor ekranda qatorga sinadi */}
        <div className="border-b border-line px-4 py-3 sm:px-5">
          <DateRangeFilter value={range} onChange={setRange} />
        </div>
        {/* Qidiruv va filtrlar */}
        <div className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:px-5 xl:flex-row xl:items-center">
          <div className="min-w-0 flex-1">
            <Input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('ddsPage.search_placeholder')}
              aria-label={t('ddsPage.search_placeholder')}
              leftIcon={<Search />}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:grid-cols-3 xl:flex xl:w-auto">
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label={t('common.type')} className="xl:w-40">
              <option value="">{t('ddsPage.filter_all_types')}</option>
              <option value="INCOME">{t('common.income')}</option>
              <option value="EXPENSE">{t('common.expense')}</option>
            </Select>
            <Select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              aria-label={t('accounts.label')}
              className="xl:w-44"
            >
              <option value="">{t('ddsPage.filter_all_accounts')}</option>
              {DDS_ACCOUNTS.map((a) => (
                <option key={a} value={a}>
                  {t(`accounts.${a}`)}
                </option>
              ))}
            </Select>
            <Select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label={t('ddsPage.col_source')}
              className="xl:w-40"
            >
              <option value="">{t('ddsPage.filter_all_sources')}</option>
              {DDS_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {t(`ddsPage.source_${s}`)}
                </option>
              ))}
            </Select>
          </div>
          {hasFilters && (
            <Button variant="ghost" onClick={resetFilters} leftIcon={<X className="h-4 w-4" />}>
              {t('common.clear_filter')}
            </Button>
          )}
        </div>

        {loading && transactions.length === 0 && !loadError ? (
          <LoadingBlock label={t('common.loading')} />
        ) : loadError ? (
          <EmptyState
            icon={<AlertCircle />}
            title={t('common.load_error')}
            description={loadError}
            action={
              <Button variant="secondary" onClick={() => fetchDdsData()}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : (
          <TableContainer bare maxHeightClass="max-h-[70vh]">
            <Table>
              <Thead>
                <Tr>
                  <Th>{t('ddsPage.col_tx')}</Th>
                  <Th>{t('ddsPage.col_datetime')}</Th>
                  <Th>{t('common.type')}</Th>
                  <Th>{t('accounts.label')}</Th>
                  <Th>{t('common.category')}</Th>
                  <Th>{t('ddsPage.col_source')}</Th>
                  <Th>{t('ddsPage.col_person')}</Th>
                  <Th align="right">{t('common.amount')}</Th>
                  <Th>{t('common.comment')}</Th>
                  {canDelete && <Th align="center">{t('common.actions')}</Th>}
                </Tr>
              </Thead>
              <Tbody>
                {transactions.length === 0 && (
                  <TableEmpty
                    colSpan={colCount}
                    icon={<ArrowDownUp />}
                    title={hasFilters ? t('ddsPage.empty_filtered') : t('ddsPage.empty')}
                    description={!hasFilters && canWrite ? t('ddsPage.empty_hint') : undefined}
                  />
                )}
                {transactions.map((tx) => {
                  const isIncome = tx.type === 'INCOME';
                  const source = (tx.source || 'MANUAL') as DdsSource;
                  return (
                    <Tr key={tx.id}>
                      <Td numeric className="font-medium text-fg-secondary">
                        {tx.txNumber}
                        {tx.correctsId && (
                          <span className="ml-1.5 inline-block rounded-full bg-info-soft px-1.5 py-0.5 align-middle text-[10px] font-semibold text-info">
                            {t('periods.correction')}
                          </span>
                        )}
                        {tx.isLate && (
                          <span title={tx.lateReason || undefined} className="ml-1.5 inline-block rounded-full bg-warning-soft px-1.5 py-0.5 align-middle text-[10px] font-semibold text-warning">
                            {t('periods.late')}
                          </span>
                        )}
                      </Td>
                      <Td numeric className="text-fg-secondary">
                        {tx.dateTimeLabel || formatDateTime(tx.dateTime)}
                      </Td>
                      <Td>
                        <Badge tone={isIncome ? 'success' : 'danger'} size="sm">
                          {isIncome ? t('common.income') : t('common.expense')}
                        </Badge>
                      </Td>
                      <Td className="whitespace-nowrap">{t(`accounts.${tx.account}`)}</Td>
                      <Td className="whitespace-nowrap font-medium">{tx.categoryName}</Td>
                      <Td>
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <Badge tone={SOURCE_TONE[source] || 'neutral'} size="sm">
                            {t(`ddsPage.source_${source}`)}
                          </Badge>
                          {tx.deal && (
                            <span className="text-xs tabular-nums text-fg-muted">{t('ddsPage.deal_no', { number: tx.deal.dealNumber })}</span>
                          )}
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap text-fg-secondary">{tx.sourcePerson || '-'}</Td>
                      <Td align="right" numeric className={cn('font-semibold', isIncome ? 'text-success' : 'text-fg')}>
                        {isIncome ? '+' : '−'}
                        {formatMoney(tx.amount)}
                        {tx.currency === 'USD' && tx.amountCurrency ? (
                          <span className="block text-[11px] font-normal text-fg-muted">
                            {formatNumber(tx.amountCurrency)} $ × {formatNumber(tx.rate || 0)}
                          </span>
                        ) : null}
                        {(tx.stornedAt || tx.stornoOfId) && (
                          <span className="block text-[11px] font-semibold text-warning" title={tx.stornoReason || undefined}>
                            {t(tx.stornedAt ? 'ddsPage.storno_badge' : 'ddsPage.storno_row')}
                          </span>
                        )}
                        {tx.needsReview && (
                          <span className="block text-[11px] font-semibold text-warning" title={tx.reviewReason || undefined}>
                            {t('ddsPage.review_badge')}
                            {canConfirm && (
                              <button type="button" className="ml-1.5 font-semibold text-accent hover:underline" onClick={() => confirmTx(tx)}>
                                {t('ddsPage.review_confirm')}
                              </button>
                            )}
                          </span>
                        )}
                      </Td>
                      <Td className="max-w-[18rem] text-fg-muted">
                        <span className="block truncate" title={tx.description || ''}>
                          {tx.description || '-'}
                        </span>
                        {tx.needsReview && tx.reviewReason && <span className="block truncate text-[11px] text-warning" title={tx.reviewReason}>{tx.reviewReason}</span>}
                        {tx.payMonth && <span className="block text-[11px] font-medium text-fg-secondary">{t('payPeriod.row', { period: payPeriodLabel(tx.payMonth) })}</span>}
                        {(tx.links || []).some((l) => l.dealNumber) && (
                          <span className="block truncate text-[11px] tabular-nums text-fg-secondary">
                            {t('ddsPage.linked_deals', { list: dealList(tx.links || []) })}
                          </span>
                        )}
                        {(tx.extra || []).length > 0 && (
                          <span className="mt-0.5 flex flex-wrap gap-1">
                            {(tx.extra || []).map((e) => (
                              <span key={e.id} className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[11px] text-fg-secondary" title={e.name}>
                                {e.name}: {e.value}
                              </span>
                            ))}
                          </span>
                        )}
                        {(tx.attachmentCount || 0) > 0 && (
                          <button type="button" className="text-[11px] font-semibold text-accent hover:underline" onClick={() => openProof(tx)}>
                            {t('ddsPage.proof_open')}
                          </button>
                        )}
                      </Td>
                      {canDelete && (
                        <Td align="center" className="whitespace-nowrap">
                          {canConfirm && !(tx.stornedAt || tx.stornoOfId || tx.transferPairId) && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={t('ddsEdit.aria', { tx: tx.txNumber })}
                              title={t('ddsEdit.btn')}
                              onClick={() => setEditTarget(tx)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                          )}
                          {!(tx.stornedAt || tx.stornoOfId) && <Button
                            variant="ghost"
                            size="icon"
                            className="text-danger hover:bg-danger-soft hover:text-danger"
                            aria-label={t('ddsPage.delete_aria', { tx: tx.txNumber })}
                            title={t('common.delete')}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(tx);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>}
                        </Td>
                      )}
                    </Tr>
                  );
                })}
              </Tbody>
            </Table>
          </TableContainer>
        )}

        {!loadError && totalCount > 0 && (
          <p className="border-t border-line px-4 py-2.5 text-xs tabular-nums text-fg-muted sm:px-5">
            {totalOnServer > totalCount
              ? t('ddsPage.rows_partial', { shown: formatNumber(totalCount), total: formatNumber(totalOnServer) })
              : t('ddsPage.rows', { count: formatNumber(totalCount) })}
          </p>
        )}
      </Card>

      <DdsFormModal
        open={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        categories={categories}
        defaultPerson={user?.fullName || ''}
        onSaved={handleCreated}
      />

      <DayCloseModal open={dayCloseOpen} onClose={() => setDayCloseOpen(false)} role={role || ''} onChanged={() => fetchDdsData(true)} />
      <IncomeDirectoryModal open={directoryOpen} onClose={() => setDirectoryOpen(false)} canEdit={canConfirm} />
      <DdsEditModal tx={editTarget} onClose={() => setEditTarget(null)} onSaved={handleEdited} />
      {canConfirm && <DdsCriteriaModal open={criteriaOpen} onClose={() => setCriteriaOpen(false)} />}

      {canTransferChecks && (
        <CheckTransferModal open={checkTransferOpen} onClose={() => setCheckTransferOpen(false)} onApplied={handleChecksApplied} />
      )}

      {summary?.cashStart && (
        <CashOpeningModal
          open={openingOpen}
          onClose={() => setOpeningOpen(false)}
          cashStart={summary.cashStart}
          opening={summary.opening || null}
          onSaved={(r) => {
            setBalances(r.balances);
            setSummary((s: any) => (s ? { ...s, opening: r.opening, balances: r.balances } : s));
            setNotice({ tone: 'success', text: t('ddsPage.opening_saved') });
          }}
        />
      )}

      {/* O'chirishni tasdiqlash */}
      <Modal
        open={deleteTarget !== null}
        onClose={() => !deleting && setDeleteTarget(null)}
        closeOnBackdrop={!deleting}
        size="sm"
        title={t('ddsPage.delete_title')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={handleDelete} loading={deleting} disabled={deleteTarget?.type === 'INCOME' && !deleteTarget.transferPairId && stornoReason.trim().length < 5}>
              {deleteTarget?.type === 'INCOME' && !deleteTarget.transferPairId ? t('ddsPage.storno_btn') : t('common.delete')}
            </Button>
          </>
        }
      >
        {deleteTarget && (
          <div className="space-y-3 text-sm">
            <p className="text-fg-secondary">
              {t(deleteTarget.transferPairId ? 'ddsPage.transfer_delete_text' : deleteTarget.type === 'INCOME' ? 'ddsPage.storno_text' : 'ddsPage.delete_text')}
            </p>
            {deleteTarget.type === 'INCOME' && !deleteTarget.transferPairId && (
              <Input value={stornoReason} onChange={(e) => setStornoReason(e.target.value)} placeholder={t('ddsPage.storno_reason')} disabled={deleting} />
            )}
            <dl className="rounded-control border border-line bg-surface-2 px-3 py-2.5">
              <div className="flex justify-between gap-3">
                <dt className="text-fg-muted">{deleteTarget.txNumber}</dt>
                <dd className="font-semibold tabular-nums text-fg">
                  {deleteTarget.type === 'INCOME' ? '+' : '−'}
                  {formatMoney(deleteTarget.amount)}
                </dd>
              </div>
              <div className="mt-1 text-xs text-fg-muted">
                {deleteTarget.categoryName}, {t(`accounts.${deleteTarget.account}`)}
              </div>
            </dl>
            {deleteTarget.source === 'TRUST_PAYMENT' && (
              <p className="flex items-start gap-2 rounded-control bg-warning-soft px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{t('ddsPage.delete_trust_note')}</span>
              </p>
            )}
            {(deleteTarget.source === 'STORE_PAYMENT' || deleteTarget.source === 'QODIR_PAYMENT') && (
              <p className="flex items-start gap-2 rounded-control bg-warning-soft px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{t('ddsPage.delete_settlement_note')}</span>
              </p>
            )}
            {deleteError && (
              <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
                {deleteError}
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* Hammasini tozalash (faqat ADMIN + tasdiqlash kodi) */}
      <Modal
        open={clearOpen}
        onClose={() => !clearing && setClearOpen(false)}
        closeOnBackdrop={!clearing}
        size="sm"
        title={t('ddsPage.clear_title')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setClearOpen(false)} disabled={clearing}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" type="submit" form="dds-clear-form" loading={clearing} disabled={!clearCode}>
              {t('ddsPage.clear_confirm')}
            </Button>
          </>
        }
      >
        <form id="dds-clear-form" onSubmit={handleClearAll} className="space-y-3">
          <p className="text-sm text-fg-secondary">{t('ddsPage.clear_text')}</p>
          <Field label={t('ddsPage.clear_code')} htmlFor="dds-clear-code" error={clearError} required>
            <Input
              id="dds-clear-code"
              type="password"
              autoComplete="off"
              autoFocus
              value={clearCode}
              onChange={(e) => setClearCode(e.target.value)}
              invalid={!!clearError}
              disabled={clearing}
            />
          </Field>
        </form>
      </Modal>
    </div>
  );
};
export default DdsPage;
