import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { AlertCircle, Info } from 'lucide-react';
import { Badge, Button, Field, Input, Modal, SegmentedControl, Select, Textarea, cn, controlClass } from '../ui';
import { AmountInput } from '../AmountInput';
import { minWritableYmd, usePeriods } from '../../services/periods';
import { useTranslation } from '../../context/LanguageContext';
import { formatMoney, todayYmd } from '../../utils/format';
import { ExtraFields, missingRequired, useDdsCriteria, type ExtraValues } from './ExtraFields';
import { apiErrorMessage } from '../dashboard/period';
import { isStoreIncomeCandidate } from '../stores/storeUtils';
import {
  CHECK_EXPENSE_CATEGORY,
  DDS_ACCOUNTS,
  isQodirPaymentCategory,
  isSettlementCategory,
  isStoreIncomeCategory,
  isTrustIncomeCategory,
  type DdsAccount,
} from './constants';
import { PayPeriodPicker, usePeriodLabel } from './PayPeriod';
import { DealChecklist, manualTotal, type ChecklistItem } from './DealChecklist';
import { AdvanceAllocate } from './AdvanceAllocate';
import { AgentPayoutPicker, agentSelectedLeft, emptyAgentPayout, type AgentDeal, type AgentPayoutState } from './AgentPayoutPicker';

/** Server "agentga to'lov" chiqimiga shu kategoriyani majburan yozadi */
const AGENT_PAYOUT_CATEGORY = "Agentlarga to'lov";

interface StoreOption {
  id: string;
  name: string;
}

type TxType = 'INCOME' | 'EXPENSE';
type ExpenseType = 'COGS' | 'OPEX' | 'INCOME_TRANSFER';

interface DdsFormModalProps {
  open: boolean;
  onClose: () => void;
  categories: string[];
  /** "Mas'ul shaxs" maydonining boshlang'ich qiymati (joriy foydalanuvchi) */
  defaultPerson: string;
  /** 201 javobi: tranzaksiya + balances + trust */
  onSaved: (created: any) => void;
}

