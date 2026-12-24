import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Layers,
  Warehouse,
  BadgeDollarSign,
  CreditCard,
  Users,
  TrendingUp,
  ArrowDownUp,
  Wallet,
  CalendarCheck,
  Calculator,
  Bot,
  Receipt,
  PieChart,
  Settings2,
  X,
  Smartphone,
  FileBarChart,
  PhoneCall,
  UserCheck,
  ShieldCheck,
  Handshake,
  UsersRound,
  Store,
  BookOpen,
  ClipboardList,
  ClipboardPen,
  ShieldAlert,
  ListChecks,
  FileSpreadsheet,
  Bell,
  Home,
  ShoppingBag,
  Landmark,
  CalendarRange,
  CalendarCheck2,
  Network,
  SlidersHorizontal,
  Target,
  Gauge,
  Tv,
  Banknote,
  type LucideIcon,
} from 'lucide-react';
import { useRealtime, useSocket } from '../context/SocketContext';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/cn';
import { BrandMark } from './ui/BrandMark';


// ---------------------------------------------------------------------------
// RBAC: rolning bosh sahifasi va ruxsat etilgan marshrutlari.
// Yangi marshrut qo'shilsa: (1) shu yerda rollarga bering, (2) pastdagi MENU ga yozing,
// (3) App.tsx da <Route> va sarlavha kalitini qo'shing, (4) nav.ts ga menu.*/title.* tarjimasini yozing.
// ---------------------------------------------------------------------------
export const ROLE_DEFAULT_HOME: Record<string, string> = {
  ADMIN: '/',
  CFO: '/dds',
  COO: '/deals',
  CALL_CENTER_HEAD: '/leads',
  CALL_CENTER_AGENT: '/leads',
  OPERATOR: '/deals',
  AGENT: '/deals',
  REGISTRATURA: '/deals',
  STOREKEEPER: '/warehouse',
  SELLER: '/sales',
  HR_MANAGER: '/hr',
  VIEWER: '/',
  MANAGER: '/deals',
  CASHIER: '/dds',
  TV: '/tv',
};

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  ADMIN: [
    '/', '/leads', '/deals', '/warehouse', '/sales', '/debtors', '/agents',
    '/agents-swot', '/hr', '/dds', '/trust', '/balance', '/daily', '/finmodel',
    '/bot-deals', '/bot-payments', '/finances', '/references', '/users', '/team',
    '/registratura', '/stores', '/qodir-ledger', '/daftar', '/control', '/periods', '/app-debts', '/income-reports'
  ],
  CFO: [
    '/periods', '/app-debts', '/income-reports', '/dds', '/trust', '/stores', '/qodir-ledger', '/daftar', '/balance', '/debtors', '/daily', '/finances', '/finmodel', '/agents', '/references', '/control'
  ],
  COO: [
    '/deals', '/warehouse', '/sales', '/leads', '/debtors', '/agents', '/agents-swot', '/daily', '/trust',
    '/stores', '/qodir-ledger', '/daftar', '/control', '/app-debts', '/income-reports'
  ],
  CALL_CENTER_HEAD: [
    '/leads', '/hr', '/deals', '/agents', '/agents-swot'
  ],
  CALL_CENTER_AGENT: [
    '/leads', '/deals', '/hr'
  ],
  // Operator faqat bitim kiritadi
  OPERATOR: [
    '/deals'
  ],
  // Agent: bitimlar, o'z kabineti (/agents) va operatorlarini boshqarish (/team)
  AGENT: [
    '/deals', '/agents', '/team'
  ],
  // Registratura: faqat bitimlar (chek kiritadi, tahrirlay/o'chira olmaydi)
  REGISTRATURA: [
    '/deals'
  ],
  STOREKEEPER: [
    '/warehouse', '/deals'
  ],
  SELLER: [
    '/sales', '/warehouse', '/debtors'
  ],
  HR_MANAGER: [
    '/hr', '/daily'
  ],
  VIEWER: [
    '/', '/periods', '/app-debts', '/income-reports', '/deals', '/finances', '/finmodel', '/agents-swot', '/trust', '/stores', '/qodir-ledger', '/daftar', '/control'
  ],
  MANAGER: ['/deals', '/warehouse', '/sales', '/debtors', '/agents', '/daily', '/trust', '/stores', '/qodir-ledger', '/daftar', '/control', '/app-debts', '/income-reports'],
  // Kassir: Bitimlar — pul berayotganda chekni o'zi tasdiqlaydi (egasi, 07.12.2026)
  CASHIER: ['/deals', '/dds', '/daily', '/balance', '/bot-payments', '/trust', '/stores', '/qodir-ledger', '/daftar']
};
// Vazifalar (Kaizen) — HAMMA rol uchun ochiq (har kim o'z vazifasini ko'radi va taklif yozadi; egasi, 29.11.2026)
for (const list of Object.values(ROLE_PERMISSIONS)) if (!list.includes('/kaizen')) list.push('/kaizen');
// Davomat — HAMMA rol uchun (har kim o'z belgisini qo'yadi; kimni ko'rishi serverda tuzilma bo'yicha cheklanadi)
for (const list of Object.values(ROLE_PERMISSIONS)) if (!list.includes('/attendance')) list.push('/attendance');
// Xodimlar (tuzilma): rahbarlar; Sozlamalar ma'lumotnomasi: admin (tahrir) va ops (ko'rish)
for (const role of ['ADMIN', 'COO', 'CFO', 'HR_MANAGER', 'MANAGER', 'CALL_CENTER_HEAD']) ROLE_PERMISSIONS[role].push('/staff');
for (const role of ['ADMIN', 'COO']) ROLE_PERMISSIONS[role].push('/settings');
// Target (Meta Ads) — kim nimani ko'rishini server belgilaydi (Jahongir agentligidan tashqaridagilarga 403)
for (const role of ['ADMIN', 'COO', 'CFO', 'MANAGER', 'VIEWER', 'AGENT', 'OPERATOR']) ROLE_PERMISSIONS[role].push('/target');
// Samaradorlik (16.12.2026): rahbarlar — umumiy dashbord; operator va registrator — faqat o'z dashbordi (server cheklaydi)
for (const role of ['ADMIN', 'COO', 'CFO', 'MANAGER', 'VIEWER', 'OPERATOR', 'REGISTRATURA']) ROLE_PERMISSIONS[role].push('/performance');
// Registratorlar ish haqi KPI (TZ 21.12.2026): registrator — o'zi, moliyachi va admin — hammasi
// Ish haqi (21.12.2026): HAMMA rol — ADMIN/CFO hamma xodimlarni, qolganlar o'z jamoasini ko'radi (server cheklaydi)
for (const list of Object.values(ROLE_PERMISSIONS)) if (!list.includes('/payroll')) list.push('/payroll');
// TV dashboard (24.12.2026): TV roli FAQAT shu sahifani ochadi; rahbarlar ham ko'ra oladi
for (const role of ['ADMIN', 'COO', 'CFO', 'MANAGER']) ROLE_PERMISSIONS[role].push('/tv');
ROLE_PERMISSIONS.TV = ['/tv'];

