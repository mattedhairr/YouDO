import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { Plus, Settings } from 'lucide-react';
import type { View } from '../types';
import { useAdminHold } from '../components/CommandBar';
import { useUiPrefs } from '../hooks/useUiPrefs';
import { HEADER_BACKGROUND_EVENT, loadHeaderBackground } from '../lib/headerBackground';
import SidePill from './SidePill';
import { CalendarIcon, GoalsIcon, HubIcon, TodayIcon } from './SideIcons';
import './desktop.css';

interface Props {
  view: View;
  onNavigate: (v: View) => void;
  onSettings: () => void;
  onNewTask: () => void;
  onOpenGuide: () => void;
  todayCount?: number;
  todayDone?: number;
  goalsCount?: number;
  syncAttention?: boolean;
  todaySubTab?: 'today' | 'backlog';
  onSetTodaySubTab?: (tab: 'today' | 'backlog') => void;
  backlogCount?: number;
  hubSubTab?: 'social' | 'private';
  onSetHubSubTab?: (tab: 'social' | 'private') => void;
  showHubNavDot?: boolean;
  hubCommunityUnread?: number;
  hubPrivateAttention?: boolean;
  onOpenAdminHub?: () => void;
  adminPending?: number;
}

/** Under this width the menu is folded to icons (keep in step with desktop.css). */
const RAIL_QUERY = '(max-width: 1279px)';

/** Loads what one click opens, so the first click doesn't wait for it: the task sheet, the goal editor, and the ambient clock with its digits. */
function warmUp() {
  void import('../components/TaskSheet').catch(() => {});
  void import('../components/AddGoalSheet').catch(() => {});
  void import('../components/AmbientScreen').then(() => document.fonts?.load('600 1em Quicksand', '0123456789')).catch(() => {});
}

const count = (n: number) => (n > 99 ? '99+' : String(n));

const subscribeHeader = (notify: () => void) => {
  window.addEventListener(HEADER_BACKGROUND_EVENT, notify);
  return () => window.removeEventListener(HEADER_BACKGROUND_EVENT, notify);
};
const headerMode = () => loadHeaderBackground().mode;

/** A list with one soft light that glides to whatever the mouse is on. */
function GlideList({ className = '', children }: { className?: string; children: ReactNode }) {
  const light = useRef<HTMLSpanElement>(null);
  const mouse = useRef<{ x: number; y: number } | null>(null);
  const settle = (under: Element | null) => {
    const el = light.current;
    const holder = el?.parentElement;
    const item = under?.closest<HTMLElement>('.desk-tab, .desk-list');
    if (!el || !holder || !item || !mouse.current || !holder.contains(item)) return;
    const box = item.getBoundingClientRect();
    const list = holder.getBoundingClientRect();
    const fresh = !el.classList.contains('is-on');
    // Coming in, it appears in place; from then on it glides.
    if (fresh) el.style.transition = 'opacity 0.2s ease';
    el.style.transform = `translate(${box.left - list.left}px, ${box.top - list.top}px)`;
    el.style.width = `${box.width}px`;
    el.style.height = `${box.height}px`;
    el.style.setProperty('--x', `${mouse.current.x - box.left}px`);
    if (fresh) {
      void el.offsetWidth;
      el.style.transition = '';
      el.classList.add('is-on');
    }
  };
  // A click can move the list under a still mouse (the sub-lists open and close).
  useLayoutEffect(() => {
    if (mouse.current) settle(document.elementFromPoint(mouse.current.x, mouse.current.y));
  });
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    mouse.current = { x: event.clientX, y: event.clientY };
    settle(event.target as Element);
  };
  const leave = () => {
    mouse.current = null;
    light.current?.classList.remove('is-on');
  };
  return (
    <div className={`desk-glide-list ${className}`} onPointerMove={follow} onPointerLeave={leave}>
      <span ref={light} className="desk-glide" aria-hidden="true" />
      {children}
    </div>
  );
}

/**
 * The computer layout's side menu, in the phone bar's Liquid Glass: the same four places, New quick task and
 * Settings as the phone's bottom bar. Today and Hub show their two lists
 * under them while open. The user's scene lies at its foot, unless the header
 * is their own photo. Under 1280 px it folds to icons (desktop.css).
 */
