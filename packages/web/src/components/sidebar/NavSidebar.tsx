import { Fragment, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUIStore } from '../../stores/uiStore';
import { useRoutineStore } from '../../stores/routineStore';
import { useRoutineLiveUpdates } from '../../hooks/useRoutineLiveUpdates';
import { cn } from '../../lib/cn';
import { NotificationNavItem } from '../notifications/NotificationNavItem';
import { useNavDestinations, type NavDestination } from './navDestinations';

function FleexLogo({ collapsed }: { collapsed: boolean }) {
  /* fleex.factory on the Factory, fleex.dev everywhere else (the desktop title bar does the same) */
  const onFactory = useLocation().pathname.startsWith('/factory');
  return (
    <div className={cn(
      'flex items-center border-b border-[var(--theme-border)] px-4 py-4',
      collapsed ? 'justify-center' : 'gap-2'
    )}>
      {/* Lightning bolt */}
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="shrink-0 text-[var(--theme-accent)]">
        <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" fill="currentColor" />
      </svg>
      {!collapsed && (
        <span className="text-base font-bold tracking-tight">
          <span className="text-[var(--theme-text-primary)]">fleex</span>
          <span className="text-[var(--theme-accent)]">{onFactory ? '.factory' : '.dev'}</span>
        </span>
      )}
    </div>
  );
}

export function NavSidebar() {
  const navigate = useNavigate();
  const navCollapsed = useUIStore((s) => s.navCollapsed);
  const toggleNav = useUIStore((s) => s.toggleNav);
  const loadRoutines = useRoutineStore((s) => s.load);
  // The badge must be right before the user ever opens /routines, so the nav —
  // always mounted — is what primes the list…
  useEffect(() => { void loadRoutines(); }, [loadRoutines]);
  // …and what keeps it live. A gate opening on a scheduled run must light the
  // badge up wherever the user happens to be, not on their next page reload.
  useRoutineLiveUpdates();
  const { main, meta } = useNavDestinations();
  const item = (dest: NavDestination) => (
    <NavItem key={dest.id} icon={dest.icon} label={dest.label} shortLabel={dest.shortLabel} active={dest.active} collapsed={navCollapsed} badge={dest.badge} onClick={() => navigate(dest.path)} />
  );
  return (
    <div className="flex h-full flex-col border-r border-[var(--theme-border)] bg-[var(--theme-bg-base)]">
      <FleexLogo collapsed={navCollapsed} />
      {/* Nav items scroll on short windows; logo and collapse toggle stay put. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden [scrollbar-width:none]">
        <div className="flex flex-1 flex-col gap-1 pt-2">
          {/* === Pulse notifications (first position) === */}
          <NotificationNavItem collapsed={navCollapsed} />
          {main.map((group, i) => (
            <Fragment key={i}>
              <div className="my-1 border-t border-[var(--theme-border-subtle)]" />
              {group.map(item)}
            </Fragment>
          ))}
        </div>

        {/* Config & meta - bottom of sidebar */}
        <div className="flex flex-col gap-1 border-t border-[var(--theme-border-subtle)] pt-1">
          {meta.map(item)}
        </div>
      </div>

      {/* Collapse/expand toggle */}
      <button
        className="flex items-center justify-center gap-1.5 border-t border-[var(--theme-border)] py-2.5 text-[var(--theme-text-muted)] transition-colors hover:bg-[var(--theme-bg-hover)] hover:text-[var(--theme-text-secondary)]"
        onClick={toggleNav}
        title={navCollapsed ? 'Expand navigation (Cmd+B)' : 'Collapse navigation (Cmd+B)'}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn('transition-transform', navCollapsed ? '' : 'rotate-180')}
        >
          <polyline points="6,4 10,8 6,12" />
        </svg>
        {!navCollapsed && (
          <span className="text-xs">Collapse</span>
        )}
      </button>
    </div>
  );
}

function NavItem({
  icon,
  label,
  shortLabel,
  active,
  collapsed,
  badge,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  shortLabel?: string;
  active: boolean;
  collapsed: boolean;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <button
      className={cn(
        'relative border-l-2 transition-colors',
        active
          ? 'border-[var(--theme-accent)] bg-[var(--theme-bg-hover)] text-[var(--theme-text-primary)]'
          : 'border-transparent text-[var(--theme-text-muted)] hover:bg-[var(--theme-bg-hover)] hover:text-[var(--theme-text-secondary)]',
        collapsed
          ? 'flex flex-col items-center gap-1 px-1 py-2'
          : 'flex items-center gap-2.5 px-4 py-3 text-[15px]'
      )}
      onClick={onClick}
      title={collapsed ? label : undefined}
    >
      <span className="relative flex-shrink-0">
        {icon}
        {badge && collapsed && (
          <span className="absolute -right-1.5 -top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--theme-accent-active)] text-[8px] font-bold text-[var(--theme-accent-fg)]">
            {badge}
          </span>
        )}
      </span>
      {collapsed ? (
        <span
          className={cn(
            'max-w-full truncate text-[10px] font-medium leading-none tracking-tight',
            active ? 'text-[var(--theme-accent)]' : 'text-[var(--theme-text-faint)]'
          )}
        >
          {shortLabel ?? label}
        </span>
      ) : (
        <>
          <span className="truncate">{label}</span>
          {badge && (
            <span className="ml-auto rounded-full bg-[var(--theme-bg-overlay)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--theme-text-secondary)]">
              {badge}
            </span>
          )}
        </>
      )}
    </button>
  );
}