/** Berilgan yo'l rol uchun ochiqmi. `/agents` ruxsati `/agents-swot` ni OCHMAYDI (aniq yoki ichki yo'l). */
export function isPathAllowed(role: string | undefined, pathname: string): boolean {
  const allowed = ROLE_PERMISSIONS[role || 'OPERATOR'] || ROLE_PERMISSIONS.OPERATOR;
  return allowed.some((p) => p === pathname || (p !== '/' && pathname.startsWith(p + '/')));
}

export type MenuGroup = 'main' | 'sales' | 'finance' | 'partners' | 'team' | 'settings';

export interface MenuItem {
  to: string;
  /** nav.ts dagi kalit: menu.<key> (nom) va menu.<key>_sub (tavsif — faqat title/hover da) */
  key: string;
  icon: LucideIcon;
  group: MenuGroup;
}

// Bo'limlar mazmun bo'yicha (01.12.2026 da qayta tartiblangan — har bo'limda ko'pi bilan 6 sahifa):
//   Asosiy    — dashboard va vazifalar (har kuni ochiladigan)
//   Savdo     — mijoz → bitim → tovar → sotuv → qarz
//   Moliya    — kompaniyaning o'z puli: DDS, kunlik hisob, balans, hisobotlar
//   Hamkorlar — biz bilan hisob-kitob qiladiganlar: Trust, do'konlar, Qodir aka, Daftar, nazorat/sverka
//   Jamoa     — agentlar, operatorlar, registratura, xodimlar
//   Sozlamalar
// Keng ekranda: chap rels = bo'limlar, pastki tasma = bo'lim sahifalari. Mobilda — yon menyu (ro'yxat).
export const MENU: MenuItem[] = [
  { to: '/', key: 'dashboard', icon: LayoutDashboard, group: 'main' },
  { to: '/kaizen', key: 'kaizen', icon: ListChecks, group: 'main' },
  { to: '/attendance', key: 'attendance', icon: CalendarCheck2, group: 'main' },

  { to: '/leads', key: 'leads', icon: PhoneCall, group: 'sales' },
  { to: '/deals', key: 'deals', icon: Layers, group: 'sales' },
  { to: '/target', key: 'target', icon: Target, group: 'sales' },
  { to: '/bot-deals', key: 'bot_deals', icon: Bot, group: 'sales' },
  { to: '/sales', key: 'sales', icon: BadgeDollarSign, group: 'sales' },
  { to: '/warehouse', key: 'warehouse', icon: Warehouse, group: 'sales' },
  { to: '/debtors', key: 'debtors', icon: CreditCard, group: 'sales' },

  { to: '/dds', key: 'dds', icon: ArrowDownUp, group: 'finance' },
  { to: '/daily', key: 'daily', icon: CalendarCheck, group: 'finance' },
  { to: '/balance', key: 'balance', icon: Wallet, group: 'finance' },
  { to: '/finances', key: 'finances', icon: PieChart, group: 'finance' },
  { to: '/finmodel', key: 'finmodel', icon: Calculator, group: 'finance' },
  { to: '/bot-payments', key: 'bot_payments', icon: Receipt, group: 'finance' },
  { to: '/app-debts', key: 'app_debts', icon: Smartphone, group: 'finance' },
  { to: '/income-reports', key: 'income_reports', icon: FileBarChart, group: 'finance' },
  { to: '/periods', key: 'periods', icon: CalendarRange, group: 'finance' },

  { to: '/trust', key: 'trust', icon: Handshake, group: 'partners' },
  { to: '/stores', key: 'stores', icon: Store, group: 'partners' },
  { to: '/qodir-ledger', key: 'qodir_ledger', icon: BookOpen, group: 'partners' },
  { to: '/daftar', key: 'daftar', icon: ClipboardList, group: 'partners' },
  { to: '/control', key: 'control', icon: ShieldAlert, group: 'partners' },

  { to: '/staff', key: 'staff', icon: Network, group: 'team' },
  { to: '/performance', key: 'performance', icon: Gauge, group: 'team' },
  { to: '/payroll', key: 'payroll', icon: Banknote, group: 'team' },
  { to: '/tv', key: 'tv', icon: Tv, group: 'team' },
  { to: '/agents', key: 'agents', icon: Users, group: 'team' },
  { to: '/agents-swot', key: 'agents_swot', icon: TrendingUp, group: 'team' },
  { to: '/team', key: 'team', icon: UsersRound, group: 'team' },
  { to: '/registratura', key: 'registratura', icon: ClipboardPen, group: 'team' },
  { to: '/hr', key: 'hr', icon: UserCheck, group: 'team' },

  { to: '/references', key: 'references', icon: Settings2, group: 'settings' },
  { to: '/users', key: 'users', icon: ShieldCheck, group: 'settings' },
  { to: '/settings', key: 'rules', icon: SlidersHorizontal, group: 'settings' },
];