export default function DesktopNav({
  view,
  onNavigate,
  onSettings,
  onNewTask,
  onOpenGuide,
  todayCount = 0,
  todayDone = 0,
  goalsCount = 0,
  syncAttention = false,
  todaySubTab = 'today',
  onSetTodaySubTab,
  backlogCount = 0,
  hubSubTab = 'social',
  onSetHubSubTab,
  showHubNavDot = false,
  hubCommunityUnread = 0,
  hubPrivateAttention = false,
  onOpenAdminHub,
  adminPending = 0,
}: Props) {
  const adminHold = useAdminHold(onOpenAdminHub);
  useEffect(() => {
    const timer = window.setTimeout(() => (window.requestIdleCallback ?? window.setTimeout)(warmUp), 2500);
    return () => window.clearTimeout(timer);
  }, []);
  const [{ liquidGlass }] = useUiPrefs();
  const ownPhoto = useSyncExternalStore(subscribeHeader, headerMode, () => 'sky') === 'photo';
  const left = Math.max(0, todayCount - todayDone);
  const tabs: { id: View; label: string; icon: ReactNode; badge?: number; dot?: boolean }[] = [
    { id: 'tasks', label: 'Today', icon: <TodayIcon done={todayDone} total={todayCount} />, badge: left || undefined },
    { id: 'goals', label: 'Goals', icon: <GoalsIcon />, badge: goalsCount || undefined },
    { id: 'calendar', label: 'Calendar', icon: <CalendarIcon /> },
    { id: 'board', label: 'Hub', icon: <HubIcon />, dot: view !== 'board' && showHubNavDot },
  ];
  const sub = (on: boolean, label: string, onClick: () => void, badge?: number, dot?: boolean) => (
    <button type="button" className={`desk-list ${on ? 'is-on' : ''}`} aria-current={on ? 'true' : undefined} onClick={onClick}>
      <span className="desk-word">{label}</span>
      {badge ? <span className="desk-badge is-late">{count(badge)}</span> : dot ? <span className="desk-dot" aria-label="New activity" /> : null}
    </button>
  );

  return (
    <nav className="desk-nav no-swipe" aria-label="Primary navigation">
      <div className="desk-glass" aria-hidden="true">{!ownPhoto && <span className="desk-land" />}</div>
      <button type="button" className="desk-logo" onClick={onOpenGuide} aria-label="Open YouDO guide" title="Guide">
        <svg width="24" height="25" viewBox="3.7 3.2 16.6 17.6" aria-hidden>
          <path d="M5 4.5L12 13.25V19.5" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M19 4.5L12 13.25L8.9 9.6" stroke="var(--accent-tick, var(--secondary))" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
        <span className="desk-logo-word"><span className="desk-logo-ou">ou</span>DO</span>
      </button>

      <GlideList className="desk-tabs">
        <SidePill active={view} glass={liquidGlass} />
        {tabs.map((tab) => {
          const active = view === tab.id;
          // Folded to icons, tapping the open Today or Hub switches its two lists, as on the phone.
          const toggle = () => {
            if (tab.id === 'tasks') onSetTodaySubTab?.(todaySubTab === 'today' ? 'backlog' : 'today');
            if (tab.id === 'board') onSetHubSubTab?.(hubSubTab === 'social' ? 'private' : 'social');
          };
          return (
            <div key={tab.id} className={`desk-group ${active ? 'is-open' : ''}`}>
              <button
                type="button"
                className={`desk-tab ${active ? 'is-active' : ''}`}
                data-side-tab={tab.id}
                aria-current={active ? 'page' : undefined}
                onClick={() => (active ? (window.matchMedia(RAIL_QUERY).matches ? toggle() : undefined) : onNavigate(tab.id))}
              >
                <span className="desk-icon">
                  {tab.icon}
                  {tab.dot && <span className="desk-dot desk-dot-icon" aria-label="New activity" />}
                </span>
                <span className="desk-label"><span className="desk-word">{tab.label}</span></span>
                {tab.badge !== undefined && <span className="desk-badge">{count(tab.badge)}</span>}
              </button>
              {active && tab.id === 'tasks' && onSetTodaySubTab && (
                <div className="desk-subs" style={{ '--on': todaySubTab === 'today' ? 0 : 1 } as CSSProperties}>
                  {sub(todaySubTab === 'today', 'Scheduled', () => onSetTodaySubTab('today'))}
                  {sub(todaySubTab === 'backlog', 'Backlog', () => onSetTodaySubTab('backlog'), backlogCount)}
                </div>
              )}
              {active && tab.id === 'board' && onSetHubSubTab && (
                <div className="desk-subs" style={{ '--on': hubSubTab === 'social' ? 0 : 1 } as CSSProperties}>
                  {sub(hubSubTab === 'social', 'Public', () => onSetHubSubTab('social'), undefined, hubCommunityUnread > 0 && hubSubTab !== 'social')}
                  {sub(hubSubTab === 'private', 'Private', () => onSetHubSubTab('private'), undefined, hubPrivateAttention && hubSubTab !== 'private')}
                </div>
              )}
            </div>
          );
        })}
      </GlideList>

      <div className="desk-foot">
        <button type="button" className="desk-new" onClick={onNewTask}>
          <Plus size={20} strokeWidth={2.6} />
          <span className="desk-label">New quick task</span>
        </button>
        <GlideList><button
          type="button"
          className={`desk-tab desk-settings ${adminHold.holding ? 'is-admin-holding' : ''}`}
          onClick={() => {
            if (!adminHold.consumeClick()) onSettings();
          }}
          {...adminHold.handlers}
          title={onOpenAdminHub ? 'Hold for Admin Hub' : undefined}
          aria-label={onOpenAdminHub && adminPending > 0 ? `Settings, ${adminPending} admin ${adminPending === 1 ? 'item' : 'items'} waiting` : 'Settings'}
        >
          <span className="desk-icon">
            <Settings size={22} strokeWidth={1.9} className="desk-i-gear" />
            {adminHold.holding && (
              <svg className="admin-hold-ring" viewBox="0 0 40 40" aria-hidden>
                <circle cx="20" cy="20" r="18" pathLength={100} />
              </svg>
            )}
            {syncAttention && <span className="desk-dot desk-dot-icon is-warn" aria-label="Sync needs review" />}
          </span>
          <span className="desk-label"><span className="desk-word">Settings</span></span>
          {onOpenAdminHub && adminPending > 0 && <span className="desk-badge">{adminPending > 9 ? '9+' : adminPending}</span>}
        </button></GlideList>
      </div>
    </nav>
  );
}