const isAgentPayout = (c: string) => c.trim().toLowerCase().replace(/[‘’ʻʼ`]/g, "'") === AGENT_PAYOUT_CATEGORY.toLowerCase();

interface FormState {
  date: string;
  type: TxType;
  account: DdsAccount;
  expenseType: ExpenseType;
  categoryName: string;
  sourcePerson: string;
  amount: number;
  description: string;
  /** "Tuzatish": o'tgan (yopilgan) oydagi asl operatsiya raqami, masalan TX-1042 */
  correctsTxNumber: string;
  /** Faqat «Do'kondan tushum» kirimi uchun — qaysi do'kon to'lagani */
  storeId: string;
  /** Kirim TZ: tur, kichik tur, kontragent, valyuta, kurs */
  incomeType: string;
  incomeSubtype: string;
  counterpartyId: string;
  currency: 'UZS' | 'USD';
  rate: number;
  /** Ichki o'tkazma: pul qaysi hisobdan olinadi */
  fromAccount: DdsAccount;
}

/** Kirimni nimaga bog'lash mumkin (GET /api/dds/link-options) */
interface LinkOptions {
  deals: {
    dealId: string;
    dealNumber: number;
    date: string;
    storeName: string;
    providerName?: string;
    customerName: string | null;
    withdrawnLimit: number;
    expected: number;
    paid: number;
    left: number;
    sold?: boolean;
    scheme?: string | null;
    overdue?: boolean;
    daysWaiting?: number;
    /** Chek kimdan kutiladi (sxema kontragenti) */
    payer?: string | null;
    /** Boshqa kontragent cheki ("Boshqa kontragentlar cheklari" yoqilganda) */
    foreign?: boolean;
  }[];
  debtCards: { id: string; title: string | null; amount: number; paid: number; left: number; dueDate: string | null }[];
  buyer: { id: string; name: string; debt: number; salesCount: number } | null;
  returnPct: number | null;
  /** Provayder qaytargan pul: tanlangan davr qarzi va boshqa davrlar (TZ 24.12.2026) */
  period?: {
    key: string;
    debt: number;
    advance: number;
    subtypes: { name: string; count: number; debt: number }[];
    others: { ym: string; advance: number; debt: number }[];
  } | null;
}

interface IncomeMeta {
  /** multi — kichik turdan bir nechtasi tanlanadi ("Rebus, Novza RB") */
  types: { code: string; label: string; subtypes: string[]; groups: string[]; needsComment?: boolean; multi?: boolean; multiCounterparty?: boolean; payerStores?: Record<string, string[]> }[];
  groups: { code: string; label: string }[];
  counterparties: { id: string; name: string; group: string; lump?: boolean }[];
  rate: { ymd: string; rate: number | null; exact: boolean };
}

/**
 * Yangi pul operatsiyasi formasi (POST /api/dds).
 * - "Saqlash" bosilganda tugma bloklanadi — ikki marta yuborilmaydi.
 * - Server xatosi (`error`) forma ichida ko'rsatiladi.
 * - Sana bugun bo'lsa server hozirgi vaqtni yozadi (faqat "YYYY-MM-DD" yuboriladi).
 * - «Do'kondan tushum» kirimida do'kon tanlash majburiy (`storeId` yuboriladi) — do'kon qarzi kamayadi.
 * - «Qodir aka to'lovi» faqat kirim — Qodir akaning bizga qarzi kamayadi (ortig'i depozit bo'lib qoladi).
 */
export const DdsFormModal: React.FC<DdsFormModalProps> = ({ open, onClose, categories, defaultPerson, onSaved }) => {
  const { t, language } = useTranslation();
  const periodLabel = usePeriodLabel();
  // Yopilgan oy sanasi kalendarda tanlanmaydi
  const minDate = minWritableYmd(usePeriods());

  // Oddiy (hisob-kitobga ta'sir qilmaydigan) kategoriya — standart tanlov; qarz tasodifan kamayib ketmasin
  const neutralCategory = () => categories.find((c) => !isSettlementCategory(c) && !isAgentPayout(c)) || CHECK_EXPENSE_CATEGORY;

  const initial = (): FormState => ({
    date: todayYmd(),
    type: 'EXPENSE',
    account: 'CASH',
    expenseType: 'OPEX',
    categoryName: neutralCategory(),
    sourcePerson: defaultPerson,
    amount: 0,
    description: '',
    correctsTxNumber: '',
    storeId: '',
    incomeType: '',
    incomeSubtype: '',
    counterpartyId: '',
    currency: 'UZS',
    rate: 0,
    fromAccount: 'SETTLEMENT_ACCOUNT',
  });

  const [form, setForm] = useState<FormState>(initial);
  const [isNewCategory, setIsNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ amount?: string; category?: string; store?: string; incomeType?: string; incomeSubtype?: string; counterparty?: string; rate?: string }>({});
  // Kirim TZ: turlar, kontragentlar va kun kursi (sana o'zgarsa kurs qayta olinadi)
  const [meta, setMeta] = useState<IncomeMeta | null>(null);
  const [dupWarning, setDupWarning] = useState<string | null>(null);
  // 3–4-bosqich: bog'lash (cheklar / qarz kartochkasi / xaridor qarzi), qaytarish muddati, asos fayli, summa farqi tasdig'i
  const [linkOpts, setLinkOpts] = useState<LinkOptions | null>(null);
  const [dealIds, setDealIds] = useState<string[]>([]);
  const [debtCardId, setDebtCardId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [proof, setProof] = useState<{ fileName: string; mimeType: string; dataBase64: string } | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  // TZ 13.12: qo'lda taqsimlash (chekka summa) va cheklar ro'yxatini qayta yuklash
  const [manualLink, setManualLink] = useState(false);
  const [dealAmounts, setDealAmounts] = useState<Record<string, number>>({});
  const [linkReload, setLinkReload] = useState(0);
  const [linkError, setLinkError] = useState<string | null>(null);
  // Egasi 14.12.2026: shu to'lov uchun qaytarish foizi (spravochnik o'zgarmaydi) va boshqa kontragentlar cheklari
  const [overridePct, setOverridePct] = useState('');
  const [otherDeals, setOtherDeals] = useState(false);
  // Umumiy summa (Uzum, Rebus — egasi 23.12.2026): chek tanlanmaydi. null — kontragentning sukut usuli
  const [lumpChoice, setLumpChoice] = useState<boolean | null>(null);
  // Davr (TZ 24.12.2026): null — to'lov sanasining oyi
  const [payMonthChoice, setPayMonthChoice] = useState<string | null>(null);
  // Provayder to'lovi: asosiy kontragent (pulni yuborgan) + qo'shimcha kontragentlar (cheklari ham ro'yxatga kiradi)
  const [extraCpIds, setExtraCpIds] = useState<string[]>([]);
  // Chiqim: "Agent ulushini to'lash" rejimi
  const [agentMode, setAgentMode] = useState(false);
  const [agentPay, setAgentPay] = useState<AgentPayoutState>(emptyAgentPayout);
  const [agentDeals, setAgentDeals] = useState<AgentDeal[]>([]);
  const [agentError, setAgentError] = useState<string | undefined>(undefined);
  const confirms = useRef({ dup: false });
  const [serverError, setServerError] = useState<string | null>(null);
  // Qo'shimcha mezonlar (egasi, 15.12.2026)
  const criteria = useDdsCriteria(open);
  const [extra, setExtra] = useState<ExtraValues>({});
  /** Majburiy mezon to'ldirilmagan bo'lsa — xato matni (yuborilmaydi) */
  const extraMissing = (type: string) => {
    const miss = missingRequired(criteria, type, extra);
    if (miss) setServerError(`"${miss}" — to'ldirilishi shart`);
    return !!miss;
  };

  // «Do'kondan tushum» uchun do'konlar (bitim formasi ishlatadigan spravochnik); Trust do'konlari kirmaydi, Qodir aka kiradi
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [storesLoading, setStoresLoading] = useState(false);
  const [storesError, setStoresError] = useState(false);

  // Qarzi bor xaridorlar (masalan Umirzoq): kirimda shu tugma bosilsa, summa uning qarzidan ayriladi (eng eski chekdan boshlab)
  const [buyerDebts, setBuyerDebts] = useState<{ buyerId: string; name: string; debt: number }[]>([]);
  const [payBuyerId, setPayBuyerId] = useState('');
  const payBuyer = form.type === 'INCOME' ? buyerDebts.find((b) => b.buyerId === payBuyerId) || null : null;

  useEffect(() => {
    if (!open) return;
    setPayBuyerId('');
    axios
      .get('/api/sales/buyer-debts')
      .then((res) => setBuyerDebts(Array.isArray(res.data) ? res.data : []))
      .catch(() => setBuyerDebts([])); // ruxsat bo'lmasa yoki xato — tugmalar ko'rinmaydi
  }, [open]);

  // Har ochilganda formani boshlang'ich holatga qaytaramiz
  useEffect(() => {
    if (!open) return;
    setForm(initial());
    setExtra({});
    setIsNewCategory(false);
    setNewCategoryName('');
    setErrors({});
    setServerError(null);
    setSaving(false);
    setLinkOpts(null);
    setDealIds([]);
    setDebtCardId('');
    setDueDate('');
    setProof(null);
    setProofError(null);
    setManualLink(false);
    setDealAmounts({});
    setLinkError(null);
    setOverridePct('');
    setOtherDeals(false);
    setExtraCpIds([]);
    setAgentMode(false);
    setAgentPay(emptyAgentPayout());
    setAgentDeals([]);
    setAgentError(undefined);
    confirms.current = { dup: false };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Davr sukut bo'yicha — to'lov sanasining oyi
  const payMonthOfDate = (form.date || todayYmd()).slice(0, 7);
  const payMonth = payMonthChoice || payMonthOfDate;
  // Kontragent yoki tur o'zgarsa — bog'lash variantlari qayta olinadi
  useEffect(() => {
    setDealIds([]);
    setDebtCardId('');
    setDealAmounts({});
    setLinkError(null);
    setLumpChoice(null);
    setPayMonthChoice(null);
    confirms.current = { dup: false };
  }, [open, form.counterpartyId, form.incomeType]);
  // "Boshqa kontragentlar cheklari" yoqilsa/o'chirilsa — ro'yxat qayta olinadi, belgilangan cheklar saqlanadi
  useEffect(() => {
    if (!open || !form.counterpartyId || !form.incomeType) {
      setLinkOpts(null);
      return;
    }
    let cancelled = false;
    axios
      .get('/api/dds/link-options', {
        params: {
          counterpartyId: form.counterpartyId,
          incomeType: form.incomeType,
          // Kichik turda tanlangan "... RB" do'konlari cheklari ham ro'yxatga kiradi
          ...(form.incomeSubtype ? { subtype: form.incomeSubtype } : {}),
          ...(extraCpIds.length ? { extraCp: extraCpIds.join(',') } : {}),
          ...(otherDeals ? { others: '1' } : {}),
          ...(form.incomeType === 'PROVIDER_RETURN' ? { period: payMonth } : {}),
        },
      })
      .then((res) => {
        if (cancelled) return;
        setLinkOpts(res.data);
        // Ro'yxatdan chiqib ketgan cheklar belgisi olinadi
        const ids = new Set<string>((res.data?.deals || []).map((d: { dealId: string }) => d.dealId));
        setDealIds((prev) => prev.filter((id) => ids.has(id)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, form.counterpartyId, form.incomeType, form.incomeSubtype, linkReload, otherDeals, extraCpIds, payMonth]);

  const pickProof = (file: File | null) => {
    setProofError(null);
    if (!file) return setProof(null);
    if (file.size > 3 * 1024 * 1024) {
      setProof(null);
      return setProofError(t('ddsPage.proof_too_big'));
    }
    const reader = new FileReader();
    reader.onload = () => setProof({ fileName: file.name, mimeType: file.type, dataBase64: String(reader.result || '').replace(/^data:[^;]+;base64,/, '') });
    reader.onerror = () => setProofError(t('ddsPage.proof_read_error'));
    reader.readAsDataURL(file);
  };

  const patch = (p: Partial<FormState>) => setForm((prev) => ({ ...prev, ...p }));

  useEffect(() => {
    if (!open) return;
    setDupWarning(null);
    axios
      .get('/api/dds/income-meta', { params: { date: form.date || todayYmd() } })
      .then((res) => {
        setMeta(res.data);
        const r = Number(res.data?.rate?.rate) || 0;
        if (r > 0) setForm((prev) => ({ ...prev, rate: r }));
      })
      .catch(() => setMeta(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, form.date]);

  const incomeDef = meta?.types.find((x) => x.code === form.incomeType) || null;
  const cpOptions = (meta?.counterparties || []).filter((c) => !incomeDef || incomeDef.groups.includes(c.group));
  // Yangi kirim formasi: turlar yuklangan bo'lsa va xaridor qarzi tugmasi tanlanmagan bo'lsa
  const typedIncome = form.type === 'INCOME' && !!meta;
  const amountUzs = form.currency === 'USD' ? Math.round((Number(form.amount) || 0) * (Number(form.rate) || 0)) : Number(form.amount) || 0;

  const effectiveCategory = (isNewCategory ? newCategoryName : form.categoryName).trim();
  const isTrust = isTrustIncomeCategory(effectiveCategory);
  const isStoreIncome = isStoreIncomeCategory(effectiveCategory);
  const isQodirPayment = isQodirPaymentCategory(effectiveCategory);
  // Do'kon tanlash: eski formada «Do'kondan tushum»da majburiy; yangi kirimda — provayder qaytarganda ixtiyoriy (do'kon qarzini kamaytirish uchun)
  const subtypeList = form.incomeSubtype
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Egasi 24.12.2026: "Rebus" tanlansa kontragent o'rnida faqat uning do'konlari chiqadi; pulni Rebus yuborgan
  const payerStores = incomeDef?.payerStores || {};
  const payerOf = (names: string[]) => names.find((x) => payerStores[x] && cpOptions.some((c) => c.name === x)) || null;
  const payer = payerOf(subtypeList);
  const payerStoreList = payer ? payerStores[payer] : [];
  const allPayerStores = Object.values(payerStores).flat();
  // Yuqori qatorda: to'lovchi do'konlari ("... RB") ko'rinmaydi — ular to'lovchi tanlanganda pastda chiqadi
  const topSubtypes = (incomeDef?.subtypes || []).filter((x) => (payer ? !payerStoreList.includes(x) : !(allPayerStores.includes(x) && /\bRB$/i.test(x))));
  const toggleSubtype = (x: string, chosen: boolean) => {
    setErrors((e) => ({ ...e, incomeSubtype: undefined, counterparty: undefined }));
    const next = payerOf([x]);
    if (next && !chosen) {
      // To'lovchi: hamma do'konlari belgilangan holda ochiladi, boshqa tanlovlar olinadi
      setExtraCpIds([]);
      patch({ incomeSubtype: [next, ...payerStores[next]].join(', '), counterpartyId: cpOptions.find((c) => c.name === next)!.id, storeId: '' });
    } else if (payer) {
      setExtraCpIds([]);
      patch({ incomeSubtype: chosen ? '' : x, counterpartyId: '', storeId: '' });
    } else {
      patch({ incomeSubtype: (chosen ? subtypeList.filter((s) => s !== x) : [...subtypeList, x]).join(', '), storeId: '' });
    }
  };
  const needsStore =
    form.type === 'INCOME' && (typedIncome ? form.incomeType === 'PROVIDER_RETURN' && subtypeList.length > 0 && !(subtypeList.length === 1 && subtypeList[0] === 'Trust') : isStoreIncome);

  // Do'konlar ro'yxati birinchi marta kerak bo'lganda yuklanadi
  useEffect(() => {
    if (!open || !needsStore || stores.length > 0 || storesLoading) return;
    let cancelled = false;
    setStoresLoading(true);
    setStoresError(false);
    axios
      .get('/api/references/stores')
      .then((res) => {
        if (cancelled) return;
        const list: StoreOption[] = (Array.isArray(res.data) ? res.data : [])
          .filter((s: any) => s && s.id && isStoreIncomeCandidate(s))
          .map((s: any) => ({ id: String(s.id), name: String(s.name || '') }))
          .sort((a: StoreOption, b: StoreOption) => a.name.localeCompare(b.name));
        setStores(list);
      })
      .catch(() => {
        if (!cancelled) setStoresError(true);
      })
      // Bekor qilingan bo'lsa ham bayroq tushiriladi — aks holda keyingi safar yuklanmay qoladi
      .finally(() => setStoresLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, needsStore]);

  const changeType = (type: TxType) => {
    // Faqat kirim bo'la oladigan kategoriya («Trust 1 daromadi», «Do'kondan tushum», «Qodir aka to'lovi»)
    // chiqimga mos kelmasa — oddiy kategoriyaga almashtiriladi
    const incomeOnly =
      isTrustIncomeCategory(form.categoryName) || isStoreIncomeCategory(form.categoryName) || isQodirPaymentCategory(form.categoryName);
    const mismatch = type === 'EXPENSE' && incomeOnly;
    if (!isNewCategory && mismatch) {
      patch({ type, categoryName: neutralCategory(), storeId: '' });
    } else {
      patch({ type });
    }
  };

  /** "Agentlarga to'lov" oddiy chiqim bo'lib yozilmaydi (qarz kamaymaydi) — agentlar ro'yxati ochiladi (egasi, 25.12.2026) */
  const openAgentMode = () => {
    setAgentMode(true);
    setIsNewCategory(false);
    setNewCategoryName('');
    setAgentError(undefined);
    window.setTimeout(() => document.getElementById('dds-ap-agency')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  };

  const changeCategory = (categoryName: string) => {
    if (form.type === 'EXPENSE' && isAgentPayout(categoryName)) return openAgentMode();
    // Tizim kategoriyasi tanlansa operatsiya turi avtomatik mos keladi: Trust / do'kon tushumi / Qodir aka to'lovi — kirim
    if (isTrustIncomeCategory(categoryName) || isStoreIncomeCategory(categoryName) || isQodirPaymentCategory(categoryName)) {
      patch({ categoryName, type: 'INCOME' });
    } else patch({ categoryName });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return; // ikki marta yuborilmasin

    // Xaridor tugmasi tanlangan: pul kassaga kirim bo'ladi va shu xaridorning qarzidan ayriladi
    if (payBuyer) {
      const amount = Number(form.amount) || 0;
      if (amount <= 0) return setErrors({ amount: t('ddsPage.form_amount_required') });
      if (amount > payBuyer.debt) return setErrors({ amount: t('ddsPage.buyer_pay_too_much', { debt: formatMoney(payBuyer.debt) }) });
      setErrors({});
      setServerError(null);
      setSaving(true);
      try {
        const res = await axios.post(`/api/sales/buyers/${payBuyer.buyerId}/payment`, {
          amount,
          accountType: form.account,
          date: form.date || todayYmd(),
          note: form.description.trim() || undefined,
        });
        onSaved(res.data);
      } catch (err) {
        setServerError(apiErrorMessage(err, t('common.save_error')));
      } finally {
        setSaving(false);
      }
      return;
    }

    if (typedIncome) return submitIncome();
    if (form.type === 'EXPENSE' && agentMode) return submitAgentPayout();
    if (form.type === 'EXPENSE' && isAgentPayout(effectiveCategory)) return openAgentMode();

    const nextErrors: typeof errors = {};
    if (!form.amount || form.amount <= 0) nextErrors.amount = t('ddsPage.form_amount_required');
    if (!effectiveCategory) nextErrors.category = t('ddsPage.form_category_required');
    // Tur va tizim kategoriyasi mos kelmasa (yangi kategoriya qo'lda yozilganda) — yuborilmaydi
    else if (form.type === 'EXPENSE' && isTrust) nextErrors.category = t('ddsPage.form_trust_income_only');
    else if (form.type === 'EXPENSE' && isStoreIncome) nextErrors.category = t('ddsPage.form_store_income_only');
    else if (form.type === 'EXPENSE' && isQodirPayment) nextErrors.category = t('ddsPage.form_qodir_income_only');
    if (needsStore && !form.storeId) nextErrors.store = t('ddsPage.form_store_required');
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setServerError(null);
    if (extraMissing(form.type)) return;
    setSaving(true);
    try {
      const res = await axios.post('/api/dds', {
        extra,
        // Faqat sana: bugun bo'lsa server hozirgi vaqtni, boshqa kun bo'lsa Toshkent 12:00 ni yozadi
        dateTime: form.date || todayYmd(),
        type: form.type,
        account: form.account,
        expenseType: form.type === 'INCOME' ? 'INCOME_TRANSFER' : form.expenseType,
        categoryName: effectiveCategory,
        sourcePerson: form.sourcePerson.trim(),
        amount: Number(form.amount), // AmountInput butun son qaytaradi
        description: form.description.trim(),
        ...(form.correctsTxNumber.trim() ? { correctsTxNumber: form.correctsTxNumber.trim() } : {}),
        // Faqat «Do'kondan tushum» kirimida — server shu do'kon qarzini kamaytiradi
        ...(needsStore ? { storeId: form.storeId } : {}),
      });
      onSaved(res.data);
    } catch (err) {
      setServerError(apiErrorMessage(err, t('common.save_error')));
    } finally {
      setSaving(false);
    }
  };

  // Agentga to'lov: tanlangan cheklar qoldig'idan oshmasin; qo'lda taqsimlashda yig'indi = summa
  const submitAgentPayout = async (dup = false) => {
    const amount = Number(form.amount) || 0;
    if (amount <= 0) return setErrors({ amount: t('ddsPage.form_amount_required') });
    setErrors({});
    if (!agentPay.agencyId) return setAgentError(t('ddsPage.ap_agency_required'));
    if (!agentPay.lump && !agentPay.dealIds.length) return setAgentError(t('ddsPage.ap_deals_required'));
    const left = agentSelectedLeft(agentDeals, agentPay.dealIds);
    if (!agentPay.lump && amount > left + 0.5) return setAgentError(t('ddsPage.ap_over', { left: formatMoney(left) }));
    if (!agentPay.lump && agentPay.manual) {
      const over = agentDeals.find((d) => agentPay.dealIds.includes(d.dealId) && (Number(agentPay.amounts[d.dealId]) || 0) > d.left + 0.5);
      if (over) return setAgentError(t('ddsPage.chk_over_left', { number: over.dealNumber, left: formatMoney(over.left) }));
      const sum = manualTotal(agentPay.dealIds, agentPay.amounts);
      if (Math.abs(sum - amount) > 0.5) return setAgentError(t('ddsPage.chk_manual_total', { sum: formatMoney(sum), amount: formatMoney(amount) }));
    }
    setAgentError(undefined);
    setServerError(null);
    setDupWarning(null);
    if (extraMissing('EXPENSE')) return;
    setSaving(true);
    try {
      const res = await axios.post('/api/dds', {
        extra,
        dateTime: form.date || todayYmd(),
        type: 'EXPENSE',
        account: form.account,
        expenseType: 'INCOME_TRANSFER',
        categoryName: AGENT_PAYOUT_CATEGORY, // server baribir shu kategoriyani yozadi
        sourcePerson: form.sourcePerson.trim(),
        amount,
        description: form.description.trim(),
        ...(form.correctsTxNumber.trim() ? { correctsTxNumber: form.correctsTxNumber.trim() } : {}),
        ...(dup ? { confirmDuplicate: true } : {}),
        ...(agentPay.lump ? { payMonth: agentPay.period || payMonthOfDate } : {}),
        agentPayout: {
          agencyId: agentPay.agencyId,
          ...(agentPay.lump ? { lump: true } : { dealIds: agentPay.dealIds }),
          ...(!agentPay.lump && agentPay.manual
            ? { dealAmounts: Object.fromEntries(agentPay.dealIds.map((id) => [id, Number(agentPay.amounts[id]) || 0])) }
            : {}),
        },
      });
      onSaved(res.data);
    } catch (err: any) {
      const code = err?.response?.data?.code;
      if (code === 'POSSIBLE_DUPLICATE') setDupWarning(apiErrorMessage(err, t('common.save_error')));
      else if (code === 'OVER_LEFT' || code === 'AGENT_PAID' || code === 'AGENT_DEALS') setAgentError(apiErrorMessage(err, t('common.save_error')));
      else setServerError(apiErrorMessage(err, t('common.save_error')));
    } finally {
      setSaving(false);
    }
  };

  // Provayder to'lovi: tanlangan cheklar, qo'lda summalar
  const providerLink = form.incomeType === 'PROVIDER_RETURN' || form.incomeType === 'CASH_FOR_GOODS';
  // Shu to'lov foizi: 84 yoki 0,84 → 0.84; bo'sh yoki noto'g'ri — spravochnik bo'yicha (null)
  const pctValue = (() => {
    const raw = overridePct.trim().replace(',', '.').replace('%', '');
    if (!raw) return null;
    let v = Number(raw);
    if (!Number.isFinite(v)) return null;
    if (v > 1) v = v / 100;
    return v > 0 && v <= 1.5 ? Math.round(v * 10000) / 10000 : null;
  })();
  // Umumiy summa rejimi: qarz = to'lanmagan cheklar qoldig'i − oldindan to'lov
  const lump = form.incomeType === 'PROVIDER_RETURN' && (lumpChoice ?? !!(meta?.counterparties || []).find((c) => c.id === form.counterpartyId)?.lump);
  const debtInfo = linkOpts?.period || null;
  const lumpNet = Math.round((debtInfo?.debt || 0) > 0.5 ? debtInfo!.debt : -(debtInfo?.advance || 0));
  const othersDebt = (debtInfo?.others || []).reduce((s, m) => s + m.debt, 0);
  const lumpAfter = lumpNet - amountUzs;
  const pctInvalid = overridePct.trim() !== '' && pctValue === null;
  const linkDeals = (linkOpts?.deals || [])
    .map((d) => {
      if (pctValue === null) return d;
      const expected = Math.round((Number(d.withdrawnLimit) || 0) * pctValue);
      return { ...d, expected, left: Math.round((expected - d.paid) * 100) / 100 };
    })
    .filter((d) => d.left > 0.5);
  const selectedLeft = linkDeals.filter((d) => dealIds.includes(d.dealId)).reduce((s, d) => s + d.left, 0);
  const linkItems: ChecklistItem[] = linkDeals.map((d) => ({
    id: d.dealId,
    dealNumber: d.dealNumber,
    date: d.date,
    searchText: [d.customerName, d.storeName, d.providerName, d.payer].filter(Boolean).join(' '),
    subtitle: [d.storeName, d.providerName, d.customerName].filter(Boolean).join(' · '),
    left: d.left,
    badge: (
      <>
        {d.sold && <Badge size="sm" tone="neutral">{t('ddsPage.chk_sold')}</Badge>}
        {d.foreign && (
          <Badge size="sm" tone="warning">
            {d.payer ? t('ddsPage.chk_foreign', { name: d.payer }) : t('ddsPage.chk_foreign_none')}
          </Badge>
        )}
        {d.overdue && <Badge size="sm" tone="danger">{t('ddsPage.chk_overdue')}</Badge>}
      </>
    ),
    metrics: [
      { label: t('ddsPage.chk_expected'), value: formatMoney(d.expected) },
      { label: t('ddsPage.chk_paid'), value: formatMoney(d.paid) },
      ...(d.daysWaiting !== undefined
        ? [{ label: t('ddsPage.chk_days'), value: String(d.daysWaiting), tone: d.overdue ? ('danger' as const) : undefined }]
        : []),
    ],
  }));
  const cpName = (meta?.counterparties || []).find((c) => c.id === form.counterpartyId)?.name || '';

  // Kirim TZ: tur + kontragent + valyuta bilan saqlash; "takror" javobida tasdiq so'raladi
  const submitIncome = async (flags: { dup?: boolean } = {}) => {
    confirms.current = { dup: confirms.current.dup || !!flags.dup };
    setLinkError(null);
    // Chek tanlanmagan provayder to'lovi — avans: izoh majburiy (server ADVANCE_NOTE)
    if (providerLink && !lump && form.counterpartyId && linkOpts && dealIds.length === 0 && form.description.trim().length < 3) {
      return setLinkError(t('ddsPage.chk_advance_note'));
    }
    if (providerLink && !lump && pctInvalid) return setLinkError(t('ddsPage.chk_pct_invalid'));
    if (providerLink && !lump && manualLink && dealIds.length) {
      const over = linkDeals.find((d) => dealIds.includes(d.dealId) && (Number(dealAmounts[d.dealId]) || 0) > d.left + 0.5);
      if (over) return setLinkError(t('ddsPage.chk_over_left', { number: over.dealNumber, left: formatMoney(over.left) }));
      const sum = manualTotal(dealIds, dealAmounts);
      if (sum > amountUzs + 0.5) return setLinkError(t('ddsPage.chk_manual_more', { sum: formatMoney(sum), amount: formatMoney(amountUzs) }));
    }
    const nextErrors: typeof errors = {};
    if (!form.amount || form.amount <= 0) nextErrors.amount = t('ddsPage.form_amount_required');
    if (!incomeDef) nextErrors.incomeType = t('ddsPage.inc_type_required');
    else {
      if (incomeDef.subtypes.length && !form.incomeSubtype) nextErrors.incomeSubtype = t('ddsPage.inc_subtype_required');
      if (incomeDef.groups.length && (!form.counterpartyId || (payer && !subtypeList.some((x) => payerStoreList.includes(x))))) nextErrors.counterparty = t('ddsPage.inc_counterparty_required');
    }
    const isTransfer = form.incomeType === 'TRANSFER';
    if (!isTransfer && form.currency === 'USD' && !(form.rate > 0)) nextErrors.rate = t('ddsPage.inc_rate_required');
    if (isTransfer && form.fromAccount === form.account) nextErrors.incomeType = t('ddsPage.transfer_same');
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setServerError(null);
    if (!isTransfer && extraMissing('INCOME')) return;
    setSaving(true);
    try {
      const res = isTransfer
        ? await axios.post('/api/dds/transfer', {
            dateTime: form.date || todayYmd(),
            fromAccount: form.fromAccount,
            toAccount: form.account,
            amount: Number(form.amount),
            description: form.description.trim(),
          })
        : await axios.post('/api/dds', {
        extra,
        dateTime: form.date || todayYmd(),
        type: 'INCOME',
        account: form.account,
        amount: Number(form.amount),
        currency: form.currency,
        ...(form.currency === 'USD' ? { rate: Number(form.rate) } : {}),
        incomeType: form.incomeType,
        incomeSubtype: form.incomeSubtype || null,
        counterpartyId: form.counterpartyId || null,
        description: form.description.trim(),
        ...(form.correctsTxNumber.trim() ? { correctsTxNumber: form.correctsTxNumber.trim() } : {}),
        ...(needsStore && form.storeId ? { storeId: form.storeId } : {}),
        ...(confirms.current.dup ? { confirmDuplicate: true } : {}),
        ...(lump ? { lump: true } : {}),
        ...(form.incomeType === 'PROVIDER_RETURN' ? { payMonth } : {}),
        ...(!lump && dealIds.length ? { dealIds } : {}),
        ...(providerLink && !lump && pctValue !== null ? { returnPct: pctValue } : {}),
        ...(providerLink && !lump && otherDeals ? { otherDeals: true } : {}),
        ...(providerLink && extraCpIds.length ? { extraCounterpartyIds: extraCpIds } : {}),
        ...(providerLink && !lump && manualLink && dealIds.length
          ? { dealAmounts: Object.fromEntries(dealIds.map((id) => [id, Number(dealAmounts[id]) || 0])) }
          : {}),
        ...(debtCardId ? { debtCardId } : {}),
        ...(form.incomeType === 'LOAN' && dueDate ? { dueDate } : {}),
        ...(proof && form.account === 'BANK_CARD' ? { proof } : {}),
      });
      setDupWarning(null);
      onSaved(res.data);
    } catch (err: any) {
      const code = err?.response?.data?.code;
      if (code === 'POSSIBLE_DUPLICATE') setDupWarning(String(err.response.data.error || ''));
      else if (code === 'ADVANCE_NOTE' || code === 'OVER_LEFT' || code === 'DEAL_PAID' || code === 'DEAL_SOLD') setLinkError(apiErrorMessage(err, t('common.save_error')));
      else setServerError(apiErrorMessage(err, t('common.save_error')));
    } finally {
      setSaving(false);
    }
  };

  const formId = 'dds-create-form';

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      closeOnBackdrop={!saving}
      size="lg"
      title={t('ddsPage.form_title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4" noValidate>
        {serverError && (
          <div role="alert" className="flex items-start gap-2 rounded-control bg-danger-soft px-3 py-2.5 text-sm text-danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{serverError}</span>
          </div>
        )}

        <Field label={t('ddsPage.form_type')}>
          <SegmentedControl<TxType>
            ariaLabel={t('ddsPage.form_type')}
            fullWidth
            value={form.type}
            onChange={changeType}
            items={[
              { value: 'EXPENSE', label: t('common.expense'), disabled: saving },
              { value: 'INCOME', label: t('common.income'), disabled: saving },
            ]}
          />
        </Field>

        {/* Chiqim: oddiy yoki "Agent ulushini to'lash" (cheklarni tanlab, kutilgan chiqimlar) */}
        {form.type === 'EXPENSE' && (
          <>
            <SegmentedControl<'plain' | 'agent'>
              ariaLabel={t('ddsPage.ap_mode')}
              fullWidth
              value={agentMode ? 'agent' : 'plain'}
              onChange={(v) => {
                setAgentMode(v === 'agent');
                setAgentError(undefined);
              }}
              items={[
                { value: 'plain', label: t('ddsPage.ap_mode_plain'), disabled: saving },
                { value: 'agent', label: t('ddsPage.ap_mode_agent'), disabled: saving },
              ]}
            />
            {agentMode && (
              <AgentPayoutPicker
                value={agentPay}
                onChange={(p) => {
                  setAgentPay((prev) => ({ ...prev, ...p }));
                  setAgentError(undefined);
                  setDupWarning(null);
                }}
                deals={agentDeals}
                onDeals={setAgentDeals}
                amount={Number(form.amount) || 0}
                defaultPeriod={payMonthOfDate}
                disabled={saving}
                error={agentError}
              />
            )}
          </>
        )}

        {form.type === 'INCOME' && buyerDebts.length > 0 && (
          <div className="rounded-control border border-line bg-surface-2/50 p-3">
            <p className="text-xs font-medium text-fg-secondary">{t('ddsPage.buyer_pay_title')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {buyerDebts.map((b) => {
                const active = payBuyerId === b.buyerId;
                return (
                  <button
                    key={b.buyerId}
                    type="button"
                    disabled={saving}
                    aria-pressed={active}
                    onClick={() => setPayBuyerId(active ? '' : b.buyerId)}
                    className={cn(
                      'rounded-control border px-3 py-1.5 text-sm font-medium transition-colors',
                      active ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-fg hover:bg-surface-2'
                    )}
                  >
                    {b.name}
                    <span className={cn('ml-2 text-xs font-normal tabular-nums', active ? 'text-white/80' : 'text-fg-muted')}>{formatMoney(b.debt)}</span>
                  </button>
                );
              })}
            </div>
            {payBuyer && (
              <p className="mt-2 text-xs leading-relaxed text-fg-muted">
                {t('ddsPage.buyer_pay_hint', { name: payBuyer.name, debt: formatMoney(payBuyer.debt), left: formatMoney(Math.max(0, payBuyer.debt - (Number(form.amount) || 0))) })}
              </p>
            )}
          </div>
        )}

        {dupWarning && (
          <div role="alert" className="rounded-control bg-warning-soft px-3 py-2.5 text-sm text-warning">
            <p>{dupWarning}</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setDupWarning(null)} disabled={saving}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" onClick={() => (form.type === 'EXPENSE' ? submitAgentPayout(true) : submitIncome({ dup: true }))} loading={saving}>
                {t('ddsPage.inc_dup_confirm')}
              </Button>
            </div>
          </div>
        )}

        {typedIncome && !payBuyer && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('ddsPage.inc_type')} required htmlFor="dds-inc-type" error={errors.incomeType}>
                <Select
                  id="dds-inc-type"
                  value={form.incomeType}
                  invalid={!!errors.incomeType}
                  disabled={saving}
                  onChange={(e) => {
                    patch({ incomeType: e.target.value, incomeSubtype: '', counterpartyId: '', storeId: '' });
                    setExtraCpIds([]);
                    setErrors({});
                  }}
                >
                  <option value="">{t('ddsPage.inc_choose')}</option>
                  {meta!.types.map((x) => (
                    <option key={x.code} value={x.code}>
                      {x.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {incomeDef && incomeDef.subtypes.length > 0 && incomeDef.multi && (
                <div className="sm:col-span-2">
                  {/* Egasi 14.12.2026: bir nechta kichik tur; "... RB" do'konlari tanlansa — ularning cheklari ham ro'yxatga kiradi */}
                  <Field label={t('ddsPage.inc_subtype_multi')} required error={errors.incomeSubtype}>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('ddsPage.inc_subtype')}>
                      {topSubtypes.map((x) => {
                        const chosen = subtypeList.includes(x);
                        return (
                          <button
                            key={x}
                            type="button"
                            aria-pressed={chosen}
                            disabled={saving}
                            onClick={() => toggleSubtype(x, chosen)}
                            className={cn(
                              'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                              chosen ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-fg-secondary hover:border-brand/60'
                            )}
                          >
                            {x === 'Payme RB' ? 'Payme' : x}
                          </button>
                        );
                      })}
                    </div>
                  </Field>
                </div>
              )}
              {incomeDef && incomeDef.subtypes.length > 0 && !incomeDef.multi && (
                <Field label={t('ddsPage.inc_subtype')} required htmlFor="dds-inc-subtype" error={errors.incomeSubtype}>
                  <Select
                    id="dds-inc-subtype"
                    value={form.incomeSubtype}
                    invalid={!!errors.incomeSubtype}
                    disabled={saving}
                    onChange={(e) => patch({ incomeSubtype: e.target.value, storeId: '' })}
                  >
                    <option value="">{t('ddsPage.inc_choose')}</option>
                    {incomeDef.subtypes.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
            {payer && (
              <Field label={t('ddsPage.inc_counterparty_multi')} required error={errors.counterparty} hint={t('ddsPage.inc_payer_stores_hint', { name: payer })}>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('ddsPage.inc_counterparty')}>
                  {payerStoreList.map((x) => {
                    const chosen = subtypeList.includes(x);
                    return (
                      <button
                        key={x}
                        type="button"
                        aria-pressed={chosen}
                        disabled={saving}
                        onClick={() => {
                          setErrors((e) => ({ ...e, counterparty: undefined }));
                          patch({ incomeSubtype: (chosen ? subtypeList.filter((s) => s !== x) : [...subtypeList, x]).join(', ') });
                        }}
                        className={cn(
                          'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                          chosen ? 'border-brand bg-brand text-white' : 'border-line bg-surface text-fg-secondary hover:border-brand/60'
                        )}
                      >
                        {x}
                      </button>
                    );
                  })}
                </div>
              </Field>
            )}
            {incomeDef && incomeDef.groups.length > 0 && incomeDef.multiCounterparty && !payer && (
              // Egasi 14.12.2026: bir nechta kontragent. Birinchi tanlangan — pulni yuborgan (asosiy), qolganlarining cheklari ham ro'yxatga kiradi
              <Field label={t('ddsPage.inc_counterparty_multi')} required error={errors.counterparty} hint={t('ddsPage.inc_counterparty_multi_hint')}>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('ddsPage.inc_counterparty')}>
                  {cpOptions.map((c) => {
                    const isMain = form.counterpartyId === c.id;
                    const chosen = isMain || extraCpIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={chosen}
                        disabled={saving}
                        onClick={() => {
                          setErrors((e) => ({ ...e, counterparty: undefined }));
                          if (!chosen) {
                            if (!form.counterpartyId) patch({ counterpartyId: c.id });
                            else setExtraCpIds((x) => [...x, c.id]);
                          } else if (isMain) {
                            const [next, ...rest] = extraCpIds;
                            patch({ counterpartyId: next || '' });
                            setExtraCpIds(rest);
                          } else {
                            setExtraCpIds((x) => x.filter((id) => id !== c.id));
                          }
                        }}
                        className={cn(
                          'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                          isMain ? 'border-brand bg-brand text-white' : chosen ? 'border-brand bg-brand/15 text-brand' : 'border-line bg-surface text-fg-secondary hover:border-brand/60'
                        )}
                      >
                        {c.name}
                        {isMain && extraCpIds.length > 0 ? ` · ${t('ddsPage.inc_cp_main')}` : ''}
                      </button>
                    );
                  })}
                </div>
              </Field>
            )}
            {incomeDef && incomeDef.groups.length > 0 && !incomeDef.multiCounterparty && (
              <Field label={t('ddsPage.inc_counterparty')} required htmlFor="dds-inc-cp" error={errors.counterparty} hint={t('ddsPage.inc_counterparty_hint')}>
                <Select
                  id="dds-inc-cp"
                  value={form.counterpartyId}
                  invalid={!!errors.counterparty}
                  disabled={saving}
                  onChange={(e) => patch({ counterpartyId: e.target.value })}
                >
                  <option value="">{t('ddsPage.inc_choose')}</option>
                  {cpOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {form.incomeType === 'TRANSFER' && (
              <Field label={t('ddsPage.transfer_from')} required htmlFor="dds-inc-from" hint={t('ddsPage.transfer_hint')}>
                <Select id="dds-inc-from" value={form.fromAccount} onChange={(e) => patch({ fromAccount: e.target.value as DdsAccount })} disabled={saving}>
                  {DDS_ACCOUNTS.map((a) => (
                    <option key={a} value={a}>
                      {t(`accounts.${a}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {form.incomeType !== 'TRANSFER' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('ddsPage.inc_currency')}>
                <SegmentedControl<'UZS' | 'USD'>
                  ariaLabel={t('ddsPage.inc_currency')}
                  fullWidth
                  value={form.currency}
                  onChange={(currency) => patch({ currency })}
                  items={[
                    { value: 'UZS', label: "So'm", disabled: saving },
                    { value: 'USD', label: '$', disabled: saving },
                  ]}
                />
              </Field>
              {form.currency === 'USD' && (
                <Field
                  label={t('ddsPage.inc_rate')}
                  required
                  htmlFor="dds-inc-rate"
                  error={errors.rate}
                  hint={amountUzs > 0 ? t('ddsPage.inc_sum_uzs', { sum: formatMoney(amountUzs) }) : undefined}
                >
                  <AmountInput
                    id="dds-inc-rate"
                    value={form.rate}
                    onChange={(rate) => patch({ rate })}
                    disabled={saving}
                    className={cn(controlClass, 'tabular-nums', errors.rate && 'border-danger')}
                  />
                </Field>
              )}
            </div>
            )}

            {/* Provayder to'lovi: qaysi cheklar uchun (TZ 13.12: qisman / ortig'i avans / chek tanlanmasa avans) */}
            {linkOpts && form.incomeType === 'PROVIDER_RETURN' && (
              <PayPeriodPicker key={form.counterpartyId} id="dds-pay-period" required value={payMonth} disabled={saving} onChange={setPayMonthChoice} />
            )}
            {linkOpts && form.incomeType === 'PROVIDER_RETURN' && (
              <SegmentedControl<'LUMP' | 'DEALS'>
                ariaLabel={t('ddsPage.lump_mode')}
                fullWidth
                value={lump ? 'LUMP' : 'DEALS'}
                onChange={(v) => {
                  setLumpChoice(v === 'LUMP');
                  if (v === 'LUMP') {
                    setOtherDeals(false);
                    setDealIds([]);
                  }
                  setLinkError(null);
                }}
                items={[
                  { value: 'LUMP', label: t('ddsPage.lump_on'), disabled: saving },
                  { value: 'DEALS', label: t('ddsPage.lump_off'), disabled: saving },
                ]}
              />
            )}
            {/* Davr qarzi: kichik turlar alohida, jami pastda; umumiy summada — to'lovdan keyingi holat */}
            {debtInfo && form.incomeType === 'PROVIDER_RETURN' && (
              <div className="space-y-1 rounded-control border border-line bg-surface-2/50 p-3 text-sm">
                <p className="text-xs font-medium text-fg-secondary">{t('payPeriod.row', { period: periodLabel(debtInfo.key) })}</p>
                {debtInfo.subtypes.map((s) => (
                  <p key={s.name} className="flex justify-between gap-3">
                    <span className="text-fg-secondary">
                      {s.name} <span className="text-xs text-fg-muted">· {t('payPeriod.cheques', { count: s.count })}</span>
                    </span>
                    <span className="tabular-nums">{formatMoney(s.debt)}</span>
                  </p>
                ))}
                <p className={cn('flex justify-between gap-3', debtInfo.subtypes.length > 0 && 'border-t border-line pt-1')}>
                  <span className="font-medium">{t(lumpNet >= 0 ? 'payPeriod.total' : 'payPeriod.total_advance', { name: cpName })}</span>
                  <b className="tabular-nums">{formatMoney(Math.abs(lumpNet))}</b>
                </p>
                {lump && amountUzs > 0 && (
                  <p className="flex justify-between gap-3">
                    <span className="text-fg-secondary">{t(lumpAfter >= 0 ? 'ddsPage.lump_left' : 'ddsPage.lump_prepaid_after')}</span>
                    <b className={cn('tabular-nums', lumpAfter < 0 && 'text-info')}>{formatMoney(Math.abs(lumpAfter))}</b>
                  </p>
                )}
                {debtInfo.others.length > 0 && (
                  <details className="border-t border-line pt-1 text-xs text-fg-muted">
                    <summary className="cursor-pointer">{t('payPeriod.others', { amount: formatMoney(othersDebt) })}</summary>
                    {debtInfo.others.map((m) => (
                      <p key={m.ym} className="flex justify-between gap-3 pl-4 pt-1">
                        <span>{periodLabel(m.ym)}</span>
                        <span className="tabular-nums">{m.debt > 0.5 ? formatMoney(m.debt) : `${t('providerMonths.advance')} ${formatMoney(m.advance)}`}</span>
                      </p>
                    ))}
                  </details>
                )}
                {lump && <p className="text-xs text-fg-muted">{t('ddsPage.lump_hint')}</p>}
              </div>
            )}
            {linkOpts && providerLink && !lump && (
              <div className="space-y-2 rounded-control border border-line bg-surface-2/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-fg-secondary">
                    {t('ddsPage.link_deals_title', { count: linkDeals.length })}
                    {linkOpts.returnPct ? ` · ${Math.round(linkOpts.returnPct * 1000) / 10}%` : ''}
                  </p>
                  {form.incomeType === 'PROVIDER_RETURN' && linkDeals.length > 0 && (
                    <label className="flex items-center gap-2 text-xs text-fg-secondary">
                      <input
                        type="checkbox"
                        checked={manualLink}
                        disabled={saving}
                        onChange={(e) => {
                          setManualLink(e.target.checked);
                          setDealAmounts({});
                        }}
                      />
                      {t('ddsPage.chk_manual')}
                    </label>
                  )}
                </div>
                {/* Egasi 14.12.2026: foiz shu to'lov uchun; boshqa kontragentlar cheklari */}
                <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                  <label className="flex flex-col gap-1 text-xs text-fg-secondary" htmlFor="dds-override-pct">
                    {t('ddsPage.chk_pct_label')}
                    <span className="flex items-center gap-1">
                      <input
                        id="dds-override-pct"
                        inputMode="decimal"
                        value={overridePct}
                        disabled={saving}
                        placeholder={linkOpts.returnPct ? String(Math.round(linkOpts.returnPct * 1000) / 10) : t('ddsPage.chk_pct_placeholder')}
                        onChange={(e) => {
                          setOverridePct(e.target.value);
                          setLinkError(null);
                        }}
                        className={cn(controlClass, 'h-8 w-24 text-xs tabular-nums', pctInvalid && 'border-danger')}
                      />
                      <span>%</span>
                    </span>
                  </label>
                  <label className="flex items-center gap-2 pb-1.5 text-xs text-fg-secondary">
                    <input type="checkbox" checked={otherDeals} disabled={saving} onChange={(e) => setOtherDeals(e.target.checked)} />
                    {t('ddsPage.chk_other_deals')}
                  </label>
                </div>
                {pctValue !== null && <p className="text-xs text-fg-muted">{t('ddsPage.chk_pct_hint', { pct: String(Math.round(pctValue * 1000) / 10) })}</p>}
                {pctInvalid && <p className="text-xs font-medium text-danger">{t('ddsPage.chk_pct_invalid')}</p>}
                {linkDeals.length === 0 ? (
                  <p className="text-xs text-fg-muted">{t('ddsPage.link_deals_empty')}</p>
                ) : (
                  <>
                    {!linkOpts.returnPct && pctValue === null && <p className="text-xs text-warning">{t('ddsPage.link_no_pct')}</p>}
                    <DealChecklist
                      name="dds-link-deal"
                      items={linkItems}
                      selected={dealIds}
                      onSelect={(ids) => {
                        setDealIds(ids);
                        setLinkError(null);
                      }}
                      single={form.incomeType === 'CASH_FOR_GOODS'}
                      manual={manualLink && form.incomeType === 'PROVIDER_RETURN'}
                      amounts={dealAmounts}
                      onAmounts={setDealAmounts}
                      disabled={saving}
                    />
                  </>
                )}
                {dealIds.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span>
                      {t('ddsPage.chk_selected_left', { count: dealIds.length })}: <b className="tabular-nums">{formatMoney(selectedLeft)}</b>
                    </span>
                    {amountUzs > 0 && (
                      <span className={cn(amountUzs < selectedLeft - 0.5 ? 'font-semibold text-danger' : 'text-fg-secondary')}>
                        {t('ddsPage.link_diff')}: <b className="tabular-nums">{formatMoney(amountUzs - selectedLeft)}</b>
                        {amountUzs < selectedLeft - 0.5 && ` — ${t('ddsPage.chk_less')}`}
                        {amountUzs > selectedLeft + 0.5 && ` — ${t('ddsPage.chk_more_advance', { advance: formatMoney(amountUzs - selectedLeft) })}`}
                      </span>
                    )}
                    {manualLink && (
                      <span className={cn(manualTotal(dealIds, dealAmounts) > amountUzs + 0.5 && 'font-semibold text-danger')}>
                        {t('ddsPage.chk_manual_sum', { sum: formatMoney(manualTotal(dealIds, dealAmounts)) })}
                      </span>
                    )}
                    {form.currency === 'UZS' && Math.abs(amountUzs - selectedLeft) >= 1 && (
                      <button type="button" className="font-semibold text-accent hover:underline" onClick={() => patch({ amount: Math.round(selectedLeft) })}>
                        {t('ddsPage.link_fill')}
                      </button>
                    )}
                  </div>
                ) : (
                  form.counterpartyId && <p className="text-xs text-warning">{t('ddsPage.chk_no_deal_hint')}</p>
                )}
                {linkError && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {linkError}
                  </p>
                )}
              </div>
            )}

            {/* Kontragentning bog'lanmagan avansi: tanlangan cheklarga taqsimlash */}
            {linkOpts && providerLink && !lump && form.counterpartyId && (
              <AdvanceAllocate
                counterpartyId={form.counterpartyId}
                counterpartyName={cpName}
                items={linkItems.filter((x) => !linkDeals.find((d) => d.dealId === x.id)?.sold)}
                onAllocated={() => setLinkReload((x) => x + 1)}
                disabled={saving}
              />
            )}

            {/* Sotilgan tovar to'lovi: xaridor qarzi */}
            {linkOpts && form.incomeType === 'SALE' && (
              <p className="rounded-control bg-surface-2/60 px-3 py-2 text-xs leading-relaxed text-fg-secondary">
                {linkOpts.buyer && linkOpts.buyer.debt > 0
                  ? t('ddsPage.link_buyer_debt', { name: linkOpts.buyer.name, debt: formatMoney(linkOpts.buyer.debt), count: linkOpts.buyer.salesCount })
                  : t('ddsPage.link_buyer_none')}
              </p>
            )}

            {/* Bizga qarz qaytarildi: qaysi qarz */}
            {linkOpts && form.incomeType === 'DEBT_REPAYMENT' && (
              <Field label={t('ddsPage.link_debt_card')} htmlFor="dds-inc-debt" hint={linkOpts.debtCards.length ? undefined : t('ddsPage.link_debt_empty')}>
                <Select id="dds-inc-debt" value={debtCardId} onChange={(e) => setDebtCardId(e.target.value)} disabled={saving || !linkOpts.debtCards.length}>
                  <option value="">{t('ddsPage.inc_choose')}</option>
                  {linkOpts.debtCards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {(c.title || t('ddsPage.link_debt_untitled')) + ' — ' + formatMoney(c.left)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            {form.incomeType === 'LOAN' && (
              <Field label={t('ddsPage.loan_due')} htmlFor="dds-inc-due" hint={t('ddsPage.loan_due_hint')}>
                <Input id="dds-inc-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={saving} />
              </Field>
            )}

            {/* Asos (skrin) — faqat bank kartasiga kirimda (egasi, 12.12.2026) */}
            {form.incomeType !== 'TRANSFER' && form.account === 'BANK_CARD' && (
              <Field
                label={t('ddsPage.proof_label')}
                required
                htmlFor="dds-inc-proof"
                error={proofError || undefined}
                hint={proof ? proof.fileName : t('ddsPage.proof_hint')}
              >
                <input
                  id="dds-inc-proof"
                  type="file"
                  accept="image/*,application/pdf"
                  disabled={saving}
                  onChange={(e) => pickProof(e.target.files?.[0] || null)}
                  className="block w-full text-sm text-fg-secondary file:mr-3 file:rounded-control file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-fg"
                />
              </Field>
            )}
          </>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={form.currency === 'USD' && typedIncome && !payBuyer ? t('ddsPage.inc_amount_usd') : t('ddsPage.form_amount')}
            required
            htmlFor="dds-form-amount"
            error={errors.amount}
          >
            <AmountInput
              id="dds-form-amount"
              value={form.amount}
              onChange={(amount) => {
                patch({ amount });
                if (amount > 0) setErrors((prev) => ({ ...prev, amount: undefined }));
              }}
              autoFocus
              disabled={saving}
              placeholder={t('ddsPage.form_amount_placeholder')}
              className={cn(controlClass, 'text-base font-semibold tabular-nums', errors.amount && 'border-danger')}
            />
          </Field>

          <Field
            label={t('common.date')}
            htmlFor="dds-form-date"
            hint={form.date === todayYmd() ? t('ddsPage.form_date_today_hint') : t('ddsPage.form_date_other_hint')}
          >
            <Input
              id="dds-form-date"
              type="date"
              value={form.date}
              min={minDate}
              max={todayYmd()}
              onChange={(e) => patch({ date: e.target.value })}
              disabled={saving}
              className="tabular-nums"
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={typedIncome && form.incomeType === 'TRANSFER' ? t('ddsPage.transfer_to') : t('accounts.label')} htmlFor="dds-form-account">
            <Select
              id="dds-form-account"
              value={form.account}
              onChange={(e) => patch({ account: e.target.value as DdsAccount })}
              disabled={saving}
            >
              {DDS_ACCOUNTS.map((a) => (
                <option key={a} value={a}>
                  {t(`accounts.${a}`)}
                </option>
              ))}
            </Select>
          </Field>

          {form.type === 'EXPENSE' && !agentMode && (
            <Field label={t('ddsPage.form_expense_type')} htmlFor="dds-form-expense-type">
              <Select
                id="dds-form-expense-type"
                value={form.expenseType}
                onChange={(e) => patch({ expenseType: e.target.value as ExpenseType })}
                disabled={saving}
              >
                <option value="COGS">{t('ddsPage.class_COGS_long')}</option>
                <option value="OPEX">{t('ddsPage.class_OPEX_long')}</option>
                <option value="INCOME_TRANSFER">{t('ddsPage.class_INCOME_TRANSFER')}</option>
              </Select>
            </Field>
          )}
        </div>

        {!payBuyer && !typedIncome && !(form.type === 'EXPENSE' && agentMode) && (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="dds-form-category" className="text-xs font-medium text-fg-secondary">
              {t('common.category')}
              <span className="ml-0.5 text-danger" aria-hidden="true">
                *
              </span>
            </label>
            <button
              type="button"
              onClick={() => setIsNewCategory((v) => !v)}
              disabled={saving}
              className="text-xs font-medium text-accent hover:underline disabled:opacity-60"
            >
              {isNewCategory ? t('ddsPage.form_category_pick') : t('ddsPage.form_category_new')}
            </button>
          </div>
          {isNewCategory ? (
            <Input
              id="dds-form-category"
              value={newCategoryName}
              onChange={(e) => {
                setNewCategoryName(e.target.value);
                if (e.target.value.trim()) setErrors((prev) => ({ ...prev, category: undefined }));
              }}
              placeholder={t('ddsPage.form_category_placeholder')}
              invalid={!!errors.category}
              disabled={saving}
            />
          ) : (
            <Select id="dds-form-category" value={form.categoryName} onChange={(e) => changeCategory(e.target.value)} disabled={saving}>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
          {errors.category && (
            <p role="alert" className="mt-1 text-xs text-danger">
              {errors.category}
            </p>
          )}
          {isTrust && (
            <p className="mt-2 flex items-start gap-2 rounded-control bg-info-soft px-3 py-2 text-xs text-info">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{form.type === 'INCOME' ? t('ddsPage.form_trust_note') : t('ddsPage.form_trust_income_only')}</span>
            </p>
          )}
          {isStoreIncome && (
            <p className="mt-2 flex items-start gap-2 rounded-control bg-info-soft px-3 py-2 text-xs text-info">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{form.type === 'INCOME' ? t('ddsPage.form_store_income_note') : t('ddsPage.form_store_income_only')}</span>
            </p>
          )}
          {isQodirPayment && (
            <p className="mt-2 flex items-start gap-2 rounded-control bg-info-soft px-3 py-2 text-xs text-info">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{form.type === 'INCOME' ? t('ddsPage.form_qodir_note') : t('ddsPage.form_qodir_income_only')}</span>
            </p>
          )}
        </div>
        )}

        {needsStore && !payBuyer && (
          <Field
            label={t('ddsPage.form_store')}
            required={!typedIncome}
            htmlFor="dds-form-store"
            hint={t('ddsPage.form_store_deposit_hint')}
            error={errors.store || (storesError ? t('ddsPage.form_store_load_error') : undefined)}
          >
            <Select
              id="dds-form-store"
              value={form.storeId}
              onChange={(e) => {
                patch({ storeId: e.target.value });
                if (e.target.value) setErrors((prev) => ({ ...prev, store: undefined }));
              }}
              invalid={!!errors.store}
              disabled={saving || storesLoading}
            >
              <option value="">{storesLoading ? t('common.loading') : t('ddsPage.form_store_placeholder')}</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {!typedIncome && (
          <Field label={t('ddsPage.form_person')} htmlFor="dds-form-person" hint={t('ddsPage.form_person_hint')}>
            <Input
              id="dds-form-person"
              value={form.sourcePerson}
              onChange={(e) => patch({ sourcePerson: e.target.value })}
              disabled={saving}
            />
          </Field>
        )}

        <Field label={t('common.comment')} htmlFor="dds-form-description">
          <Textarea
            id="dds-form-description"
            rows={2}
            value={form.description}
            onChange={(e) => patch({ description: e.target.value })}
            disabled={saving}
            placeholder={t('ddsPage.form_description_placeholder')}
          />
        </Field>

        {!(typedIncome && form.incomeType === 'TRANSFER') && (
          <ExtraFields criteria={criteria} type={form.type} values={extra} onChange={setExtra} disabled={saving} />
        )}

        {/* "Tuzatish": yopilgan oydagi xato joriy oyda shu yozuv bilan tuzatiladi (asl operatsiyaga havola) */}
        <Field label={t('periods.corrects_label')} hint={t('periods.corrects_hint')} htmlFor="dds-form-corrects">
          <Input
            id="dds-form-corrects"
            value={form.correctsTxNumber}
            onChange={(e) => patch({ correctsTxNumber: e.target.value })}
            disabled={saving}
            placeholder="TX-1042"
          />
        </Field>
      </form>
    </Modal>
  );
};