export const GROUP_ORDER: MenuGroup[] = ['main', 'sales', 'finance', 'partners', 'team', 'settings'];

export const GROUP_ICON: Record<MenuGroup, LucideIcon> = {
  main: Home,
  sales: ShoppingBag,
  finance: Landmark,
  partners: Handshake,
  team: UsersRound,
  settings: Settings2,
};

export interface NavGroup {
  group: MenuGroup;
  items: MenuItem[];
}

/** Yo'l shu menyu bandiga tegishlimi (aniq yoki ichki yo'l, masalan /stores/12). */
export function isMenuItemActive(item: MenuItem, pathname: string): boolean {
  return item.to === '/' ? pathname === '/' : pathname === item.to || pathname.startsWith(item.to + '/');
}

/** Joriy foydalanuvchi roliga ochiq menyu: bo'limlar va hozir ochiq turgan bo'lim. */
export function useNavMenu(): { groups: NavGroup[]; activeGroup: NavGroup | undefined; items: MenuItem[] } {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const role = user?.role || 'OPERATOR';
  const allowed = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.OPERATOR;
  const items = role === 'ADMIN' ? MENU : MENU.filter((item) => allowed.includes(item.to));
  const groups = GROUP_ORDER.map((group) => ({ group, items: items.filter((item) => item.group === group) })).filter(
    (g) => g.items.length > 0
  );
  const activeGroup = groups.find((g) => g.items.some((item) => isMenuItemActive(item, pathname)));
  return { groups, activeGroup, items };
}

