import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, startTransition } from 'react';
import { AlertTriangle, Calendar, FileText, Flame, ListChecks, Plus, Clock, Cloud } from 'lucide-react';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { ensureNotificationChannels, getNotificationPreferences, scheduleMorningBriefing } from './lib/notifications';
import { initPushNotifications } from './lib/pushNotifications';
import { requestOpenRoom } from './components/hub/openDm';
import { syncPushPreferences } from './lib/pushPreferences';
import { OPEN_APP_UPDATES_EVENT } from './lib/boardUpdate';
import { settingsBackStep } from './lib/settingsBack';
import { BLUEPRINT_BACK_EVENT, runBackStep } from './lib/backSteps';
import { ambientAutoOpenEnabled, phoneIsSideways } from './lib/ambient';
import type { GoalKind, GoalNode, Task, View, TaskSession } from './types';
import type { GuideAction } from './components/HelpCenterSheet';
import type { SettingsSubPage } from './components/SettingsSheet';
import { useNavigationSync } from './hooks/useNavigationSync';
import { formatDDMMYYYY, hasGoalExecutionState, isBacklogTask, isGoalEndpoint, isOpenBacklogTask, isTaskComplete, isToday, pathNodes, pathTitles, todayISO, useStore, useSessionStore, findGoal } from './store';
import { ensureProfileFromAuth } from './lib/profiles';
import { shouldOfferSessionRecovery } from './lib/sessionStats';
import Overlay from './components/Overlay';
import TaskCard from './components/TaskCard';
import CommandBar from './components/CommandBar';
import { useDesktop } from './hooks/useDesktop';
import { firstRun } from './lib/firstRun';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useReviveDeadlineLabel } from './hooks/useReviveCountdown';
import TodayBriefingSheet from './components/TodayBriefingSheet';
import { remindersFor } from './lib/reminders';
import { hideFinishedCards, openGoals } from './lib/examDays';
import UndoToast from './components/UndoToast';
import { STORAGE_KEYS } from './lib/storageKeys';
import { markWhatsNewSeen, readWhatsNewSeen, whatsNewDue } from './lib/whatsNew';
import { noticeFolded, type ShownNotices } from './lib/todayNotices';
import { insertAt, orderTodayTasks } from './lib/todayOrder';
import { daysBetweenLocalISO, shiftLocalISO } from './lib/dates';
import {
  netFocusByLocalDateOverlapping,
  reconcileStreakMeta,
} from './lib/focusTrends';
import { SessionStopDialog } from './components/SessionStopDialog';
import { useTheme } from './hooks/useTheme';
import { useClockIntegrity } from './hooks/useClockIntegrity';
import { checkDeviceClock, clearClockIncident } from './lib/deviceClock';
import UpdateNotice from './components/UpdateNotice';
import { nativeUpdateState, subscribeNativeUpdate } from './lib/nativeUpdate';
import { useCommunityActivity } from './hooks/useCommunityActivity';
import { useHubAttention } from './hooks/useHubAttention';
import { useIsCommunityAdmin } from './hooks/useIsCommunityAdmin';
import { useFocusStatusShare } from './hooks/useFocusStatusShare';
import { useFocusSoundSession } from './hooks/useFocusSoundSession';
import { ADMIN_QUEUE_EVENT, useAdminHubCounts } from './hooks/useAdminHubCounts';
import { useAuth } from './contexts/AuthContext';
import { closeTopOverlay, popupIsOnTop } from './lib/overlayNavigation';
import { FALLBACK_APP_QUOTES, fetchAppQuotes, loadCachedAppQuotes, type AppQuote } from './lib/appQuotes';
import { taskStepStates } from './lib/goalTree';
import { hapticSuccess } from './lib/haptics';
import { useUiPrefs } from './hooks/useUiPrefs';

// Keep Today/session controls in the initial bundle. The PWA precaches these
// chunks and Android packages them locally, so installed offline use is retained.
const GoalView = lazy(() => import('./components/GoalView'));
// Loaded on first use: the first screen has a small JavaScript budget (verify:build).
const AddTaskSheet = lazy(() => import('./components/AddTaskSheet'));
const GoalDestinationSheet = lazy(() => import('./components/GoalDestinationSheet'));
const RemindersGroup = lazy(() => import('./components/RemindersGroup'));
const ExamToday = lazy(() => import('./components/ExamToday'));
const EmailLandingCard = lazy(() => import('./components/EmailLandingCard'));
const PhotoNoticeCard = lazy(() => import('./components/PhotoNoticeCard'));
const BlueprintStudio = lazy(() => import('./components/BlueprintStudio'));
const StepSliceSheet = lazy(() => import('./components/StepSliceSheet'));
const CalendarView = lazy(() => import('./components/CalendarView'));
const HubView = lazy(() => import('./components/HubView'));
const SettingsSheet = lazy(() => import('./components/SettingsSheet'));
const SkyHeader = lazy(() => import('./components/SkyHeader'));
const AdminHubSheet = lazy(() => import('./components/AdminHubSheet'));
// Only shown during a session; keeps its font and sound picker out of the first load.
const HelpCenterSheet = lazy(() => import('./components/HelpCenterSheet'));
// The computer layout's side menu (and its styles) only load in a wide window.
const DesktopNav = lazy(() => import('./desktop/DesktopNav'));
const DesktopTodayPanel = lazy(() => import('./desktop/DesktopTodayPanel'));
const AddGoalSheet = lazy(() => import('./components/AddGoalSheet'));
const StartTour = lazy(() => import('./components/StartTour'));
const WhatsNew = lazy(() => import('./components/WhatsNew'));
const UpdateInstaller = lazy(() => import('./components/UpdateInstaller'));
// Android home-screen widgets: none of their code is needed for the first screen.
const HomeWidgets = lazy(() => import('./hooks/useHomeWidgets'));
// Android: audio files opened with or shared to YouDO, offered for Your sounds.
const IncomingSoundHost = lazy(() => import('./components/IncomingSoundHost'));

/** Loads the installer sheet only once it is first opened; its own component follows the download. */
function UpdateInstallerHost() {
  const { sheetOpen, release } = useSyncExternalStore(subscribeNativeUpdate, nativeUpdateState);
  const [mounted, setMounted] = useState(false);
  if (sheetOpen && release && !mounted) setMounted(true);
  return mounted ? <Suspense fallback={null}><UpdateInstaller /></Suspense> : null;
}
const AmbientScreen = lazy(() => import('./components/AmbientScreen').then((m) => ({ default: m.AmbientScreen })));

const pickQuote = (quotes: AppQuote[]): AppQuote | null => quotes.length
  ? quotes[Math.floor(Math.random() * quotes.length)]
  : null;

function YouDoIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="3 3 18 18"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="block shrink-0 overflow-visible"
    >
      <path
        d="M5 4.5L12 13.25V19.5"
        style={{ stroke: 'var(--primary)' }}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19 4.5L12 13.25L8.9 9.6"
        style={{ stroke: 'var(--accent-tick, var(--secondary))' }}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The YouDO wordmark: the Classic Look masthead and the top right of the header. */
function YouDoWordmark() {
  return (
    <span className="youdo-wordmark" aria-label="YouDO">
      <YouDoIcon size={32} />
      <span className="youdo-wordmark-text">
        <span className="youdo-wordmark-ou">ou</span>
        <span className="youdo-wordmark-do">DO</span>
      </span>
    </span>
  );
}

export default function App() {
  return <AppInner />;
}

