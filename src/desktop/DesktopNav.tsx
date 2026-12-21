import { useEffect } from 'react';
import { CalendarDays, CheckCircle2, Plus, Settings, Target, Users } from 'lucide-react';
import type { View } from '../types';
import { useAdminHold } from '../components/CommandBar';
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

/** Loads what one click opens, so the first click doesn't wait for it: the task sheet, and the ambient clock with its digits. */
function warmUp() {
  void import('../components/TaskSheet').catch(() => {});
  void import('../components/AmbientScreen').then(() => document.fonts?.load('600 1em Quicksand', '0123456789')).catch(() => {});
}

const count = (n: number) => (n > 99 ? '99+' : String(n));

/**
 * The computer layout's side menu: the same four places, New quick task and
 * Settings as the phone's bottom bar. Today and Hub show their two lists
 * under them while open. Under 1280 px it folds to icons (desktop.css).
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
  const left = Math.max(0, todayCount - todayDone);
  const tabs: { id: View; label: string; icon: typeof Target; badge?: number; quiet?: boolean; dot?: boolean }[] = [
    { id: 'tasks', label: 'Today', icon: CheckCircle2, badge: left || undefined, quiet: true },
    { id: 'goals', label: 'Goals', icon: Target, badge: goalsCount || undefined, quiet: true },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'board', label: 'Hub', icon: Users, dot: view !== 'board' && showHubNavDot },
  ];
  const sub = (on: boolean, label: string, onClick: () => void, badge?: number, dot?: boolean) => (
    <button type="button" className={`desk-sub ${on ? 'is-on' : ''}`} aria-current={on ? 'true' : undefined} onClick={onClick}>
      <span>{label}</span>
      {badge ? <span className="desk-badge">{count(badge)}</span> : dot ? <span className="desk-dot" aria-label="New activity" /> : null}
    </button>
  );

  return (
    <nav className="desk-nav no-swipe" aria-label="Primary navigation">
      <button type="button" className="desk-logo" onClick={onOpenGuide} aria-label="Open YouDO guide" title="Guide">
        <svg width="24" height="25" viewBox="3.7 3.2 16.6 17.6" aria-hidden>
          <path d="M5 4.5L12 13.25V19.5" stroke="var(--primary)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M19 4.5L12 13.25L8.9 9.6" stroke="var(--accent-tick, var(--secondary))" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
        <span className="desk-logo-word"><span className="desk-logo-ou">ou</span>DO</span>
      </button>

      <div className="desk-tabs">
        {tabs.map((tab) => {
          const Icon = tab.icon;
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
                aria-current={active ? 'page' : undefined}
                title={tab.label}
                onClick={() => (active ? (window.matchMedia(RAIL_QUERY).matches ? toggle() : undefined) : onNavigate(tab.id))}
              >
                <span className="desk-icon">
                  <Icon size={21} strokeWidth={active ? 2.3 : 1.9} />
                  {tab.dot && <span className="desk-dot desk-dot-icon" aria-label="New activity" />}
                </span>
                <span className="desk-label">{tab.label}</span>
                {tab.badge !== undefined && <span className={`desk-badge ${tab.quiet ? 'is-quiet' : ''}`}>{count(tab.badge)}</span>}
              </button>
              {active && tab.id === 'tasks' && onSetTodaySubTab && (
                <div className="desk-subs">
                  {sub(todaySubTab === 'today', 'Scheduled', () => onSetTodaySubTab('today'))}
                  {sub(todaySubTab === 'backlog', 'Backlog', () => onSetTodaySubTab('backlog'), backlogCount)}
                </div>
              )}
              {active && tab.id === 'board' && onSetHubSubTab && (
                <div className="desk-subs">
                  {sub(hubSubTab === 'social', 'Public', () => onSetHubSubTab('social'), undefined, hubCommunityUnread > 0 && hubSubTab !== 'social')}
                  {sub(hubSubTab === 'private', 'Private', () => onSetHubSubTab('private'), undefined, hubPrivateAttention && hubSubTab !== 'private')}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="desk-foot">
        <button type="button" className="desk-new" onClick={onNewTask} title="New quick task">
          <Plus size={20} strokeWidth={2.6} />
          <span className="desk-label">New quick task</span>
        </button>
        <button
          type="button"
          className={`desk-tab desk-settings ${adminHold.holding ? 'is-admin-holding' : ''}`}
          onClick={() => {
            if (!adminHold.consumeClick()) onSettings();
          }}
          {...adminHold.handlers}
          title={onOpenAdminHub ? 'Settings · hold for Admin Hub' : 'Settings'}
          aria-label={onOpenAdminHub && adminPending > 0 ? `Settings, ${adminPending} admin ${adminPending === 1 ? 'item' : 'items'} waiting` : 'Settings'}
        >
          <span className="desk-icon">
            <Settings size={21} strokeWidth={1.9} />
            {adminHold.holding && (
              <svg className="admin-hold-ring" viewBox="0 0 40 40" aria-hidden>
                <circle cx="20" cy="20" r="18" pathLength={100} />
              </svg>
            )}
            {syncAttention && <span className="desk-dot desk-dot-icon is-warn" aria-label="Sync needs review" />}
          </span>
          <span className="desk-label">Settings</span>
          {onOpenAdminHub && adminPending > 0 && <span className="desk-badge is-accent">{adminPending > 9 ? '9+' : adminPending}</span>}
        </button>
      </div>
    </nav>
  );
}
