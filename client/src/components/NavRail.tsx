import React from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from '../context/LanguageContext';
import { cn } from '../lib/cn';
import { GROUP_ICON, badgeFor, isMenuItemActive, useNavMenu, type NavBadges } from './Sidebar';
import { useLocation } from 'react-router-dom';

/**
 * Keng ekran navigatsiyasi (skevomorf qobiq):
 *   NavRail     — chapdagi tik "tabletka": BO'LIMLAR (Asosiy, Savdo, Moliya, Hamkorlar, Jamoa, Sozlamalar)
 *   SectionTabs — pastdagi yotiq "tabletka": tanlangan bo'limning SAHIFALARI
 * Mobilda ikkalasi ham yashirin — u yerda yon menyu (Sidebar) va BottomNav ishlaydi.
 */
export const NavRail: React.FC<{ badges: NavBadges }> = ({ badges }) => {
  const { t } = useTranslation();
  const { groups, activeGroup } = useNavMenu();
  if (groups.length < 2) return null;

  return (
    <nav
      aria-label={t('layout.main_nav')}
      className="fm-nav fm-pill no-print fixed left-4 top-1/2 z-40 hidden max-h-[calc(100vh-7rem)] w-[4.75rem] -translate-y-1/2 flex-col gap-1 overflow-y-auto rounded-[2.375rem] p-2 lg:flex"
    >
      {groups.map(({ group, items }) => {
        const Icon = GROUP_ICON[group];
        const active = activeGroup?.group === group;
        const badge = items.reduce((sum, item) => sum + badgeFor(item.to, badges), 0);
        return (
          <NavLink
            key={group}
            to={items[0].to}
            title={items.map((item) => t(`menu.${item.key}`)).join(' · ')}
            aria-current={active ? 'true' : undefined}
            className={cn(
              'group relative flex flex-col items-center gap-1 rounded-[1.75rem] px-1 py-2 text-[10.5px] leading-tight transition-colors',
              active ? 'font-semibold text-white' : 'font-medium text-nav-muted hover:text-white'
            )}
          >
            <span
              className={cn(
                'flex h-10 w-10 items-center justify-center rounded-full transition-transform duration-200',
                active ? 'fm-knob' : 'group-hover:bg-white/10'
              )}
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <span className="max-w-full truncate">{t(`menu.group.${group}`)}</span>
            {badge > 0 && (
              <span className="absolute right-1.5 top-1 min-w-[1.125rem] rounded-full bg-spark px-1 text-center text-[10px] font-bold leading-[1.125rem] text-white">
                {badge}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
};

export const SectionTabs: React.FC<{ badges: NavBadges }> = ({ badges }) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { activeGroup } = useNavMenu();
  if (!activeGroup || activeGroup.items.length < 2) return null;

  return (
    <nav
      aria-label={t(`menu.group.${activeGroup.group}`)}
      className="fm-nav fm-pill no-print fixed bottom-4 left-1/2 z-40 hidden max-w-[calc(100vw-9rem)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-full p-1.5 lg:flex"
    >
      {activeGroup.items.map((item) => {
        const active = isMenuItemActive(item, pathname);
        const badge = badgeFor(item.to, badges);
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            title={t(`menu.${item.key}_sub`)}
            className={cn(
              'flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[13px] transition-colors',
              active ? 'fm-knob font-semibold' : 'font-medium text-nav-muted hover:bg-white/10 hover:text-white'
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t(`menu.${item.key}`)}
            {badge > 0 && (
              <span className="min-w-[1.25rem] rounded-full bg-spark px-1.5 text-center text-[11px] font-bold leading-5 text-white">{badge}</span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
};