function AppInner() {
  const {
    tasks,
    goals,
    addTask,
    advance,
    undo,
    updateTask,
    removeTask,
    unlinkTask,
    reorder,
    addGoalRoot,
    addChildNode,
    updateGoalNode,
    deleteGoalNode,
    applyGoalTreeChange,
    undoGoalTreeChange,
    planTask,
    moveGoalNodes,
    copyGoalNodesToTarget,
    pasteGoalNode,
    clearClipboard,
    clipboard,
    deleteGoalNodes,
    lastDeletedNotification,
    clearDeletedNotification,
    restoreDeletedGoal,
    restoreFromCloud,
    sessionHistory,
    completeSessionSteps,
    streakMeta,
    setStreakMeta,
    setStreakBarHours,
    publishPublicPace,
    cloudSyncConflict,
    cloudCheckedFor,
    workspaceStorageError,
    reminders,
  } = useStore();

  const {
    activeSession,
    sessionStorageError,
    nativeSessionReady,
    startSession,
    pauseSession,
    resumeSession,
    stopSession,
    discardSession,
    continueInterruptedSession,
    heartbeatSession,
  } = useSessionStore();

  const [{ darkMode }] = useTheme();
  const [{ legacyStyle }] = useUiPrefs();
  // A wide window with a mouse: the side menu and wider pages (the default look only, for now).
  const desk = useDesktop(!legacyStyle);
  const { user: activityUser, loading: authLoading } = useAuth();
  const firstName = typeof activityUser?.user_metadata?.full_name === 'string' && activityUser.user_metadata.full_name.trim() ? activityUser.user_metadata.full_name.trim().split(/\s+/)[0] : null;
  const { pacePrefs: activityPrefs } = useStore();
  useCommunityActivity(activityUser?.id, activityPrefs.optedIn);
  const isCommunityAdmin = useIsCommunityAdmin(activityUser?.id);
  // Room-mates see when you are focusing (never what on).
  useFocusStatusShare(activityUser?.id, activeSession, nativeSessionReady, sessionHistory);
  useFocusSoundSession(activeSession);
  const {
    privatePending: hubPrivatePending,
    communityUnread: hubCommunityUnread,
    showHubNavDot,
    privateHubAttention,
    dmsTabAttention: hubDmsTabAttention,
    roomsTabAttention: hubRoomsTabAttention,
    refreshPrivate: refreshHubPrivate,
    refreshDmInbox: refreshHubDmInbox,
    refreshSquadChat: refreshHubSquadChat,
  } = useHubAttention(activityUser?.id, activityPrefs.optedIn);
  const { queue: adminQueue } = useAdminHubCounts(isCommunityAdmin);
  const [adminHubOpen, setAdminHubOpen] = useState(false);
  const { clockBlocked, clockReady, setClockBlocked } = useClockIntegrity();
  const [clockVerifyBusy, setClockVerifyBusy] = useState(false);
  const [clockVerifyError, setClockVerifyError] = useState<string | null>(null);


  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetInitialDate, setSheetInitialDate] = useState<string | null>(null);
  /** The quick task the sheet is editing (Edit on a task card), or null for a new one. */
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<'public-board' | null>(null);
  /** Opens Settings on a given tab (e.g. About, from a Board update's "Check for updates"). */
  const [settingsTab, setSettingsTab] = useState<'about' | undefined>(undefined);
  /** A page Settings opens on (the guide's Show me). */
  const [settingsPage, setSettingsPage] = useState<SettingsSubPage | undefined>(undefined);
  /** Settings opens straight on Edit Profile ("Choose another" after a photo was removed). */
  const [settingsEditProfile, setSettingsEditProfile] = useState(false);
  const [goalSheetOpen, setGoalSheetOpen] = useState(false);
  const [blueprintStudioOpen, setBlueprintStudioOpen] = useState(false);
  const [blueprintUndo, setBlueprintUndo] = useState<{ token: string; title: string } | null>(null);
  const [goalParentId, setGoalParentId] = useState<string | null>(null);
  const [editingNode, setEditingNode] = useState<GoalNode | null>(null);
  const [sliceNodes, setSliceNodes] = useState<GoalNode[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [descModalData, setDescModalData] = useState<{ title: string; description: string; steps?: { label: string; done: boolean }[] } | null>(null);

  // Session UI states
  const [showAmbient, setShowAmbient] = useState(false);
  const [stopDialogTask, setStopDialogTask] = useState<Task | null>(null); 
  const [sessionSaveError, setSessionSaveError] = useState('');
  useEffect(() => { setSessionSaveError(''); }, [stopDialogTask]);
  const [helpOpen, setHelpOpen] = useState(false);
  // Help loads on first open, then stays mounted so it can animate closed.
  const [helpMounted, setHelpMounted] = useState(false);
  if (helpOpen && !helpMounted) setHelpMounted(true);
  const [hasSeenHelp, setHasSeenHelp] = useLocalStorage(STORAGE_KEYS.helpSeen, false);
  const firstHelpRef = useRef(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const briefingPromptedRef = useRef(false);
  /** The welcome tour, in place of the guide on a fresh install. */
  const [tourOpen, setTourOpen] = useState(false);
  /** What's new, once after an update (never on a fresh install: the tour covers it). */
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const closeWhatsNew = useCallback(() => { markWhatsNewSeen(); setWhatsNewOpen(false); }, []);
  // While a Show me screen is open the cards wait behind it; that screen's own Back must not close them.
  const whatsNewAwayRef = useRef(false);
  // The same for the guide: Back on a Show me screen brings the guide back.
  const helpAwayRef = useRef(false);
  // A day with nothing in it gets no briefing full of zeros.
  const emptyWorkspace = goals.length === 0 && tasks.length === 0;
  const nothingHere = emptyWorkspace && Object.values(sessionHistory).every((rows) => rows.length === 0);
  const startedEmptyRef = useRef(nothingHere);
  /** Opaque hold while a stored session waits for the recovery check (avoids Today flash). */
  const [sessionBootHold, setSessionBootHold] = useState(() => Boolean(activeSession) || !nativeSessionReady);
  const [cloudHint, setCloudHint] = useState<string | null>(null);
  const [recoverySessionPrompt, setRecoverySessionPrompt] = useState<boolean>(false);
  const activeSessionRef = useRef(activeSession);
  const routedSessionTaskRef = useRef<string | null>(null);
  activeSessionRef.current = activeSession;

  const openHelp = useCallback(() => {
    setHelpOpen((already) => {
      if (!already) {
        try {
          window.history.pushState({ modal: true }, '', window.location.href);
        } catch {
          /* ignore */
        }
      }
      return true;
    });
  }, []);

  // Check recovery before every visible heartbeat, including return from Recents.
  useEffect(() => {
    if (!activeSession || sessionBootHold || recoverySessionPrompt || !nativeSessionReady) return;
    const checkAndHeartbeat = () => {
      if (document.visibilityState !== 'visible') return;
      if (shouldOfferSessionRecovery(activeSessionRef.current ?? activeSession, Date.now())) {
        setBriefingOpen(false);
        setRecoverySessionPrompt(true);
        return;
      }
      heartbeatSession();
    };
    const interval = setInterval(checkAndHeartbeat, 30_000);
    document.addEventListener('visibilitychange', checkAndHeartbeat);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', checkAndHeartbeat);
    };
  }, [activeSession, heartbeatSession, nativeSessionReady, recoverySessionPrompt, sessionBootHold]);

  // Batch selection state
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);
  const [batchWorkItemIds, setBatchWorkItemIds] = useState<string[]>([]);
  const clearSelectionRef = useRef<() => void>(() => {});

  const handleSelectionChange = useCallback((ids: string[], workItemIds: string[]) => {
    setBatchSelectedIds(ids);
    setBatchWorkItemIds(workItemIds);
  }, []);

  const batchWorkItemGroups = useMemo(() => {
    const allNodes: GoalNode[] = [];
    const flatten = (node: GoalNode) => {
      allNodes.push(node);
      node.children.forEach(flatten);
    };
    goals.forEach(flatten);
    const selected = allNodes.filter((node) => batchWorkItemIds.includes(node.id) && node.children.length === 0 && !node.completed);
    const schedule: GoalNode[] = [];
    const replan: GoalNode[] = [];
    const unplan: GoalNode[] = [];
    for (const node of selected) {
      const linked = node.todayTaskId ? tasks.find((task) => task.id === node.todayTaskId) : null;
      const activelyPlanned = Boolean(linked && !isBacklogTask(linked) && !isTaskComplete(linked));
      const focusRunning = Boolean(linked && activeSession?.taskId === linked.id);
      if (activelyPlanned) {
        if (!focusRunning) {
          replan.push(node);
          unplan.push(node);
        }
      } else {
        schedule.push(node);
      }
    }
    return { schedule, replan, unplan };
  }, [activeSession?.taskId, batchWorkItemIds, goals, tasks]);

  const handleBatchCancel = useCallback(() => {
    clearSelectionRef.current();
    setBatchSelectedIds([]);
    setBatchWorkItemIds([]);
  }, []);

  // Modal close interceptor ref for popstate (device back gesture)
  const modalCloseRef = useRef<() => boolean>(() => false);
  // A browser's Back has already removed the page's history entry; this screen
  // stays open, so it gets one again.
  const keepHistoryEntry = () => {
    if (window.history.state?.modal) return;
    try {
      window.history.pushState({ modal: true }, '', window.location.href);
    } catch {
      /* The screen stays open even if the browser blocks history access. */
    }
  };
  modalCloseRef.current = () => {
    if (showAmbient) {
      if (!runBackStep('ambient')) setShowAmbient(false);
      else keepHistoryEntry();
      return true;
    }
    if (stopDialogTask) {
      setStopDialogTask(null);
      return true;
    }
    if (sheetOpen) {
      setSheetOpen(false);
      return true;
    }
    if (goalSheetOpen) {
      setGoalSheetOpen(false);
      return true;
    }
    // These screens are closed from here, so a popup on top of one must go first.
    if ((blueprintStudioOpen || adminHubOpen || settingsOpen) && popupIsOnTop()) {
      keepHistoryEntry();
      closeTopOverlay();
      return true;
    }
    if (blueprintStudioOpen) {
      // The Studio owns its draft. Route device/browser Back into it so an
      // unsaved blueprint cannot be closed behind its discard confirmation.
      keepHistoryEntry();
      window.dispatchEvent(new Event(BLUEPRINT_BACK_EVENT));
      return true;
    }
    if (adminHubOpen) {
      // A Controls page steps back to the Controls list first.
      if (runBackStep('admin')) {
        keepHistoryEntry();
        return true;
      }
      setAdminHubOpen(false);
      window.dispatchEvent(new Event(ADMIN_QUEUE_EVENT));
      return true;
    }
    if (settingsOpen) {
      // A Settings sub-page steps back to the Settings list first.
      if (settingsBackStep()) {
        keepHistoryEntry();
        return true;
      }
      setSettingsOpen(false);
      return true;
    }
    if (destinationSheet?.open) {
      setDestinationSheet(null);
      return true;
    }
    if (sliceNodes.length > 0) {
      setSliceNodes([]);
      return true;
    }
    if (helpOpen && helpAwayRef.current) {
      // A sheet the guide opened closes first; then Back returns to the guide.
      if (!closeTopOverlay()) window.dispatchEvent(new Event('youdo-guide-return'));
      keepHistoryEntry();
      return true;
    }
    if (helpOpen) {
      setHasSeenHelp(true);
      setHelpOpen(false);
      markWhatsNewSeen();
      return true;
    }
    if (closeTopOverlay()) return true;
    if (whatsNewOpen && !whatsNewAwayRef.current) {
      closeWhatsNew();
      return true;
    }
    // Hub's Requests is a page inside the Hub tab, not a popup.
    if (view === 'board' && runBackStep('hub')) {
      // A browser's Back has already moved the address off the Hub tab.
      if (new URLSearchParams(window.location.search).get('view') !== 'board') {
        window.history.pushState({ view: 'board', goalPathIds: [] }, '', '?view=board');
      }
      return true;
    }
    return false;
  };

  const handleModalPopState = useCallback(() => {
    return modalCloseRef.current();
  }, []);

  const { view, goalPathIds, slideDirection, setGoalPathIds, handleNavigateTab, navigateToGoalPath } =
    useNavigationSync(handleModalPopState);
  /** The + shows only on Today; there the Undo bar stops beside it. */
  const addBeside: 'classic' | 'default' | null = view === 'tasks' ? (legacyStyle ? 'classic' : 'default') : null;

  const tabs: View[] = useMemo(() => ['tasks', 'goals', 'calendar', 'board'], []);

  const [hubSubTab, setHubSubTab] = useState<'social' | 'private'>('social');
  const initialHubSubTabSetRef = useRef(false);

  const defaultHubSubTab = useCallback((): 'social' | 'private' => {
    if (privateHubAttention) return 'private';
    return activityPrefs.optedIn ? 'social' : 'private';
  }, [privateHubAttention, activityPrefs.optedIn]);

  useEffect(() => {
    if (!activityUser) {
      initialHubSubTabSetRef.current = false;
      return;
    }
    let cancelled = false;
    void (async () => {
      const result = await ensureProfileFromAuth(activityUser);
      if (cancelled) return;
      if (!initialHubSubTabSetRef.current) {
        initialHubSubTabSetRef.current = true;
        setHubSubTab(result.username ? defaultHubSubTab() : 'social');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityUser?.id, activityUser?.user_metadata?.username]);
  const toggleHubSubTab = useCallback(() => {
    setHubSubTab((prev) => (prev === 'social' ? 'private' : 'social'));
  }, []);

  const pushModalState = useCallback(() => {
    try {
      window.history.pushState({ modal: true }, '', window.location.href);
    } catch {
      /* ignore */
    }
  }, []);

  const openAddTask = (date?: string) => {
    pushModalState();
    setSheetInitialDate(date ?? null);
    setEditingTask(null);
    setSheetOpen(true);
  };

  const openEditTask = useCallback((task: Task) => {
    pushModalState();
    setEditingTask(task);
    setSheetOpen(true);
  }, [pushModalState]);

  const openAddGoal = (parentId: string | null) => {
    const parent = parentId ? findGoal(goals, parentId) : null;
    if (parent && parent.kind !== 'goal' && isGoalEndpoint(parent) && hasGoalExecutionState(parent)) {
      setDescModalData({
        title: 'This is already a task',
        description: 'It already has steps, progress, or scheduled work. Keep it as a task so your history stays safe, or create a separate item beside it.',
      });
      return;
    }
    pushModalState();
    setEditingNode(null);
    setGoalParentId(parentId);
    setGoalSheetOpen(true);
  };

  const openEditGoal = (node: GoalNode) => {
    pushModalState();
    setEditingNode(node);
    setGoalParentId(null);
    setGoalSheetOpen(true);
  };

  const openBlueprintStudio = () => {
    pushModalState();
    setBlueprintStudioOpen(true);
  };

  const closeBlueprintStudio = useCallback(() => {
    setBlueprintStudioOpen(false);
    if (window.history.state?.modal) window.history.back();
  }, []);

  const openSettings = () => {
    setSettingsFocus(null);
    setSettingsPage(undefined);
    pushModalState();
    setSettingsOpen(true);
  };

  useEffect(() => {
    const openUpdates = () => {
      setSettingsFocus(null);
      setSettingsTab('about');
      pushModalState();
      setSettingsOpen(true);
    };
    window.addEventListener(OPEN_APP_UPDATES_EVENT, openUpdates);
    return () => window.removeEventListener(OPEN_APP_UPDATES_EVENT, openUpdates);
  }, [pushModalState]);

  // StandBy-style: turning the phone sideways during a session opens the ambient clock.
  const hasActiveSession = !!activeSession;
  // Only the moment the phone actually rotates into landscape counts; the
  // keyboard opening (which shortens the viewport) never does.
  useEffect(() => {
    if (!hasActiveSession) return;
    let wasSideways = phoneIsSideways();
    const onRotate = () => {
      const sideways = phoneIsSideways();
      if (sideways && !wasSideways && ambientAutoOpenEnabled()) setShowAmbient(true);
      wasSideways = sideways;
    };
    const orientation = window.screen.orientation;
    if (orientation?.addEventListener) {
      orientation.addEventListener('change', onRotate);
      return () => orientation.removeEventListener('change', onRotate);
    }
    window.addEventListener('orientationchange', onRotate);
    return () => window.removeEventListener('orientationchange', onRotate);
  }, [hasActiveSession]);

  const openBoardSettings = () => {
    setSettingsFocus('public-board');
    pushModalState();
    setSettingsOpen(true);
  };

  /** The guide's Show me: open the screen it talks about (the guide rings the spot). */
  const openGuideAction = (action: GuideAction, goalId?: string) => {
    if (action.startsWith('settings-')) {
      setSettingsFocus(null);
      setSettingsTab(undefined);
      setSettingsPage(action.slice('settings-'.length) as SettingsSubPage);
      pushModalState();
      setSettingsOpen(true);
      return;
    }
    if (action === 'exam') {
      const goal = liveGoals.find((g) => g.id === goalId) ?? liveGoals[0];
      handleNavigateTab('goals');
      if (goal) openEditGoal(goal);
      return;
    }
    if (action === 'plan-chapter') {
      // The first chapter (or step) not planned yet: Plan shows on its row, inside its parent.
      const roots = [...liveGoals.filter((g) => g.id === goalId), ...liveGoals.filter((g) => g.id !== goalId)];
      const plannable = (node: GoalNode): GoalNode | null => {
        for (const child of node.children) {
          if (child.children.length > 0) {
            const found = plannable(child);
            if (found) return found;
            continue;
          }
          const linked = child.todayTaskId ? tasks.find((t) => t.id === child.todayTaskId) : null;
          if (!child.completed && !(linked && !isBacklogTask(linked) && !isTaskComplete(linked))) return child;
        }
        return null;
      };
      const leaf = roots.reduce<GoalNode | null>((found, root) => found ?? plannable(root), null);
      if (leaf) jumpToGoalTask(leaf.id);
      else handleNavigateTab('goals');
      return;
    }
    if (action === 'today' || action === 'add-task') {
      setTodaySubTab('today');
      handleNavigateTab('tasks');
      return;
    }
    handleNavigateTab(action === 'goals' ? 'goals' : action === 'calendar' ? 'calendar' : 'board');
  };

  const handlePushNode = (node: GoalNode) => {
    pushModalState();
    setSliceNodes([node]);
  };

  const [destinationSheet, setDestinationSheet] = useState<{
    open: boolean;
    mode: 'move' | 'copy';
    nodeIds: string[];
  } | null>(null);
  // Loaded on first use and kept mounted, so its close animation still plays.
  const destinationUsed = useRef(false);
  const goalSheetUsed = useRef(false);
  if (goalSheetOpen) goalSheetUsed.current = true;
  if (destinationSheet) destinationUsed.current = true;

  const closeDestinationSheet = useCallback(() => {
    setDestinationSheet(null);
    if (window.history.state?.modal) window.history.back();
  }, []);

  const handleBatchCopy = useCallback(() => {
    if (batchSelectedIds.length === 0) return;
    pushModalState();
    setDestinationSheet({ open: true, mode: 'copy', nodeIds: batchSelectedIds });
  }, [batchSelectedIds, pushModalState]);

  const handleBatchMove = useCallback(() => {
    if (batchSelectedIds.length === 0) return;
    pushModalState();
    setDestinationSheet({ open: true, mode: 'move', nodeIds: batchSelectedIds });
  }, [batchSelectedIds, pushModalState]);

  const handleSingleCopy = useCallback((nodeId: string) => {
    pushModalState();
    setDestinationSheet({ open: true, mode: 'copy', nodeIds: [nodeId] });
  }, [pushModalState]);

  const handleDestinationConfirm = useCallback(
    (targetParentId: string | null) => {
      if (!destinationSheet) return;
      if (destinationSheet.mode === 'move') {
        moveGoalNodes(destinationSheet.nodeIds, targetParentId);
      } else {
        copyGoalNodesToTarget(destinationSheet.nodeIds, targetParentId);
      }
      hapticSuccess();
      clearSelectionRef.current();
      setBatchSelectedIds([]);
      setBatchWorkItemIds([]);
      closeDestinationSheet();
    },
    [destinationSheet, moveGoalNodes, copyGoalNodesToTarget, closeDestinationSheet],
  );

  const handleBatchDelete = useCallback(() => {
    deleteGoalNodes(batchSelectedIds);
    clearSelectionRef.current();
    setBatchSelectedIds([]);
    setBatchWorkItemIds([]);
  }, [deleteGoalNodes, batchSelectedIds]);

  const openBatchPlanner = useCallback((selectedNodes: GoalNode[]) => {
    if (selectedNodes.length === 0) return;
    pushModalState();
    setSliceNodes(selectedNodes);
    clearSelectionRef.current();
    setBatchSelectedIds([]);
    setBatchWorkItemIds([]);
  }, [pushModalState]);

  const handleBatchSchedule = useCallback(() => {
    openBatchPlanner(batchWorkItemGroups.schedule);
  }, [batchWorkItemGroups.schedule, openBatchPlanner]);

  const handleBatchReplan = useCallback(() => {
    openBatchPlanner(batchWorkItemGroups.replan);
  }, [batchWorkItemGroups.replan, openBatchPlanner]);

  const handleBatchUnplan = useCallback(() => {
    if (batchWorkItemGroups.unplan.length === 0) return;
    for (const node of batchWorkItemGroups.unplan) {
      if (node.todayTaskId) unlinkTask(node.todayTaskId);
    }
    clearSelectionRef.current();
    setBatchSelectedIds([]);
    setBatchWorkItemIds([]);
  }, [batchWorkItemGroups.unplan, unlinkTask]);

  const closeSheet = useCallback(() => {
    setSheetOpen(false);
    if (window.history.state?.modal) window.history.back();
  }, []);

  const closeGoalSheet = useCallback(() => {
    setGoalSheetOpen(false);
    if (window.history.state?.modal) window.history.back();
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsFocus(null);
    setSettingsTab(undefined);
    setSettingsPage(undefined);
    setSettingsEditProfile(false);
    if (window.history.state?.modal) window.history.back();
  }, []);

  /** The guide's ‹ Guide: close what its Show me opened; a sheet's own Back then brings the guide back. */
  const returnToGuide = () => {
    const back = () => window.dispatchEvent(new Event('youdo-guide-return'));
    if (settingsOpen || goalSheetOpen) {
      if (settingsOpen) closeSettings();
      else closeGoalSheet();
      // Its Back normally brings the guide back; this covers a sheet with no history entry.
      window.setTimeout(back, 600);
      return;
    }
    closeTopOverlay();
    back();
  };

  /** Hold Settings, or Settings → Admin Hub. From Settings it takes over its back-button entry. */
  const openAdminHub = useCallback(() => {
    if (settingsOpen) {
      setSettingsOpen(false);
      setSettingsFocus(null);
    } else {
      pushModalState();
    }
    setAdminHubOpen(true);
  }, [settingsOpen, pushModalState]);

  const openAdminHubRef = useRef(openAdminHub);
  useEffect(() => {
    openAdminHubRef.current = openAdminHub;
  }, [openAdminHub]);

  const closeAdminHub = useCallback(() => {
    setAdminHubOpen(false);
    window.dispatchEvent(new Event(ADMIN_QUEUE_EVENT));
    if (window.history.state?.modal) window.history.back();
  }, []);

  const closeSliceNode = useCallback(() => {
    setSliceNodes([]);
    if (window.history.state?.modal) window.history.back();
  }, []);

  const openDescriptionModal = useCallback(
    (title: string, description: string, steps?: { label: string; done: boolean }[]) => {
      pushModalState();
      setDescModalData({ title, description, steps });
    },
    [pushModalState],
  );

  const closeDescriptionModal = useCallback(() => {
    setDescModalData(null);
    if (window.history.state?.modal) window.history.back();
  }, []);

  const [randomQuote,setRandomQuote] = useState<AppQuote|null>(() =>
    pickQuote(loadCachedAppQuotes() ?? FALLBACK_APP_QUOTES));
  useEffect(()=>{
    let cancelled=false;
    const refresh=()=>{void fetchAppQuotes().then(quotes=>{if(!cancelled)setRandomQuote(pickQuote(quotes));}).catch(()=>{/* Keep cached or bundled quotes offline. */});};
    refresh();
    window.addEventListener('youdo-quotes-updated',refresh);
    return()=>{cancelled=true;window.removeEventListener('youdo-quotes-updated',refresh);};
  },[]);

  // Open Today's glance before paint when there is no stored session.
  // If a sitting is already paused, skip recovery — the user paused on purpose.
  // If a running sitting is stale, show recovery immediately (do not wait on the clock check).
  useLayoutEffect(() => {
    if (!nativeSessionReady) return;
    if (briefingPromptedRef.current) return;
    if (!hasSeenHelp || helpOpen) return;
    if (recoverySessionPrompt) return;

    if (!activeSession) {
      briefingPromptedRef.current = true;
      if (!emptyWorkspace) setBriefingOpen(true);
      setSessionBootHold(false);
      return;
    }

    if (activeSession.isPaused) {
      briefingPromptedRef.current = true;
      setSessionBootHold(false);
      return;
    }

    if (shouldOfferSessionRecovery(activeSession, Date.now())) {
      briefingPromptedRef.current = true;
      setBriefingOpen(false);
      setRecoverySessionPrompt(true);
      setSessionBootHold(false);
      return;
    }

    briefingPromptedRef.current = true;
    setSessionBootHold(false);
  }, [nativeSessionReady, hasSeenHelp, helpOpen, activeSession, recoverySessionPrompt, emptyWorkspace]);

  useEffect(() => {
    if (!nativeSessionReady) return;
    if (!activeSession) {
      setSessionBootHold(false);
      return;
    }
    if (!clockReady) return;

    const offerRecoveryIfStale = () => {
      const session = activeSessionRef.current;
      if (!session) {
        setSessionBootHold(false);
        return;
      }
      if (document.visibilityState !== 'visible') return;
      if (session.isPaused) {
        briefingPromptedRef.current = true;
        setSessionBootHold(false);
        return;
      }
      if (shouldOfferSessionRecovery(session, Date.now())) {
        briefingPromptedRef.current = true;
        setBriefingOpen(false);
        setRecoverySessionPrompt(true);
      } else if (!briefingPromptedRef.current && hasSeenHelp && !helpOpen) {
        briefingPromptedRef.current = true;
      }
      setSessionBootHold(false);
    };

    offerRecoveryIfStale();
    document.addEventListener('visibilitychange', offerRecoveryIfStale);
    return () => document.removeEventListener('visibilitychange', offerRecoveryIfStale);
    // Heartbeat mutates activeSession; taskId is the sitting identity we care about.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeSessionReady, clockReady, clockBlocked, activeSession?.taskId, activeSession?.isPaused, hasSeenHelp, helpOpen]);

  useEffect(() => {
    if (!clockBlocked) return;
    setShowAmbient(false);
    setRecoverySessionPrompt(false);
    setStopDialogTask(null);
    if (nativeSessionReady) setSessionBootHold(false);
  }, [clockBlocked, nativeSessionReady]);

  useEffect(() => {
    if (!activeSession?.isPaused) return;
    setRecoverySessionPrompt(false);
    if (nativeSessionReady) setSessionBootHold(false);
  }, [activeSession?.isPaused, nativeSessionReady]);

  useEffect(() => {
    const chrome = legacyStyle
      ? (darkMode ? '#11100E' : '#E6E0D4')
      : (darkMode ? '#000000' : '#E8E4DA');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', chrome);
    const initStatusBar = async () => {
      try {
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setBackgroundColor({ color: chrome });
        await StatusBar.setStyle({ style: darkMode ? Style.Dark : Style.Light });
      } catch {
        /* web / unsupported */
      }
    };
    void initStatusBar();
  }, [darkMode, legacyStyle]);

  const [todaySubTab, setTodaySubTab] = useState<'today' | 'backlog'>('today');
  // The notices above Today's list: under the most urgent one, the rest fold into rows.
  const [shownNotices, setShownNotices] = useState<ShownNotices>({});
  const examShown = useCallback((v: boolean) => setShownNotices((n) => (n.exam === v ? n : { ...n, exam: v })), []);
  const emailShown = useCallback((v: boolean) => setShownNotices((n) => (n.email === v ? n : { ...n, email: v })), []);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>('all');

  // A finished exam goal leaves Today, Backlog, the countdown and widgets.
  const liveGoals = useMemo(() => openGoals(goals), [goals]);
  const liveTasks = useMemo(() => hideFinishedCards(tasks, goals), [tasks, goals]);
  const todayTasks = useMemo(
    () => liveTasks.filter((t) => isToday(t.targetDate) && !isBacklogTask(t)),
    [liveTasks],
  );
  const backlogTasks = useMemo(() => liveTasks.filter((t) => isBacklogTask(t)), [liveTasks]);
  const todayKey = todayISO();
  const todayReminders = useMemo(() => remindersFor(reminders, todayKey), [reminders, todayKey]);
  const openBacklogCount = useMemo(
    () => backlogTasks.filter((t) => isOpenBacklogTask(t)).length,
    [backlogTasks],
  );
  const openBacklogDateCount = useMemo(() => {
    const dates = new Set<string>();
    for (const t of backlogTasks) {
      if (isOpenBacklogTask(t) && t.targetDate) dates.add(t.targetDate);
    }
    return dates.size;
  }, [backlogTasks]);
  const oldestBacklogDays = useMemo(() => {
    let oldest: string | null = null;
    for (const t of backlogTasks) {
      if (!isOpenBacklogTask(t) || !t.targetDate) continue;
      if (!oldest || t.targetDate < oldest) oldest = t.targetDate;
    }
    if (!oldest) return null;
    return Math.max(0, daysBetweenLocalISO(oldest, todayISO()));
  }, [backlogTasks]);
  const openTodayCount = useMemo(
    () => todayTasks.filter((t) => !isTaskComplete(t)).length,
    [todayTasks],
  );
  const todayCount = todayTasks.length;
  const todayDone = todayTasks.filter(isTaskComplete).length;
  const todayProgress = todayCount > 0 ? Math.round((todayDone / todayCount) * 100) : 0;

  const openBacklogIds = useMemo(
    () => backlogTasks.filter((t) => isOpenBacklogTask(t)).map((t) => t.id),
    [backlogTasks],
  );
  const openTodayIds = useMemo(
    () => todayTasks.filter((t) => !isTaskComplete(t)).map((t) => t.id),
    [todayTasks],
  );
  const isSnapshotTaskOpen = useCallback(
    (id: string) => {
      const t = tasks.find((x) => x.id === id);
      return !!t && !isTaskComplete(t);
    },
    [tasks],
  );
  const streakByDate = useMemo(
    () => netFocusByLocalDateOverlapping(Object.values(sessionHistory).flat()),
    [sessionHistory],
  );
  const streakReconcileInput = useMemo(
    () => ({
      todayISO: todayISO(),
      byDate: streakByDate,
      meta: streakMeta,
      openBacklogIds,
      openTodayIds,
      isTaskStillOpen: isSnapshotTaskOpen,
    }),
    [streakByDate, streakMeta, openBacklogIds, openTodayIds, isSnapshotTaskOpen],
  );
  const streakStatus = useMemo(
    () => reconcileStreakMeta(streakReconcileInput).status,
    [streakReconcileInput],
  );
  const reviveDeadlineLabel = useReviveDeadlineLabel(
    streakStatus.revive?.windowEnds,
    streakStatus.revive?.previousStreak ?? 0,
    !!streakStatus.revive?.active,
  );
  const revive = streakStatus.revive?.active ? streakStatus.revive : null;
  const reviveLine = revive
    ? (revive.mode === 'challenge' && revive.challengeBarHours != null
      ? `${revive.challengeBarHours}h challenge`
      : `${revive.remainingTasks} backlog · ${revive.remainingScheduled} scheduled`) + (reviveDeadlineLabel ? ` · ${reviveDeadlineLabel}` : '')
    : '';
  const streakFolded = noticeFolded('streak', shownNotices);
  const openReviveBacklog = () => { if (revive?.mode === 'backlog') startTransition(() => setTodaySubTab('backlog')); };

  const reviveSaveIds = useMemo(
    () => new Set(streakStatus.revive?.active && streakStatus.revive.mode === 'backlog' ? streakStatus.revive.remainingIds : []),
    [streakStatus],
  );
  const reviveScheduledIds = useMemo(
    () =>
      new Set(
        streakStatus.revive?.active && streakStatus.revive.mode === 'backlog'
          ? streakStatus.revive.remainingScheduledIds
          : [],
      ),
    [streakStatus],
  );
  const reviveSaveTasks = useMemo(
    () =>
      (streakStatus.revive?.active && streakStatus.revive.mode === 'backlog'
        ? streakStatus.revive.remainingIds
        : []
      )
        .map((id) => tasks.find((t) => t.id === id))
        .filter((t): t is Task => !!t),
    [streakStatus, tasks],
  );

  useEffect(() => {
    const { meta } = reconcileStreakMeta(streakReconcileInput);
    if (JSON.stringify(meta) !== JSON.stringify(streakMeta)) setStreakMeta(meta);
  }, [setStreakMeta, streakReconcileInput, streakMeta]);


  useEffect(() => {
    void publishPublicPace();
  }, [publishPublicPace]);

  const activeTask = useMemo(() => {
    if (!activeSession) return null;
    return tasks.find((t) => t.id === activeSession.taskId) ?? null;
  }, [activeSession, tasks]);

  useEffect(() => {
    if (!activeSession?.taskId || !activeTask) {
      routedSessionTaskRef.current = null;
      return;
    }

    const openRunningTaskLocation = () => {
      if (document.visibilityState !== 'visible') return;
      setBriefingOpen(false);
      setActiveCategoryFilter('all');
      setTodaySubTab(isBacklogTask(activeTask) ? 'backlog' : 'today');
      handleNavigateTab('tasks');
    };

    // Route once when a sitting starts or is restored at boot. While the app
    // stays open, Goal/Plan browsing remains possible. Returning from the
    // background routes back to the running card again.
    if (routedSessionTaskRef.current !== activeSession.taskId) {
      routedSessionTaskRef.current = activeSession.taskId;
      openRunningTaskLocation();
    }
    document.addEventListener('visibilitychange', openRunningTaskLocation);
    return () => document.removeEventListener('visibilitychange', openRunningTaskLocation);
  }, [activeSession?.taskId, activeTask, handleNavigateTab]);

  const handlePrimaryNavigate = useCallback((targetView: View) => {
    if (targetView === 'tasks') {
      setTodaySubTab('today');
      setActiveCategoryFilter('all');
    }
    if (targetView === 'board') {
      setHubSubTab(defaultHubSubTab());
    }
    handleNavigateTab(targetView);
  }, [handleNavigateTab, defaultHubSubTab]);

  useEffect(() => {
    void ensureNotificationChannels();
    void scheduleMorningBriefing(tasks, goals, streakStatus.current, streakStatus.best);
  }, [tasks, goals, streakStatus]);

  // Reminder notifications for the next week; rebooked when reminders change or the day turns.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void import('./lib/reminderNotifications').then((m) => m.scheduleReminderNotifications(reminders));
  }, [reminders, todayKey]);

  // Exam-day notifications, booked while an exam goal exists (and cleared after).
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !(goals.some((g) => g.exam) || localStorage.getItem('youdo-exam-notification-ids-v1'))) return;
    void import('./lib/examNotifications').then((m) => m.scheduleExamNotifications(goals));
  }, [goals, todayKey]);

  /** A tapped Hub notification goes straight to its place: no glance card on
   *  top, and the Hub's start-up default must not switch the tab back. */
  const openHubFromNotification = useCallback((tab: 'social' | 'private') => {
    briefingPromptedRef.current = true;
    setBriefingOpen(false);
    initialHubSubTabSetRef.current = true;
    handleNavigateTab('board');
    setHubSubTab(tab);
  }, [handleNavigateTab]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let tapSub: { remove: () => void } | undefined;
    let receiveSub: { remove: () => void } | undefined;

    // Re-schedule morning briefing for the next day whenever it fires.
    // (repeats:true/every:'day' is iOS-only in Capacitor LocalNotifications;
    //  on Android we schedule one exact alarm and re-book it after each fire.)
    void LocalNotifications.addListener('localNotificationReceived', (notification) => {
      const extra = notification?.extra as Record<string, unknown> | undefined;
      if (extra?.type === 'morning_briefing' || extra?.type === 'morning_briefing_test') {
        void scheduleMorningBriefing(tasks, goals, streakStatus.current, streakStatus.best, { force: true });
      }
    }).then((handle) => {
      receiveSub = handle;
    });

    void LocalNotifications.addListener('localNotificationActionPerformed', (notificationAction) => {
      const extra = notificationAction?.notification?.extra as Record<string, unknown> | undefined;
      if (!extra?.type) return;

      if (extra.type === 'reminder') {
        handleNavigateTab('tasks');
        return;
      }

      if (extra.type === 'morning_briefing') {
        handleNavigateTab('tasks');
        setTodaySubTab('today');
      } else if (
        extra.type === 'dm' ||
        extra.type === 'room' ||
        extra.type === 'friend_request' ||
        extra.type === 'room_invite'
      ) {
        openHubFromNotification('private');
      } else if (extra.type === 'community' || extra.type === 'admin_hub') {
        openHubFromNotification('social');
      }
    }).then((handle) => {
      tapSub = handle;
    });

    return () => {
      tapSub?.remove();
      receiveSub?.remove();
    };
  }, [handleNavigateTab, openHubFromNotification, tasks, goals, streakStatus]);

  // The server decides what to push while the app is closed; keep it in step with Settings.
  useEffect(() => {
    if (activityUser?.id) void syncPushPreferences(activityUser.id, getNotificationPreferences());
  }, [activityUser?.id]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const cleanup = initPushNotifications(activityUser?.id, {
      onNavigate: (route, goal) => {
        if (route === 'today') {
          handleNavigateTab('tasks');
          setTodaySubTab('today');
        } else if (route === 'social' || route === 'board') {
          openHubFromNotification('social');
        } else if (route === 'private') {
          openHubFromNotification('private');
        } else if (route === 'admin') {
          // Through a ref: Admin Hub's opener changes with Settings, and a new one must not re-register push.
          openAdminHubRef.current();
        } else if (route === 'goal') {
          navigateToGoalPath(goal ? [goal] : []);
        }
      },
    });
    return cleanup;
  }, [activityUser?.id, handleNavigateTab, openHubFromNotification, navigateToGoalPath]);

  const backlogByDate = useMemo(() => {
    const groups: Record<string, Task[]> = {};
    for (const t of backlogTasks) {
      if (activeSession?.taskId === t.id) continue;
      const d = t.targetDate || 'No Date';
      if (!groups[d]) groups[d] = [];
      groups[d].push(t);
    }
    const sortedDates = Object.keys(groups).sort((a, b) => b.localeCompare(a));
    return sortedDates.map((date) => ({
      date,
      formattedDate: formatDDMMYYYY(date),
      tasks: groups[date].sort((a, b) => a.order - b.order),
    })).filter((g) => g.tasks.length > 0);
  }, [backlogTasks, activeSession]);

  const [highlightNodeId, setHighlightNodeId] = useState<string | null>(null);

  const jumpToGoalTask = useCallback(
    (goalNodeId: string | null | undefined) => {
      if (!goalNodeId) return;
      for (const root of goals) {
        const nodes = pathNodes(root, goalNodeId);
        if (nodes.length > 0) {
          const targetNode = nodes[nodes.length - 1];
          const targetIds =
            targetNode.children.length > 0
              ? nodes.map((n) => n.id)
              : nodes.slice(0, -1).map((n) => n.id);

          setHighlightNodeId(goalNodeId);
          navigateToGoalPath(targetIds);
          setTimeout(() => setHighlightNodeId(null), 3500);
          return;
        }
      }
    },
    [goals, navigateToGoalPath],
  );

  // Precompute goal breadcrumb paths for every task into a Map so the lookup is O(1) per render
  // instead of O(tasks × depth) for an inline function called inside JSX.
  const originNodesMap = useMemo(() => {
    const map = new Map<string, { title: string; kind: GoalKind }[] | undefined>();
    for (const task of tasks) {
      if (!task.goalNodeId) {
        // A study quick task shows its goal (Extra focus); a plain quick task shows nothing.
        const goal = task.goalId ? goals.find((g) => g.id === task.goalId) : undefined;
        map.set(task.id, goal ? [{ title: goal.title, kind: goal.kind }] : undefined);
        continue;
      }
      for (const root of goals) {
        const nodes = pathNodes(root, task.goalNodeId);
        if (nodes.length) {
          map.set(task.id, nodes.slice(0, -1).map((n) => ({ title: n.title, kind: n.kind })));
          break;
        }
      }
    }
    return map;
  }, [tasks, goals]);

  const originNodesFor = useCallback(
    (taskId: string): { title: string; kind: GoalKind }[] | undefined => originNodesMap.get(taskId),
    [originNodesMap],
  );

  const stepStatesFor = useCallback(
    (task: Task) => taskStepStates(task, task.goalNodeId ? findGoal(goals, task.goalNodeId) : null),
    [goals],
  );

  const getTaskSessions = useCallback(
    (taskId: string): TaskSession[] => sessionHistory[taskId] || [],
    [sessionHistory],
  );

  const doReorder = () => {
    if (!dragId || !overId || dragId === overId) {
      setDragId(null);
      setOverId(null);
      return;
    }
    reorder(dragId, overId);
    setDragId(null);
    setOverId(null);
  };

  // Filters for Scheduled only: the backlog has to be cleared either way.
  const categoryChips = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();

    let quickCount = 0;
    for (const t of todayTasks) {
      if (isTaskComplete(t)) continue;
      if (!t.goalNodeId) {
        quickCount++;
        // A study quick task also belongs to its goal's chip.
        const root = t.goalId ? goals.find((g) => g.id === t.goalId) : undefined;
        if (root) {
          const existing = map.get(root.id);
          if (existing) existing.count++;
          else map.set(root.id, { id: root.id, label: root.title, count: 1 });
        }
      } else {
        for (const root of goals) {
          const path = pathTitles(root, t.goalNodeId);
          if (path.length > 0) {
            const rootId = root.id;
            const rootTitle = root.title;
            const existing = map.get(rootId);
            if (existing) {
              existing.count++;
            } else {
              map.set(rootId, { id: rootId, label: rootTitle, count: 1 });
            }
            break;
          }
        }
      }
    }

    const list = Array.from(map.values());
    if (quickCount > 0) {
      list.push({ id: 'quick', label: '⚡ Quick Tasks', count: quickCount });
    }
    return list;
  }, [todayTasks, goals]);

  const filteredTodayTasks = useMemo(() => {
    if (activeCategoryFilter === 'all') return todayTasks;
    if (activeCategoryFilter === 'quick') return todayTasks.filter((t) => !t.goalNodeId);
    return todayTasks.filter((t) => {
      if (!t.goalNodeId) return t.goalId === activeCategoryFilter;
      for (const root of goals) {
        if (root.id === activeCategoryFilter) {
          const path = pathTitles(root, t.goalNodeId);
          if (path.length > 0) return true;
        }
      }
      return false;
    });
  }, [todayTasks, activeCategoryFilter, goals]);

  // Still to do first (the running task on top), then Done today.
  const { tasks: sortedTasks, doneFrom } = useMemo(
    () => orderTodayTasks(filteredTodayTasks, activeSession?.taskId ?? null),
    [filteredTodayTasks, activeSession?.taskId],
  );

  // In the computer layout Reminders sit in the panel beside the list.
  const showReminders = activeCategoryFilter === 'all' && todayReminders.length > 0 && !desk;
  const deskSide = desk && view === 'tasks';

  // Sideways swipes (src/lib/tabSwipe.ts, loaded after the first screen):
  // back one level inside a goal, tabs from a tab's main screen, never inside
  // an overlay. The latest state is read through a ref.
  const frameRef = useRef<HTMLDivElement>(null);
  const swipeStateRef = useRef({ blocked: false, view, depth: 0, back: () => {}, go: handleNavigateTab });
  swipeStateRef.current = {
    blocked: Boolean(sheetOpen || goalSheetOpen || blueprintStudioOpen || settingsOpen || sliceNodes.length > 0 || showAmbient || stopDialogTask || recoverySessionPrompt || briefingOpen),
    view,
    depth: view === 'goals' ? goalPathIds.length : 0,
    back: () => setGoalPathIds(goalPathIds.slice(0, -1)),
    go: handleNavigateTab,
  };
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let detach: (() => void) | null = null;
    let cancelled = false;
    void import('./lib/tabSwipe').then(({ attachTabSwipe }) => {
      if (cancelled) return;
      detach = attachTabSwipe(frame, {
        enabled: () => !swipeStateRef.current.blocked,
        mode: () => (swipeStateRef.current.depth > 0 ? 'back' : 'tabs'),
        index: () => tabs.indexOf(swipeStateRef.current.view),
        labels: tabs.map((t) => (t === 'tasks' ? 'Today' : t === 'goals' ? 'Goals' : t === 'calendar' ? 'Calendar' : 'Hub')),
        onTab: (i) => swipeStateRef.current.go(tabs[i]),
        onBack: () => swipeStateRef.current.back(),
      });
    });
    return () => {
      cancelled = true;
      detach?.();
    };
  }, [tabs]);

  useEffect(() => {
    if (hasSeenHelp || recoverySessionPrompt || helpOpen) return;
    if (firstHelpRef.current) return;
    // A new account gets the welcome tour; a device that already holds a plan, the guide.
    // An account whose plan arrives from the cloud is not new: neither.
    const next = firstRun({ authLoading, userId: activityUser?.id ?? null, cloudCheckedFor, empty: nothingHere, startedEmpty: startedEmptyRef.current });
    if (next === 'wait') return;
    firstHelpRef.current = true;
    if (next === 'tour') setTourOpen(true);
    else if (next === 'guide') openHelp();
    else { setHasSeenHelp(true); markWhatsNewSeen(); }
  }, [hasSeenHelp, setHasSeenHelp, recoverySessionPrompt, helpOpen, openHelp, nothingHere, authLoading, activityUser?.id, cloudCheckedFor]);

  // What's new waits for a quiet moment: nothing else open (the briefing, a session, a sheet).
  useEffect(() => {
    if (whatsNewOpen || tourOpen || helpOpen || !whatsNewDue(hasSeenHelp, readWhatsNewSeen())) return undefined;
    let quiet = 0;
    const timer = window.setInterval(() => {
      const busy = showAmbient || briefingOpen || recoverySessionPrompt || sessionBootHold || Boolean(document.getElementById('overlay-root')?.childElementCount);
      quiet = busy ? 0 : quiet + 1;
      if (quiet >= 2) { window.clearInterval(timer); setWhatsNewOpen(true); }
    }, 700);
    return () => window.clearInterval(timer);
  }, [whatsNewOpen, tourOpen, helpOpen, hasSeenHelp, showAmbient, briefingOpen, recoverySessionPrompt, sessionBootHold]);

  // Once a day, an anonymous "this phone opened YouDO" for the owner's Growth numbers (src/lib/appOpens.ts).
  useEffect(() => {
    const note = () => { if (document.visibilityState === 'visible') void import('./lib/appOpens').then((m) => m.noteAppOpen()).catch(() => undefined); };
    const timer = window.setTimeout(note, 4000);
    document.addEventListener('visibilitychange', note);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', note); };
  }, []);

  const finishTour = useCallback(() => {
    // The tour counts as the guide, and its first day gets no briefing.
    briefingPromptedRef.current = true;
    setHasSeenHelp(true);
    setTourOpen(false);
    markWhatsNewSeen();
  }, [setHasSeenHelp]);

  useEffect(() => {
    if (!cloudHint) return;
    const id = window.setTimeout(() => setCloudHint(null), 4000);
    return () => window.clearTimeout(id);
  }, [cloudHint]);

  return (
    <div className="min-h-screen">
      {Capacitor.getPlatform() === 'android' && <Suspense fallback={null}><IncomingSoundHost /></Suspense>}
      {Capacitor.getPlatform() === 'android' && <Suspense fallback={null}><HomeWidgets
        tasks={liveTasks}
        todayTasks={todayTasks}
        backlogTasks={backlogTasks}
        focusByDate={streakByDate}
        barHours={streakMeta.barHours}
        goals={liveGoals}
        streak={streakStatus}
        userId={activityUser?.id ?? null}
        authReady={!authLoading}
        activeTaskId={activeSession?.taskId ?? null}
        onStopRequested={(taskId) => {
          const task = tasks.find((t) => t.id === taskId);
          if (task) setStopDialogTask(task);
        }}
        onOpenRequested={({ kind, id }) => {
          if (kind === 'room') {
            openHubFromNotification('private');
            requestOpenRoom(id);
          } else if (kind === 'goal') {
            jumpToGoalTask(id);
          } else {
            const task = tasks.find((t) => t.id === id);
            if (!task) return;
            setActiveCategoryFilter('all');
            setTodaySubTab(isBacklogTask(task) ? 'backlog' : 'today');
            handleNavigateTab('tasks');
          }
        }}
      /></Suspense>}
      {(workspaceStorageError || sessionStorageError) && <div role="alert" className="fixed left-4 right-4 top-[max(1rem,var(--safe-area-top))] z-[10000] mx-auto max-w-md rounded-2xl border border-error/40 bg-surface p-4 text-sm text-content-primary shadow-elevated">
        <p className="mb-1 font-semibold text-error">{workspaceStorageError ? 'Workspace change could not be saved' : 'Timer change could not be saved'}</p>
        <p>{workspaceStorageError || sessionStorageError}</p>
      </div>}
              {sessionBootHold && (
        <div
          className="fixed inset-0 z-[2000] bg-base"
          aria-hidden
        />
      )}
      <div
        className={`app-frame relative min-h-screen w-full max-w-md mx-auto px-4 ${legacyStyle ? 'pb-28' : 'pb-36'} overflow-x-hidden${deskSide ? ' desk-has-side' : ''}`}
        ref={frameRef}
      >
        {/* Header */}
        {legacyStyle ? (
        <header className="pt-[max(0.75rem,var(--safe-area-top))] pb-1 space-y-3 shrink-0">
          <div className="space-y-2 relative">
            <div className="app-masthead">
              <button
                type="button"
                onClick={() => openHelp()}
                className="app-masthead-brand"
                aria-label="Open YouDO guide"
                title="Guide"
              >
                <YouDoWordmark />
              </button>
              <span className="app-masthead-sep" aria-hidden="true" />
              <p className="app-masthead-meta">
                {view === 'goals'
                  ? 'Goals'
                  : view === 'calendar'
                    ? 'Calendar'
                    : view === 'board'
                      ? 'Hub'
                      : new Date().toLocaleDateString(undefined, {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                        })}
              </p>
            </div>
            {randomQuote && <blockquote className="quote-ticker my-1">
              <div
                className={`quote-ticker-track ${
                  randomQuote.text.length >= 80
                    ? 'quote-ticker-track-fast'
                    : randomQuote.text.length >= 60
                      ? 'quote-ticker-track-medium'
                      : 'quote-ticker-track-steady'
                }`}
              >
                {[0, 1].map((copy) => (
                  <p key={copy} className="quote-ticker-item" aria-hidden={copy === 1}>
                    “{randomQuote.text}”
                    {randomQuote.author !== 'Unknown' && (
                      <cite className="font-mono text-[10px] tracking-[0.1em] uppercase text-content-muted not-italic">
                        {' · '}
                        {randomQuote.author}
                      </cite>
                    )}
                  </p>
                ))}
              </div>
            </blockquote>}

            {view === 'tasks' && (
              <div
                className="today-progress-strip mx-auto w-[86%] space-y-1.5"
                aria-label={`Today progress ${todayDone} of ${todayCount}, ${todayProgress} percent`}
              >
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[11px] font-semibold text-content-secondary">Today</span>
                  <span className="text-[11px] font-semibold tabular-nums text-content-primary">
                    {todayDone}/{todayCount}
                    <span className="text-content-muted font-medium"> · {todayProgress}%</span>
                  </span>
                </div>
                <div className="progress-track h-1 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary progress-bar-fill"
                    style={{ width: `${todayProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </header>
        ) : (
        <Suspense fallback={<div aria-hidden style={{ marginTop: '0.5rem', height: `calc(max(0.875rem, calc(env(safe-area-inset-top, 0px) + 0.5rem)) + ${view === 'tasks' ? 178 : 114}px)` }} />}>
          <SkyHeader
            view={view === 'goals' || view === 'calendar' || view === 'board' ? view : 'tasks'}
            name={firstName}
            quote={randomQuote}
            goals={liveGoals}
            focusMs={streakByDate.get(todayISO()) ?? 0}
            yesterdayFocusMs={streakByDate.get(shiftLocalISO(todayISO(), -1)) ?? 0}
            barHours={streakMeta.barHours}
            onOpenGuide={() => openHelp()}
          />
        </Suspense>
        )}

        {/* Main View Area */}
        <main className={`overflow-x-hidden ${legacyStyle ? (view === 'board' || view === 'calendar' ? 'mt-2' : 'mt-3') : 'mt-2'}`}>
          <div
            key={`${view}-${goalPathIds.join('-')}`}
            className={`w-full overflow-x-hidden ${
              slideDirection === 'right'
                ? 'slide-in-right'
                : slideDirection === 'left'
                  ? 'slide-in-left'
                  : 'view-fade'
            }`}
          >
            <Suspense fallback={<p role="status" className="py-8 text-center text-content-secondary">Opening {view}…</p>}>
            {view === 'tasks' ? (
              <div className="space-y-3">
                {activityUser && tasks.length === 0 && goals.length === 0 && (
                  <div className={legacyStyle ? 'p-3.5 bg-primary-soft border border-subtle flex items-center justify-between gap-3 rounded-[16px]' : 'p-4 bg-surface shadow-card flex items-center justify-between gap-3 rounded-[16px]'}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Cloud className="w-4 h-4 text-primary shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-content-primary">Cloud restore</div>
                        <div className="text-[11px] text-content-muted truncate">Load saved goals and tasks, if available</div>
                      </div>
                    </div>
                    <button
                      aria-label="Restore data from cloud backup"
                      onClick={async () => {
                        const ok = await restoreFromCloud();
                        setCloudHint(ok ? 'Restored from cloud.' : 'No cloud backup for this account.');
                      }}
                      className={legacyStyle ? 'px-3 py-1.5 rounded-xl bg-primary text-on-primary text-xs font-semibold shrink-0' : 'h-8 px-4 rounded-full bg-primary text-on-primary text-xs font-semibold shrink-0'}
                    >
                      Restore
                    </button>
                  </div>
                )}
                {cloudHint && (
                  <p className="text-[12px] text-content-secondary px-1">{cloudHint}</p>
                )}
                {goals.some((g) => g.exam && !g.exam.outcome) && <Suspense fallback={null}><ExamToday onNewGoal={() => openAddGoal(null)} onShown={examShown} /></Suspense>}
                {activityUser && <Suspense fallback={null}><PhotoNoticeCard onChooseAnother={() => { setSettingsEditProfile(true); openGuideAction('settings-account'); }} /></Suspense>}
                {activityUser && <Suspense fallback={null}><EmailLandingCard folded={noticeFolded('email', shownNotices)} onShown={emailShown} /></Suspense>}
                {revive && streakFolded && (
                  <button type="button" onClick={openReviveBacklog} className={`w-full text-left bg-surface rounded-[16px] pl-3.5 pr-3 py-[11px] flex items-center gap-2.5 ${legacyStyle ? 'border border-subtle' : 'shadow-card'}`}>
                    <span className="w-[34px] h-[34px] rounded-[10px] grid place-items-center bg-primary-soft shrink-0"><Flame size={16} className="text-primary" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14.5px] font-bold text-content-primary">Restore your streak</span>
                      <span className="block text-[12px] text-content-secondary truncate">{reviveLine}</span>
                    </span>
                  </button>
                )}

                {legacyStyle ? (
                <div className="flex items-center gap-1 p-1 rounded-[16px] bg-surface border border-subtle w-full">
                  <button
                    onClick={() => startTransition(() => setTodaySubTab('today'))}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      todaySubTab === 'today'
                        ? 'bg-elevated text-content-primary border border-subtle'
                        : 'text-content-secondary'
                    }`}
                  >
                    <span>Scheduled</span>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${todaySubTab === 'today' ? 'bg-primary text-on-primary' : 'bg-base text-content-muted'}`}>
                      {openTodayCount}
                    </span>
                  </button>
                  <button
                    onClick={() => startTransition(() => setTodaySubTab('backlog'))}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      todaySubTab === 'backlog'
                        ? 'bg-elevated text-error border border-error-soft'
                        : 'text-content-secondary'
                    }`}
                  >
                    <AlertTriangle size={13} className={openBacklogCount > 0 ? 'text-error' : 'text-content-muted'} />
                    <span>Backlog</span>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${openBacklogCount > 0 ? 'bg-error text-white' : 'bg-base text-content-muted'}`}>
                      {openBacklogCount}
                    </span>
                  </button>
                </div>
                ) : (
                // The switch itself is the Today tab in the bottom bar (tap it again,
                // or swipe up or down on it), as on the Hub; this line says which
                // list is showing.
                <div className="today-list-title" aria-live="polite">
                  <span>{todaySubTab === 'today' ? 'Scheduled' : 'Backlog'}</span>
                  {todaySubTab === 'today' ? (
                    <span>{openTodayCount > 0 ? `${openTodayCount} to do` : sortedTasks.length > 0 ? 'All done' : 'Nothing yet'}</span>
                  ) : (
                    // With overdue cards, the summary card below gives the count.
                    openBacklogCount === 0 && <span>All clear</span>
                  )}
                </div>
                )}

                {revive && !streakFolded && (
                  <button
                    type="button"
                    onClick={openReviveBacklog}
                    className={legacyStyle ? 'w-full text-left bg-surface border border-subtle rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-3' : 'w-full text-left bg-surface shadow-card rounded-[16px] px-4 py-3 flex items-center justify-between gap-3'}
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                        Restore streak
                      </p>
                      <p className="text-[12px] text-content-secondary mt-0.5">{reviveLine}</p>
                    </div>
                    <Flame size={16} className="text-primary shrink-0" />
                  </button>
                )}

                {/* Smart Goal & Category Filter Chips */}
                {todaySubTab === 'today' && categoryChips.length > 1 && (
                  <div className={`flex items-center overflow-x-auto no-scrollbar py-1 fade-in ${legacyStyle ? 'gap-1.5 text-[11px]' : 'gap-2 text-[13px]'}`}>
                    <button
                      onClick={() => setActiveCategoryFilter('all')}
                      className={legacyStyle
                        ? `px-2.5 py-1 rounded-xl font-bold whitespace-nowrap border transition ${
                            activeCategoryFilter === 'all'
                              ? 'bg-primary text-on-primary border-primary'
                              : 'bg-surface border-subtle text-content-secondary hover:bg-elevated'
                          }`
                        : `h-8 px-3.5 rounded-full font-semibold whitespace-nowrap transition ${
                            activeCategoryFilter === 'all'
                              ? 'bg-primary text-on-primary'
                              : 'bg-fill text-content-primary'
                          }`}
                    >
                      All ({openTodayCount})
                    </button>
                    {categoryChips.map((chip) => (
                      <button
                        key={chip.id}
                        onClick={() => setActiveCategoryFilter(chip.id)}
                        className={legacyStyle
                          ? `px-2.5 py-1 rounded-xl font-bold whitespace-nowrap border transition flex items-center gap-1 ${
                              activeCategoryFilter === chip.id
                                ? 'bg-primary text-on-primary border-primary'
                                : 'bg-surface border-subtle text-content-secondary hover:bg-elevated'
                            }`
                          : `h-8 px-3.5 rounded-full font-semibold whitespace-nowrap transition flex items-center gap-1.5 ${
                              activeCategoryFilter === chip.id
                                ? 'bg-primary text-on-primary'
                                : 'bg-fill text-content-primary'
                            }`}
                      >
                        <span className="truncate max-w-[130px]">{chip.label}</span>
                        <span className={legacyStyle ? 'text-[9.5px] font-semibold px-1.5 py-0.2 rounded-full bg-white/10 text-content-muted' : 'text-[11px] font-semibold tabular-nums opacity-70'}>
                          {chip.count}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Task List */}
                {todaySubTab === 'today' ? (<>
                  {sortedTasks.length === 0 && <EmptyState onAdd={() => openAddTask()} />}
                  {(sortedTasks.length > 0 || showReminders) && (
                    <div className="space-y-2.5 fade-in desk-cards">
                      {/* One keyed list, so a card keeps its state when it moves to Done today. */}
                      {insertAt(sortedTasks.map((t) => {
                        const isOtherTaskDimmed = activeSession !== null && activeSession.taskId !== t.id;
                        return (
                          <div key={t.id} className={isOtherTaskDimmed ? 'card-dimmed transition-all' : activeSession ? 'transition-all desk-full' : 'transition-all'}>
                            <TaskCard
                              task={t}
                              stepDone={stepStatesFor(t)}
                              activeSession={activeSession}
                              onAdvance={advance}
                              onUndo={undo}
                              onEdit={openEditTask}
                              onDelete={t.goalNodeId ? unlinkTask : removeTask}

                              onDragStart={(id) => setDragId(id)}
                              onDragEnter={(id) => setOverId(id)}
                              onDragEnd={doReorder}
                              isDragging={dragId === t.id}
                              dragOver={overId === t.id && dragId !== t.id}
                              originNodes={originNodesFor(t.id)}
                              softRemove={!!t.goalNodeId}
                              dark={darkMode}
                              onJumpToGoal={() => jumpToGoalTask(t.goalNodeId ?? t.goalId)}
                              onOpenDescription={openDescriptionModal}
                              onStartSession={startSession}
                              onPauseSession={pauseSession}
                              onResumeSession={resumeSession}
                              onStopSession={() => setStopDialogTask(t)}
                              onOpenAmbient={() => setShowAmbient(true)}
                              taskSessions={getTaskSessions(t.id)}
                              streakSave={reviveScheduledIds.has(t.id)}
                            />
                          </div>
                        );
                      }), doneFrom,
                        // Between what is still to do and what is finished.
                        showReminders && (
                          <div key="reminders" className={sortedTasks.length > 0 ? 'pt-2' : 'pt-2.5'}>
                            <Suspense fallback={null}>
                              <RemindersGroup reminders={todayReminders} today={todayKey} dimmed={activeSession !== null} onTick={advance} onUntick={undo} onDelete={removeTask} />
                            </Suspense>
                          </div>
                        ),
                        doneFrom < sortedTasks.length && (doneFrom > 0 || showReminders) && (
                          <div key="done-title" className={legacyStyle ? '!-mb-2.5 px-1 pt-2 pb-1 flex justify-between text-[11px] font-semibold uppercase tracking-wider text-content-muted' : '!-mb-2.5 today-list-title today-done-title desk-full'}>
                            <span>Done today</span><span>{sortedTasks.length - doneFrom}</span>
                          </div>
                        ),
                      )}
                    </div>
                  )}
                </>) : (
                  /* ─────────── BACKLOG TAB ─────────── */
                  <div className="space-y-4 fade-in">
                    {/* Summary header */}
                    {backlogTasks.length > 0 ? (
                      <div className="bg-surface p-4 space-y-2 border border-subtle rounded-[16px]">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-content-primary">
                              {openBacklogCount} overdue
                            </p>
                            <p className="text-[12px] text-content-muted">
                              Across {openBacklogDateCount} date{openBacklogDateCount > 1 ? 's' : ''}
                            </p>
                            {streakStatus.revive?.active && streakStatus.revive.mode === 'backlog' && (
                              <p className="text-[12px] text-primary mt-1.5">
                                {streakStatus.revive.remainingTasks} marked Save streak
                                {' · '}
                                {streakStatus.revive.daysLeft === 1
                                  ? '1 day left'
                                  : `${streakStatus.revive.daysLeft} days left`}
                              </p>
                            )}
                            {streakStatus.revive?.active && streakStatus.revive.mode === 'challenge' && (
                              <p className="text-[12px] text-primary mt-1.5">
                                Focus challenge: {streakStatus.revive.challengeBarHours}h to restore
                                {' · '}
                                {streakStatus.revive.daysLeft === 1
                                  ? '1 day left'
                                  : `${streakStatus.revive.daysLeft} days left`}
                              </p>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-content-muted">Oldest</p>
                            <p className="text-xs font-semibold text-error">
                              {backlogByDate.length > 0 ? backlogByDate[backlogByDate.length - 1].formattedDate : '—'}
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-surface p-8 border border-subtle rounded-[16px] text-center space-y-2">
                        <Flame size={20} className="mx-auto text-content-muted" />
                        <h3 className="text-sm font-semibold text-content-primary">Clear slate</h3>
                        <p className="text-[12px] text-content-muted max-w-xs mx-auto">
                          Nothing overdue. Keep the streak.
                        </p>
                      </div>
                    )}

                    {/* Date-grouped task lists */}
                    {(() => {
                      const activeBacklogTask = activeSession
                        ? backlogTasks.find((t) => t.id === activeSession.taskId)
                        : undefined;
                      return (
                        <>
                          {activeBacklogTask && (
                            <div className="space-y-2">
                              <TaskCard
                                task={activeBacklogTask}
                                stepDone={stepStatesFor(activeBacklogTask)}
                                activeSession={activeSession}
                                onAdvance={advance}
                                onUndo={undo}
                              onEdit={openEditTask}
                                onDelete={activeBacklogTask.goalNodeId ? unlinkTask : removeTask}

                                onDragStart={() => {}}
                                onDragEnter={() => {}}
                                onDragEnd={() => {}}
                                isDragging={false}
                                dragOver={false}
                                originNodes={originNodesFor(activeBacklogTask.id)}
                                softRemove={!!activeBacklogTask.goalNodeId}
                                dark={darkMode}
                                onJumpToGoal={() => jumpToGoalTask(activeBacklogTask.goalNodeId ?? activeBacklogTask.goalId)}
                                onOpenDescription={openDescriptionModal}
                                onStartSession={startSession}
                                onPauseSession={pauseSession}
                                onResumeSession={resumeSession}
                                onStopSession={() => setStopDialogTask(activeBacklogTask)}
                                onOpenAmbient={() => setShowAmbient(true)}
                                taskSessions={getTaskSessions(activeBacklogTask.id)}
                                streakSave={reviveSaveIds.has(activeBacklogTask.id)}
                              />
                            </div>
                          )}
                    {reviveSaveTasks.filter((t) => t.id !== activeSession?.taskId).length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 px-0.5">
                          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-soft text-primary">
                            <Flame size={11} />
                            <span className="text-[11px] font-semibold">To restore streak</span>
                          </div>
                          <span className="text-[10px] font-semibold text-content-secondary">
                            {streakStatus.revive?.daysLeft === 1
                              ? '1 day left'
                              : `${streakStatus.revive?.daysLeft ?? 0} days left`}
                          </span>
                          <div className="flex-1 h-px bg-border/60" />
                        </div>
                        <div className="space-y-2 desk-cards">
                          {reviveSaveTasks
                            .filter((t) => t.id !== activeSession?.taskId)
                            .map((t) => (
                              <TaskCard
                                key={t.id}
                                task={t}
                                stepDone={stepStatesFor(t)}
                                activeSession={activeSession}
                                onAdvance={advance}
                                onUndo={undo}
                              onEdit={openEditTask}
                                onDelete={t.goalNodeId ? unlinkTask : removeTask}

                                onDragStart={() => {}}
                                onDragEnter={() => {}}
                                onDragEnd={() => {}}
                                isDragging={false}
                                dragOver={false}
                                originNodes={originNodesFor(t.id)}
                                softRemove={!!t.goalNodeId}
                                dark={darkMode}
                                onJumpToGoal={() => jumpToGoalTask(t.goalNodeId ?? t.goalId)}
                                onOpenDescription={openDescriptionModal}
                                onStartSession={startSession}
                                onPauseSession={pauseSession}
                                onResumeSession={resumeSession}
                                onStopSession={() => setStopDialogTask(t)}
                                onOpenAmbient={() => setShowAmbient(true)}
                                taskSessions={getTaskSessions(t.id)}
                                streakSave
                              />
                            ))}
                        </div>
                      </div>
                    )}
                    {backlogByDate.map((group) => {
                      const groupTasks = group.tasks.filter((t) => !reviveSaveIds.has(t.id));
                      if (groupTasks.length === 0) return null;
                      return (
                      <div key={group.date} className="space-y-2">
                        {/* Group header row */}
                        <div className="flex items-center gap-2 px-0.5">
                          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-error-soft text-error">
                            <Calendar size={11} />
                            <span className="text-[11px] font-semibold">{group.formattedDate}</span>
                          </div>
                          <span className="text-[10px] font-semibold text-content-secondary">
                            {groupTasks.length} task{groupTasks.length > 1 ? 's' : ''}
                          </span>
                          <div className="flex-1 h-px bg-border/60" />
                        </div>

                        {/* Task cards */}
                        <div className="space-y-2 desk-cards">
                          {groupTasks.map((t) => {
                            const isOtherTaskDimmed = activeSession !== null && activeSession.taskId !== t.id;
                            return (
                              <div key={t.id} className={isOtherTaskDimmed ? 'card-dimmed transition-all' : 'transition-all'}>
                                <TaskCard
                                  task={t}
                                  stepDone={stepStatesFor(t)}
                                  activeSession={activeSession}
                                  onAdvance={advance}
                                  onUndo={undo}
                              onEdit={openEditTask}
                                  onDelete={t.goalNodeId ? unlinkTask : removeTask}

                                  onDragStart={() => {}}
                                  onDragEnter={() => {}}
                                  onDragEnd={() => {}}
                                  isDragging={false}
                                  dragOver={false}
                                  originNodes={originNodesFor(t.id)}
                                  softRemove={!!t.goalNodeId}
                                  dark={darkMode}
                                  onJumpToGoal={() => jumpToGoalTask(t.goalNodeId ?? t.goalId)}
                                  onOpenDescription={openDescriptionModal}
                                  onStartSession={startSession}
                                  onPauseSession={pauseSession}
                                  onResumeSession={resumeSession}
                              onStopSession={() => setStopDialogTask(t)}
                              onOpenAmbient={() => setShowAmbient(true)}
                                  taskSessions={getTaskSessions(t.id)}
                                  streakSave={reviveSaveIds.has(t.id)}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                    })}
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            ) : view === 'calendar' ? (
              <CalendarView
                tasks={tasks}
                onAddTask={(date) => openAddTask(date)}
                onJumpToGoal={jumpToGoalTask}
              />
            ) : view === 'board' ? (
              <HubView
                onOpenBoardSettings={openBoardSettings}
                activeTab={hubSubTab}
                personalPace={streakMeta.barHours}
                onSwitchToPrivate={() => setHubSubTab('private')}
                onSwitchToPublic={() => setHubSubTab('social')}
                pendingCount={hubPrivatePending}
                refreshPendingCount={refreshHubPrivate}
                refreshDmInbox={refreshHubDmInbox}
                refreshSquadChat={refreshHubSquadChat}
                dmsTabAttention={hubDmsTabAttention}
                roomsTabAttention={hubRoomsTabAttention}
                desk={desk}
              />
            ) : (
              <GoalView
                pathIds={goalPathIds}
                setPathIds={setGoalPathIds}
                highlightNodeId={highlightNodeId}
                onAddChild={openAddGoal}
                onEditNode={openEditGoal}
                onPushNode={handlePushNode}
                onUnplan={unlinkTask}
                onCopy={handleSingleCopy}
                onCopyMany={handleBatchCopy}
                onDeleteMany={deleteGoalNodes}
                onSelectionChange={handleSelectionChange}
                clearSelectionRef={clearSelectionRef}
                onNavigateToPath={navigateToGoalPath}
                onOpenStudio={openBlueprintStudio}
                onOpenDescription={openDescriptionModal}
                desk={desk}
              />
            )}
            </Suspense>
          </div>
        </main>

        {deskSide && (
          <Suspense fallback={null}>
            <DesktopTodayPanel
              today={todayKey}
              userId={activityUser?.id ?? null}
              reminders={todayReminders}
              tasks={liveTasks}
              backlog={backlogTasks}
              goals={liveGoals}
              sessionHistory={sessionHistory}
              focusByDate={streakByDate}
              barHours={streakMeta.barHours}
              streak={streakStatus.current}
              onTick={advance}
              onUntick={undo}
              onAddTask={openAddTask}
              onFullStats={() => handlePrimaryNavigate('calendar')}
              onOpenBacklog={() => startTransition(() => setTodaySubTab('backlog'))}
              onOpenHub={() => handlePrimaryNavigate('board')}
              onOpenGoals={() => handlePrimaryNavigate('goals')}
            />
          </Suspense>
        )}

        {/* FAB (the Undo bar stops beside it: addBeside); the side menu has its own button. */}
        {view === 'tasks' && !desk && (
          <button
            onClick={() => openAddTask()}
            className={legacyStyle ? 'classic-fab fixed bottom-20 right-4 w-12 h-12 rounded-full text-on-primary grid place-items-center bg-primary shadow-elevated z-30' : 'fab'}
            title="Add task"
            aria-label="Add new task"
          >
            {legacyStyle ? <Plus size={24} /> : <Plus size={26} strokeWidth={2.4} />}
          </button>
        )}

        {desk && (
          <Suspense fallback={null}>
            <DesktopNav
              view={view}
              onNavigate={handlePrimaryNavigate}
              onSettings={openSettings}
              onNewTask={() => openAddTask()}
              onOpenGuide={() => openHelp()}
              todaySubTab={todaySubTab}
              onSetTodaySubTab={(tab) => startTransition(() => setTodaySubTab(tab))}
              backlogCount={openBacklogCount}
              hubSubTab={hubSubTab}
              onSetHubSubTab={setHubSubTab}
              showHubNavDot={showHubNavDot}
              hubCommunityUnread={hubCommunityUnread}
              hubPrivateAttention={privateHubAttention}
              onOpenAdminHub={isCommunityAdmin ? openAdminHub : undefined}
              adminPending={adminQueue.total}
              todayCount={todayCount}
              todayDone={todayDone}
              goalsCount={liveGoals.length}
              syncAttention={cloudSyncConflict}
            />
          </Suspense>
        )}

        {/* Bottom Command Bar (in the computer layout only for a selection or a paste) */}
        {(!desk || batchSelectedIds.length > 0 || (clipboard.length > 0 && view === 'goals')) && <CommandBar view={view}
          onNavigate={handlePrimaryNavigate}
          onSettings={openSettings}
          todaySubTab={todaySubTab}
          onSetTodaySubTab={legacyStyle ? undefined : (tab) => startTransition(() => setTodaySubTab(tab))}
          backlogCount={openBacklogCount}
          hubSubTab={hubSubTab}
          onToggleHubSubTab={toggleHubSubTab}
          onSetHubSubTab={setHubSubTab}
          showHubNavDot={showHubNavDot}
          hubCommunityUnread={hubCommunityUnread}
          hubPrivateAttention={privateHubAttention}
          onOpenAdminHub={isCommunityAdmin ? openAdminHub : undefined}
          adminPending={adminQueue.total}
          todayCount={todayCount}
          todayDone={todayDone}
          goalsCount={liveGoals.length}
          syncAttention={cloudSyncConflict}
          batch={batchSelectedIds.length > 0 ? {
            count: batchSelectedIds.length,
            scheduleCount: batchWorkItemGroups.schedule.length,
            replanCount: batchWorkItemGroups.replan.length,
            unplanCount: batchWorkItemGroups.unplan.length,
            onCopy: handleBatchCopy,
            onMove: handleBatchMove,
            onDelete: handleBatchDelete,
            onSchedule: handleBatchSchedule,
            onReplan: handleBatchReplan,
            onUnplan: handleBatchUnplan,
            onCancel: handleBatchCancel,
          } : undefined}
          paste={clipboard.length > 0 && view === 'goals' ? {
            title: clipboard.length === 1 ? clipboard[0].title : `${clipboard.length} copied items`,
            targetName: (() => {
              if (goalPathIds.length === 0) return 'root level';
              const current = findGoal(goals, goalPathIds[goalPathIds.length - 1]);
              return current ? current.title : 'root level';
            })(),
            onPaste: () => pasteGoalNode(goalPathIds.length > 0 ? goalPathIds[goalPathIds.length - 1] : null),
            onCancel: clearClipboard,
          } : undefined}
        />}
      </div>

      {sheetOpen && <Suspense fallback={null}><AddTaskSheet open={sheetOpen} onClose={closeSheet} onAdd={addTask} initialDate={sheetInitialDate} goals={goals} editTask={editingTask} onSave={updateTask} /></Suspense>}
      {goalSheetUsed.current && <Suspense fallback={null}><AddGoalSheet
        open={goalSheetOpen}
        parentId={goalParentId}
        editing={editingNode}
        onClose={closeGoalSheet}
        onAddRoot={addGoalRoot}
        onAddChild={addChildNode}
        onUpdateNode={updateGoalNode}
        onDeleteNode={(id) => { for (const root of goals) deleteGoalNode(root.id, id); }}
      /></Suspense>}
      {destinationUsed.current && <Suspense fallback={null}><GoalDestinationSheet
        open={Boolean(destinationSheet?.open)}
        onClose={closeDestinationSheet}
        mode={destinationSheet?.mode ?? 'move'}
        selectedIds={destinationSheet?.nodeIds ?? []}
        goals={goals}
        onConfirm={handleDestinationConfirm}
      /></Suspense>}
      {blueprintStudioOpen && <Suspense fallback={
        <Overlay open onClose={closeBlueprintStudio} align="center">
          <div className="panel p-5 space-y-4">
            <p role="status">Opening Blueprint Studio…</p>
            <button onClick={closeBlueprintStudio} className="text-primary">Cancel</button>
          </div>
        </Overlay>
      }><BlueprintStudio
        open={blueprintStudioOpen}
        goals={goals}
        initialPathIds={goalPathIds}
        activeGoalNodeId={tasks.find((task) => task.id === activeSession?.taskId)?.goalNodeId}
        onClose={closeBlueprintStudio}
        onCommit={(base, next, title) => {
          const result = applyGoalTreeChange(base, next);
          if (result.ok && result.token) setBlueprintUndo({ token: result.token, title });
          return result;
        }}
      /></Suspense>}
      {sliceNodes.length > 0 && <Suspense fallback={null}><StepSliceSheet
        open
        nodes={sliceNodes}
        onClose={closeSliceNode}
        onConfirm={(plans, targetDate) => {
          for (const plan of plans) planTask(plan.nodeId, targetDate, plan.stepSlice);
        }}
      /></Suspense>}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsSheet
            open={settingsOpen}
            onClose={closeSettings}
            focusSection={settingsFocus ?? undefined}
            initialTab={settingsTab}
            initialPage={settingsPage}
            editProfile={settingsEditProfile}
            streakBarHours={streakMeta.barHours}
            onStreakBarHoursChange={setStreakBarHours}
            briefingStreak={{ current: streakStatus.current, best: streakStatus.best }}
            onOpenAdminHub={isCommunityAdmin ? openAdminHub : undefined}
            adminPending={adminQueue.total}
            desk={desk}
          />
        </Suspense>
      )}
      {adminHubOpen && activityUser && (
        <Suspense fallback={null}>
          <AdminHubSheet userId={activityUser.id} onClose={closeAdminHub} desk={desk} />
        </Suspense>
      )}

      {/* Description Viewer Modal */}
      {descModalData && (
        <Overlay open onClose={closeDescriptionModal} align="bottom">
          <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] min-h-0 flex flex-col gap-3">
            <div className="w-10 h-1 bg-border-subtle rounded-full mx-auto -mt-1 mb-1 opacity-70 shrink-0" />
            <div className="flex items-start justify-between pb-3 gap-2 shrink-0">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-primary-soft text-primary border border-primary shrink-0 mt-0.5">
                  <FileText size={18} />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-primary">{descModalData.description ? 'Full Description' : 'Details'}</span>
                  <h3 className="text-[16px] font-bold text-content-primary leading-snug break-words">{descModalData.title}</h3>
                </div>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col gap-3">
              {descModalData.description && (
                <div className="text-[14px] leading-relaxed text-content-primary whitespace-pre-wrap font-medium bg-surface p-4 rounded-2xl border border-subtle shadow-sm">
                  {descModalData.description}
                </div>
              )}
              {descModalData.steps && descModalData.steps.length > 0 && (
                <ol className="bg-surface rounded-2xl border border-subtle shadow-sm divide-y divide-subtle">
                  {descModalData.steps.map((step, i) => (
                    <li key={i} className={`px-4 py-2.5 text-[14px] leading-snug break-words ${step.done ? 'text-content-muted line-through' : 'text-content-primary'}`}>
                      {step.label}
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <button onClick={closeDescriptionModal} className="w-full h-12 mt-2 rounded-2xl bg-surface border border-subtle text-[13px] font-bold text-content-secondary hover:text-content-primary hover:bg-elevated transition-all shadow-sm shrink-0">
              Close
            </button>
          </div>
        </Overlay>
      )}

      {/* ── Ambient Screen Component ── */}
      {showAmbient && activeSession && activeTask && (
        <Suspense fallback={null}><AmbientScreen
          activeSession={activeSession}
          task={activeTask}
          originNames={originNodesFor(activeTask.id)?.slice(0, 2).map(n => n.title)}
          onPause={pauseSession}
          onResume={resumeSession}
          onStop={() => { setShowAmbient(false); setStopDialogTask(activeTask); }}
          onMinimize={() => setShowAmbient(false)}
          onJumpToGoal={activeTask.goalNodeId || activeTask.goalId ? () => jumpToGoalTask(activeTask.goalNodeId ?? activeTask.goalId) : undefined}
          todayFocusMs={streakByDate.get(todayISO()) ?? 0}
          yesterdayFocusMs={streakByDate.get(shiftLocalISO(todayISO(), -1)) ?? 0}
          barHours={streakMeta.barHours}
        /></Suspense>
      )}

      {/* ── Session Stop Dialog ── */}
      {stopDialogTask && (
        <SessionStopDialog
          key={stopDialogTask.id}
          open={!!stopDialogTask}
          task={stopDialogTask}
          error={sessionSaveError}
          onCancel={() => setStopDialogTask(null)}
          onDiscard={() => {
            discardSession();
            setStopDialogTask(null);
            setRecoverySessionPrompt(false);
          }}
          onConfirm={(outcome) => {
            const saved = stopSession(outcome, { taskId: stopDialogTask.id });
            if (!saved.ok) { setSessionSaveError(saved.error ?? 'Could not save the sitting.'); return; }
            setSessionSaveError('');
            if (outcome.completed === true || (outcome.completedStepIndices?.length ?? 0) > 0) {
              completeSessionSteps(stopDialogTask.id, outcome.completedStepIndices ?? []);
            }
            setStopDialogTask(null);
            setRecoverySessionPrompt(false);
          }}
        />
      )}

      {/* ── Device clock integrity ── */}
      {clockBlocked && (
        <Overlay open align="bottom">
          <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] flex flex-col gap-4">
            <div className="w-10 h-1 bg-border-subtle rounded-full mx-auto -mt-1 mb-1 opacity-70 shrink-0" />
            
            <div className="bg-surface border border-subtle rounded-2xl p-4 shadow-sm">
              <div className="flex items-center gap-2 text-primary font-bold text-[14px] mb-2">
                <AlertTriangle size={18} strokeWidth={2.5} />
                <span>Device time looks wrong</span>
              </div>
              <p className="text-[13px] font-medium text-content-secondary leading-relaxed">
                Date &amp; time on this device does not match the server. Focus time on this phone may be off until you fix it. Cloud sync still works.
                Set Date &amp; Time to <span className="font-bold text-content-primary">automatic</span>, then confirm below — or continue anyway.
              </p>
              {clockVerifyError && (
                <p className="mt-3 p-3 bg-error-soft/50 rounded-xl text-[12px] font-semibold text-error leading-relaxed">{clockVerifyError}</p>
              )}
            </div>

            <div className="flex flex-col gap-2 mt-2">
              <button
                disabled={clockVerifyBusy}
                onClick={async () => {
                  setClockVerifyError(null);
                  setClockVerifyBusy(true);
                  const clock = await checkDeviceClock();
                  setClockVerifyBusy(false);
                  if (clock !== 'ok') {
                    setClockVerifyError(clock === 'unknown' ? 'Server time could not be checked. Reconnect and try again, or choose Continue anyway.' : 'Still mismatched. Set automatic date & time.');
                    return;
                  }
                  clearClockIncident();
                  setClockBlocked(false);
                }}
                className="w-full h-12 rounded-2xl bg-primary text-on-primary font-bold text-[13px] disabled:opacity-60 shadow-sm"
              >
                {clockVerifyBusy ? 'Checking…' : 'I fixed date & time'}
              </button>
              <button
                onClick={() => { clearClockIncident(); setClockVerifyError(null); setClockBlocked(false); }}
                className="w-full h-12 rounded-2xl bg-surface border border-subtle text-content-secondary hover:text-content-primary font-bold text-[13px] shadow-sm"
              >
                Continue anyway
              </button>
            </div>
          </div>
        </Overlay>
      )}

      {/* ── Session Crash Recovery Dialog ── */}
      {recoverySessionPrompt && activeSession && activeTask && !activeSession.isPaused && (
        <Overlay open align="bottom">
          <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] flex flex-col gap-4">
            <div className="w-10 h-1 bg-border-subtle rounded-full mx-auto -mt-1 mb-1 opacity-70 shrink-0" />
            
            <div className="bg-surface border border-subtle rounded-2xl p-4 shadow-sm">
              <div className="flex items-center gap-2 text-primary font-bold text-[14px] mb-2">
                <Clock size={18} strokeWidth={2.5} />
                <span>Session still running</span>
              </div>
              <p className="text-[13px] font-medium text-content-secondary leading-relaxed">
                <span className="font-bold text-content-primary">{activeTask.title}</span> was still in a focus session.
                If you kept working with the phone aside, resume to keep the
                elapsed sitting as focus. If you fell asleep or forgot to stop,
                discard the entire sitting.
              </p>
            </div>

            <div className="flex flex-col gap-2 mt-2">
              <button
                onClick={() => {
                  if (continueInterruptedSession()) setRecoverySessionPrompt(false);
                }}
                className="w-full h-12 rounded-2xl bg-primary text-on-primary font-bold text-[13px] shadow-sm"
              >
                Resume — I kept working
              </button>
              <button
                onClick={() => {
                  if (discardSession()) setRecoverySessionPrompt(false);
                }}
                className="w-full h-12 rounded-2xl bg-surface border border-subtle text-content-secondary hover:text-content-primary font-bold text-[13px] shadow-sm"
              >
                Discard — I fell asleep
              </button>
            </div>
          </div>
        </Overlay>
      )}

      {tourOpen && <Suspense fallback={null}><StartTour
        name={firstName}
        desk={desk}
        tasks={tasks}
        sessionTaskId={activeSession?.taskId}
        onAddGoal={addGoalRoot}
        onPlanToday={(nodeId) => planTask(nodeId, todayISO())}
        onNavigate={handleNavigateTab}
        onStartSession={startSession}
        onFinish={finishTour}
      /></Suspense>}
      {whatsNewOpen && <Suspense fallback={null}><WhatsNew
        name={firstName}
        goals={liveGoals}
        onNavigate={handleNavigateTab}
        onEditGoal={openEditGoal}
        onClose={closeWhatsNew}
        onAway={(away) => { whatsNewAwayRef.current = away; }}
      /></Suspense>}
      {/* ── Help Center Sheet ── */}
      {helpMounted && <Suspense fallback={null}><HelpCenterSheet
        open={helpOpen}
        onClose={() => {
          setHasSeenHelp(true);
          setHelpOpen(false);
          markWhatsNewSeen();
        }}
        name={firstName}
        goals={liveGoals}
        byDate={streakByDate}
        streak={streakStatus.current}
        barHours={streakMeta.barHours}
        backlog={openBacklogCount}
        reminders={reminders.length}
        sittings={Object.values(sessionHistory).reduce((sum, list) => sum + list.length, 0)}
        onAction={openGuideAction}
        onAway={(away) => { helpAwayRef.current = away; }}
        onReturn={returnToGuide}
      /></Suspense>}
      <TodayBriefingSheet
        open={briefingOpen}
        todayTasks={todayTasks}
        openTodayCount={openTodayCount}
        todayDone={todayDone}
        openBacklogCount={openBacklogCount}
        oldestBacklogDays={oldestBacklogDays}
        streakStatus={streakStatus}
        sessionHistory={sessionHistory}
        onDismiss={() => {
          setBriefingOpen(false);
        }}
      />
      {blueprintUndo && (
        <UndoToast
          key={blueprintUndo.token}
          title={blueprintUndo.title}
          verb="Applied"
          besideAdd={addBeside}
          onUndo={() => {
            undoGoalTreeChange(blueprintUndo.token);
            setBlueprintUndo(null);
          }}
          onGone={() => setBlueprintUndo(null)}
        />
      )}
      {!blueprintUndo && lastDeletedNotification && (
        <UndoToast
          key={lastDeletedNotification.id}
          title={lastDeletedNotification.title}
          besideAdd={addBeside}
          onUndo={() => {
            restoreDeletedGoal(lastDeletedNotification.id);
            clearDeletedNotification();
          }}
          onGone={clearDeletedNotification}
        />
      )}
      <UpdateNotice
        suppressed={Boolean(
          activeSession ||
          sessionBootHold ||
          sheetOpen ||
          goalSheetOpen ||
          blueprintStudioOpen ||
          settingsOpen ||
          sliceNodes.length > 0 ||
          showAmbient ||
          stopDialogTask ||
          recoverySessionPrompt ||
          briefingOpen ||
          helpOpen ||
          clockBlocked
        )}
      />
      <UpdateInstallerHost />
    </div>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  const [{ legacyStyle }] = useUiPrefs();
  if (legacyStyle) {
    return (
      <div className="mt-16 flex flex-col items-center justify-center text-center px-6 fade-in">
        <div className="w-16 h-16 rounded-[16px] bg-surface shadow-card border border-subtle flex items-center justify-center mb-5">
          <ListChecks size={28} className="text-primary" />
        </div>
        <h3 className="text-[16px] font-semibold text-content-primary tracking-tight">Nothing on today</h3>
        <p className="mt-2 text-[13px] text-content-secondary max-w-[260px] leading-relaxed">
          Schedule a piece from Goals, or add a quick task for this date.
        </p>
        <button
          onClick={onAdd}
          className="mt-7 flex items-center gap-2 px-5 py-2.5 rounded-[12px] bg-primary text-on-primary text-[13px] font-semibold"
        >
          <Plus size={16} />
          Add Quick Task
        </button>
      </div>
    );
  }
  return (
    <div className="mt-14 flex flex-col items-center justify-center text-center px-6 fade-in">
      <div className="w-20 h-20 rounded-[24px] bg-primary-soft flex items-center justify-center mb-5">
        <ListChecks size={36} strokeWidth={1.8} className="text-primary" />
      </div>
      <h3 className="text-[22px] font-bold text-content-primary">Nothing on today</h3>
      <p className="mt-2 text-[15px] text-content-secondary max-w-[280px] leading-snug">
        Schedule a piece from Goals, or add a quick task for this date.
      </p>
      <button
        onClick={onAdd}
        className="btn-primary mt-7 h-[50px] flex items-center gap-2 px-6 text-[17px]"
      >
        <Plus size={20} strokeWidth={2.4} />
        Add Quick Task
      </button>
    </div>
  );
}
