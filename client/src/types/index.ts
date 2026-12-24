export type Role =
  | 'ADMIN'
  | 'MANAGER'
  | 'CASHIER'
  | 'OPERATOR'
  | 'VIEWER'
  | 'CFO'
  | 'COO'
  | 'CALL_CENTER_HEAD'
  | 'CALL_CENTER_AGENT'
  | 'STOREKEEPER'
  | 'SELLER'
  | 'HR_MANAGER'
  | 'AGENT'
  | 'REGISTRATURA'
  | 'TV';

export type DealStatus =
  | 'IN_WAREHOUSE'
  | 'SOLD'
  | 'IN_TRANSIT'
  | 'PENDING'
  | 'NEED_TO_BUY'
  | 'MONEY_RECEIVED'
  | 'PARTIAL_AMOUNT';

export type PaymentStatus = 'PAID' | 'DEBT' | 'PARTIAL';

// Bitimni tasdiqlash holati (operator kiritadi → agent/admin tasdiqlaydi)
export type ApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface User {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  telegramId?: string;
  isActive: boolean;
  // Agentlik bog'lanishi (AGENT va uning OPERATORlari uchun)
  agencyId?: string | null;
  agencyName?: string | null;
  // Operator qaysi agentga tegishli
  parentAgentId?: string | null;
  // Telegram akkaunt ulanganmi
  telegramLinked?: boolean;
}

export interface Store {
  id: string;
  name: string;
  contactPhone?: string;
  address?: string;
  /** false — yashirilgan (yangi chekda tanlanmaydi, eski cheklarda va filtrlarda ko'rinadi) */
  isActive?: boolean;
}

export interface Provider {
  id: string;
  name: string;
  defaultDiscount: number;
  isDaftarDefault: boolean;
}

export interface Agency {
  id: string;
  name: string;
  phone?: string;
  agents?: Agent[];
}

export interface Agent {
  id: string;
  agencyId: string;
  name: string;
  phone?: string;
}

export interface Buyer {
  id: string;
  name: string;
  phone?: string;
  isWholesale: boolean;
}

export interface Partner {
  id: string;
  name: string;
  phone?: string;
}

export interface CommissionRule {
  id: string;
  name: string;
  storeId?: string;
  store?: Store;
  providerId?: string;
  provider?: Provider;
  ratePercent: number;
  priority: number;
  isActive: boolean;
}

// Bitim ichidagi tovar qatori
export interface DealItem {
  id: string;
  position: number;
  productName: string;
  color?: string | null;
  storageGb?: number | null;
  imei1?: string | null;
  imei2?: string | null;
  quantity: number;
  price: number;
  /** Server imei1 ni eski nom bilan ham qaytaradi */
  imeiBarcode?: string | null;
}

export interface Deal {
  /** TZ Meta Ads: mijoz manbai va bog'langan reklama lidi */
  clientSource?: string | null;
  leadId?: string | null;
  lead?: { id: string; leadNumber: number; agentId: string | null; source: string; status: string; agent?: { name: string } | null } | null;
  id: string;
  dealNumber: number;
  date: string;
  sellerName: string;
  /** Registrator (Registratura xodimi); yo'q bo'lsa null — eski bitimlarda faqat sellerName bor */
  registrator?: { id: string; fullName: string; username?: string } | null;
  providerId: string;
  provider?: Provider;
  isDaftar: boolean;
  customerName?: string;
  customerPhone1?: string;
  customerPhone2?: string;
  contractUrl?: string;
  passportPhotoUrl?: string;
  storeId: string;
  store?: Store;
  customerLimit: number;
  withdrawnLimit: number;
  agentAmount: number;
  totalPurchaseCost: number;
  purchaseDiscountPct: number;
  agentPct: number;
  calculatedAmount: number;
  remainingLimit: number;
  differenceAmount: number;
  isActualDeviceSale: boolean;
  productName?: string;
  quantity: number;
  imeiBarcode?: string;
  status: DealStatus;
  agencyId?: string;
  agency?: Agency;
  agentId?: string;
  agent?: Agent;
  extraDaftar: number;
  qodirDebt: number;
  qodirBalance: number;
  greenBazarBalance: number;
  trustBalance: number;
  totalExtraBalance: number;
  buyerId?: string;
  buyer?: Buyer;
  saleDate?: string;
  salePrice: number;
  paidTransfer: number;
  paidCashUzs: number;
  paidCashUsd: number;
  paidBank: number;
  exchangeRate: number;
  profit: number;
  marginPct: number;
  receivedFromBuyer: number;
  debtRemainder: number;
  paymentStatus: PaymentStatus;
  note?: string;
  // --- Tasdiqlash va Trust ---
  approvalStatus?: ApprovalStatus;
  approvedAt?: string | null;
  rejectReason?: string | null;
  trustDebtAmount?: number;
  /** Server tayyorlab beradigan "DD.MM.YYYY HH:mm" (Asia/Tashkent) */
  dateTimeLabel?: string;
  imei2?: string | null;
  items?: DealItem[];
  createdBy?: { id: string; fullName: string; role: Role } | null;
  // --- Bitimlar sahifasi uchun qo'shimcha (server serializeDeal qaytaradi) ---
  /** Bitim kuni "YYYY-MM-DD" (Asia/Tashkent) — tahrir formasi uchun */
  dateYmd?: string;
  approvedBy?: { id: string; fullName: string; role: Role } | null;
  /** DDS'ga yozilgan chek xarajati (yo'q bo'lsa null) */
  checkExpense?: {
    id: string;
    txNumber: string;
    amount: number;
    account: 'CASH' | 'BANK_CARD' | 'SETTLEMENT_ACCOUNT';
    dateTime: string;
  } | null;
  color?: string | null;
  statusChangeReason?: string | null;
  debtDueDate?: string | null;
  createdAt?: string;
  // --- 23.11.2026: registrator xatolariga qarshi ---
  /** Provayderdagi shartnoma raqami (noyob) */
  contractNumber?: string | null;
  /** Mijozga FAKTIK berilgan summa (kassir yoki tasdiqlovchi) */
  actualPaidAmount?: number | string | null;
  /** "Kutilmoqda"/"Sotib olish kerak" 3 kundan ko'p — qizil */
  isStale?: boolean;
  /** Tovarsiz ilova cheki (Payme, Uzum, Birzum, Hamroh, Open) */
  noGoods?: boolean;
  attachmentCount?: number;
}

