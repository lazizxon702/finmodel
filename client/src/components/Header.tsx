import React from 'react';
import { Menu, FileSpreadsheet, LogOut, Smartphone, Bell, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { LanguageSwitcher, ThemeToggle } from './ui/Switchers';

interface HeaderProps {
  onOpenSidebar: () => void;
  onOpenExport: () => void;
  onOpenInstall?: () => void;
  onOpenNotifications?: () => void;
  title: string;
}

// To'q tasma ustidagi dumaloq ikonka-tugma (44px mobil, 40px desktop)
const iconButton =
  'inline-flex h-11 min-w-touch shrink-0 items-center justify-center gap-2 rounded-full border border-white/10 bg-white/[0.08] px-2.5 text-xs font-semibold text-nav-muted transition-colors hover:bg-white/15 hover:text-white sm:h-10 sm:min-w-[2.5rem]';

/**
 * Yuqori tasma — to'q "tabletka" (skevomorf qobiq): chapda foydalanuvchi, o'rtada AI so'rov qatori,
 * o'ngda til/mavzu/eksport/bildirishnoma/chiqish. Kontent ustida suzib turadi.
 */
export const Header: React.FC<HeaderProps> = ({ onOpenSidebar, onOpenExport, onOpenInstall, onOpenNotifications, title }) => {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
  const financeHidden = user?.role === 'REGISTRATURA';

  const fullName = user?.fullName || t('header.user');
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  return (
    <div className="no-print sticky top-0 z-30 px-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-4 lg:pt-3">
      <header className="fm-nav fm-pill flex h-14 items-center justify-between gap-2 rounded-full pl-2 pr-2 lg:pl-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <button type="button" onClick={onOpenSidebar} aria-label={t('layout.open_menu')} className={`${iconButton} lg:hidden`}>
            <Menu className="h-5 w-5" />
          </button>
          <div className="fm-knob hidden h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold sm:flex" aria-hidden="true">
            {initials || '?'}
          </div>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold text-white">
              <span className="hidden font-medium text-nav-muted xl:inline">{t('header.welcome')}, </span>
              {fullName}
            </p>
            <p className="truncate text-[11px] text-nav-muted">
              {t(`roles.${user?.role || 'OPERATOR'}`, t('roles.unknown'))}
              <span className="hidden 2xl:inline"> · {title}</span>
            </p>
          </div>
        </div>

        {/* O'rtada: AI yordamchi so'rov qatori (bosilganda AI oynasi ochiladi). Registratura'ga ko'rsatilmaydi */}
        {!financeHidden && (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('open-ai-assistant'))}
            title={t('layout.ai_agent')}
            className="fm-pill-well hidden h-10 w-full max-w-md shrink items-center gap-2.5 rounded-full pl-1.5 pr-4 text-left text-[13px] text-nav-muted transition-colors hover:text-white md:flex"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-300 via-fuchsia-400 to-orange-400 text-white shadow-[0_0_12px_rgb(217_70_239/0.6)]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="truncate font-mono text-xs">{t('header.ai_prompt')}</span>
          </button>
        )}

        <div className="flex flex-1 shrink-0 items-center justify-end gap-1.5">
          {/* Til: mobilda bitta ixcham tugma, xl+ da uch segment */}
          <LanguageSwitcher variant="cycle" className="!rounded-full xl:hidden" />
          <LanguageSwitcher className="hidden !rounded-full xl:inline-flex" />

          <ThemeToggle className="!rounded-full" />

          {/* Eksport — mobilda yon menyuda. Registratura'ga ko'rsatilmaydi (moliyaviy raqamlar yashirin) */}
          {!financeHidden && (
            <button type="button" onClick={onOpenExport} title={t('header.export_full')} aria-label={t('header.export_full')} className={`${iconButton} hidden md:inline-flex`}>
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              title={t('notifications.menu')}
              aria-label={t('notifications.menu')}
              className={`${iconButton} hidden md:inline-flex`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          {onOpenInstall && (
            <button type="button" onClick={onOpenInstall} title={t('layout.install_app')} aria-label={t('layout.install_app')} className={`${iconButton} hidden lg:inline-flex`}>
              <Smartphone className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={logout}
            aria-label={t('header.logout')}
            title={t('header.logout')}
            className={`${iconButton} hover:!bg-danger-solid hover:!text-white`}
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>
    </div>
  );
};
export default Header;