export interface NavBadges {
  /** ADMIN: tasdiq kutayotgan bitimlar soni */
  pendingDeals: number;
  /** Telegram cheklar bo'yicha yangi xabarlar */
  botPayments: number;
}

/** Menyu nishonlari — AppLayout bir marta chaqiradi va rels/tasma/yon menyuga uzatadi. */
export function useNavBadges(): NavBadges {
  const { user } = useAuth();
  const { notifications } = useSocket();
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'CASHIER'; // tasdiqlovchilar: admin va kassir
  const [pendingDeals, setPendingDeals] = useState(0);
  const loadPendingDeals = useCallback(() => {
    axios
      .get('/api/deals/pending-count')
      .then((res) => setPendingDeals(Number(res.data?.count) || 0))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (isAdmin) loadPendingDeals();
    else setPendingDeals(0);
  }, [isAdmin, loadPendingDeals]);
  useRealtime('deals:updated', loadPendingDeals, isAdmin);
  return { pendingDeals, botPayments: notifications.length };
}

/** Bitta menyu bandining nishoni (0 — ko'rsatilmaydi). */
export function badgeFor(to: string, badges: NavBadges): number {
  if (to === '/deals') return badges.pendingDeals;
  if (to === '/bot-payments') return badges.botPayments;
  return 0;
}

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenInstall?: () => void;
  onOpenExport?: () => void;
  onOpenNotifications?: () => void;
  badges: NavBadges;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose, onOpenInstall, onOpenExport, onOpenNotifications, badges }) => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { groups, items: visibleMenuItems } = useNavMenu();

  const userRole = user?.role || 'OPERATOR';
  // Registratura: moliyaviy raqamlar yashirin — eksport va AI yordamchi ko'rsatilmaydi
  const financeHidden = userRole === 'REGISTRATURA';

  // ADMIN: tasdiq kutayotgan bitimlar soni ("Bitimlar" yonidagi nishon). Xato bo'lsa nishon ko'rinmaydi.
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'CASHIER'; // tasdiqlovchilar: admin va kassir
  // Bitta-ikkita bandi bor rollarda (operator) bo'lim sarlavhasi ortiqcha
  const showGroupLabels = visibleMenuItems.length > 4;

  // Yordamchi amallar (faqat mobil menyuda — desktopda ular yuqori panelda turadi)
  const utilityButton =
    'flex min-h-touch w-full items-center gap-3 rounded-control px-3 text-left text-sm font-medium text-nav-muted transition-colors hover:bg-white/[0.07] hover:text-white';

  return (
    <>
      {/* Mobil: orqa fon */}
      {isOpen && <div className="fixed inset-0 z-[45] bg-overlay/60 backdrop-blur-[2px] lg:hidden" onClick={onClose} aria-hidden="true" />}

      <aside
        className={cn(
          'fm-nav no-print fixed bottom-0 left-0 top-0 z-50 flex w-64 max-w-[85vw] flex-col border-r border-white/[0.06]',
          'pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] transition-transform duration-200 ease-out lg:hidden',
          isOpen ? 'translate-x-0 shadow-pop' : '-translate-x-full'
        )}
      >
        {/* Brend */}
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <BrandMark className="h-9 w-9" />
            <div className="min-w-0">
              <p className="truncate font-display text-[17px] font-bold leading-tight tracking-tight text-white">
                Macmobi <span className="align-middle text-[11px] font-semibold tracking-[0.18em] text-nav-muted">ERP</span>
              </p>
              <p className="truncate text-xs leading-snug text-nav-muted">{t(`roles.${userRole}`, t('roles.unknown'))}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('layout.close_menu')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-nav-muted transition-colors hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigatsiya — bo'limlarga guruhlangan, bir qatorli bandlar (tavsif faqat title da) */}
        <nav aria-label={t('layout.main_nav')} className="flex-1 overflow-y-auto px-3 pb-4 pt-1">
          {groups.map(({ group, items }, groupIndex) => (
            <div key={group} className={cn(groupIndex > 0 && 'mt-4')}>
              {showGroupLabels && (
                <p className="mb-1 px-3 text-xs font-semibold text-nav-muted/70">{t(`menu.group.${group}`)}</p>
              )}
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = item.icon;
                  const isPendingBadge = item.to === '/deals' && isAdmin;
                  const badge = badgeFor(item.to, badges);
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.to === '/'}
                        onClick={() => onClose()}
                        title={t(`menu.${item.key}_sub`)}
                        className={({ isActive }) =>
                          cn(
                            'group flex min-h-touch items-center gap-3 rounded-control px-3 text-sm transition-colors lg:min-h-[2.375rem]',
                            isActive
                              ? 'fm-knob font-semibold'
                              : 'font-medium text-nav-muted hover:bg-white/[0.07] hover:text-white'
                          )
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <Icon
                              className={cn('h-[18px] w-[18px] shrink-0', !isActive && 'opacity-80 group-hover:opacity-100')}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1 truncate">{t(`menu.${item.key}`)}</span>
                            {badge > 0 ? (
                              <span
                                aria-label={t(isPendingBadge ? 'notifications.pending_badge' : 'layout.new_notifications', { count: badge })}
                                title={isPendingBadge ? t('notifications.pending_badge', { count: badge }) : undefined}
                                className={cn(
                                  'min-w-[1.375rem] rounded-full px-1.5 py-0.5 text-center text-[11px] font-bold tabular-nums leading-tight',
                                  isPendingBadge ? 'bg-spark text-white' : 'bg-danger-solid text-white'
                                )}
                              >
                                {badge}
                              </span>
                            ) : (
                              // Logotipdagi to'q sariq nuqta — faol band belgisi
                              isActive && <span className="fm-nav-dot h-1.5 w-1.5 shrink-0 rounded-full bg-spark" aria-hidden="true" />
                            )}
                          </>
                        )}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Yordamchi amallar — faqat mobil menyuda (desktopda yuqori panelda bor) */}
        <div className="shrink-0 space-y-0.5 border-t border-white/10 px-3 py-2 lg:hidden">
          {onOpenExport && !financeHidden && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenExport();
              }}
              className={cn(utilityButton, 'md:hidden')}
            >
              <FileSpreadsheet className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span className="truncate">{t('header.export_full')}</span>
            </button>
          )}
          {!financeHidden && (
          <button
            type="button"
            onClick={() => {
              onClose();
              window.dispatchEvent(new CustomEvent('open-ai-assistant'));
            }}
            title={t('layout.ai_agent_sub')}
            className={cn(utilityButton, 'md:hidden')}
          >
            <Bot className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span className="truncate">{t('layout.ai_agent')}</span>
          </button>
          )}
          {onOpenNotifications && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenNotifications();
              }}
              title={t('notifications.menu_sub')}
              className={cn(utilityButton, 'md:hidden')}
            >
              <Bell className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span className="truncate">{t('notifications.menu')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenInstall?.();
            }}
            title={t('layout.install_app_sub')}
            className={utilityButton}
          >
            <Smartphone className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span className="truncate">{t('layout.install_app')}</span>
          </button>
        </div>

        {/* Vaqt zonasi (til va mavzu almashtirgichlari yuqori panelda) */}
        <p className="shrink-0 border-t border-white/10 px-6 py-3 text-xs text-nav-muted/80">
          {t('layout.tashkent_time')}: UTC+5
        </p>
      </aside>
    </>
  );
};