export interface DdsTransaction {
  /** Provayder qaytargan pul: qaysi davr uchun ("2026-12" | "2026-12-01..2026-12-15" | "ALL") */
  payMonth?: string | null;
  id: string;
  txNumber: string;
  isLate?: boolean;
  lateReason?: string | null;
  correctsId?: string | null;
  // Kirim TZ: tur, valyuta, storno
  incomeType?: string | null;
  incomeTypeLabel?: string | null;
  incomeSubtype?: string | null;
  counterpartyId?: string | null;
  currency?: string;
  amountCurrency?: number | null;
  rate?: number | null;
  stornoOfId?: string | null;
  stornoReason?: string | null;
  stornedAt?: string | null;
  transferPairId?: string | null;
  needsReview?: boolean;
  reviewReason?: string | null;
  confirmedAt?: string | null;
  links?: { kind: string; dealId: string | null; dealNumber: number | null; debtCardId: string | null; amount: number }[];
  attachmentCount?: number;
  /** Qo'shimcha mezonlar (egasi, 15.12.2026) */
  extra?: { id: string; name: string; value: string }[];
  dateTime: string;
  type: 'INCOME' | 'EXPENSE';
  account: 'CASH' | 'BANK_CARD' | 'SETTLEMENT_ACCOUNT';
  expenseType: 'COGS' | 'OPEX' | 'INCOME_TRANSFER';
  categoryName: string;
  sourcePerson: string;
  amount: number;
  description?: string;
  // Server qo'shimcha maydonlari (GET /api/dds)
  /** DD.MM.YYYY HH:mm (Asia/Tashkent) */
  dateTimeLabel?: string;
  /** Yozuv manbasi */
  source?: 'MANUAL' | 'DEAL_CHECK' | 'TRUST_PAYMENT' | 'STORE_PAYMENT' | 'QODIR_PAYMENT' | 'SYNC';
  dealId?: string | null;
  deal?: { id: string; dealNumber: number | string } | null;
}

export interface DebtRecord {
  id: string;
  debtorName: string;
  roleDescription?: string;
  telegram?: string;
  contactPhone?: string;
  amountUsd: number;
  amountUzs: number;
  remainingAmount: number;
  note?: string;
  weOwe: boolean;
  isConfirmed: boolean;
  debtReason?: string;
  contractDate?: string;
  repaymentDate?: string;
}

export interface HandoverChecklist {
  id: string;
  orderNum: number;
  title: string;
  comment?: string;
  status: string;
  actDone: boolean;
  applicationTaken: boolean;
}

export interface StaffKPIPlan {
  id: string;
  roleName: string;
  reportType: string;
  reportFormat: string;
  kpiDetails: string;
}

export interface EmployeeSalary {
  id: string;
  employeeName: string;
  position: string;
  baseSalary: number;
  bonusAmount: number;
  totalAmount: number;
  paymentDate?: string;
  isPaid: boolean;
  note?: string;
}
