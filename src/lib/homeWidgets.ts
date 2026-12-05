import { Capacitor, registerPlugin } from '@capacitor/core';
import type { GoalNode, Task } from '../types';
import type { FocusState, FocusStatus } from './focusStatus';
import { isTaskComplete, pathTitles, rollupPct } from './goalTree';
import { accentSwatch, storedAccentSwatch } from './accentColors';
import { msUntilEndOfLocalISODate, shiftLocalISO, todayISO } from './dates';
import { daysUntil } from './goalPace';
import { streakBarMs } from './focusTrends';

/*
 * Android home-screen widgets (Up next, Progress, Room). The widgets cannot run
 * this app's code, so the app hands Android a small snapshot whenever something
 * they show changes. Stop on the widget is queued natively and handled here when
 * the app is next open.
 * Start, Pause and Resume run natively through the session notification's store.
 */

export interface WidgetTask {
  id: string;
  title: string;
  /**
   * Where the card lives, as Today's cards show it: the first two goal levels
   * (the eyebrow) and the rest of the path (under the title). origin is null
   * for a quick task.
   */
  origin: string | null;
  context: string;
  /** The goal the card belongs to (the goal chip follows it), or null. */
  goal: string | null;
  /** 1-based place in its list. */
  rank: number;
  done: number;
  total: number;
  /** The next step to do, or null when there are none left. */
  next: string | null;
  /** Backlog only: the local yyyy-mm-dd it was due. */
  due: string | null;
}

export interface WidgetGoal {
  id: string;
  title: string;
  pct: number;
  /** Local yyyy-mm-dd; Android counts the days left itself so it stays right overnight. */
  deadline: string | null;
  stepsDone: number;
  stepsTotal: number;
}

export interface WidgetMember {
  id: string;
  /** First name, or "You" for the signed-in member. */
  name: string;
  /** Their avatar emoji, or the first letter of their name (photo avatars too). */
  initial: string;
  color: string;
  state: FocusState;
  startedAt: number | null;
  pausedMs: number;
  updatedAt: number;
  /** Their focus today, as the room shows it. */
  todayMs: number;
  /** Their own daily bar in hours, as the room shows it; 0 when unknown (the room's bar applies). */
  barHours: number;
}

export interface WidgetRoom {
  id: string;
  name: string;
  /** The room's emoji, as on its tile in the app. */
  icon: string;
  /** The room's daily focus bar, in hours. */
  barHours: number;
  /** How many people the room holds: the widget's layout and its free seats. */
  seats: number;
  members: WidgetMember[];
}

/** A broken streak that can still be restored, until `endsAt` (epoch ms). */
export interface WidgetStreakSave {
  days: number;
  endsAt: number;
  /** What restoring it still takes, e.g. "finish 3 tasks and hit your focus bar". */
  hint: string;
}

export interface WidgetSnapshot {
  v: 1;
  /**
   * The local yyyy-mm-dd this was made. On a later day Android moves it on
   * itself (HomeWidgetStore.rollOver) until the app is opened again.
   */
  date: string;
  today: WidgetTask[];
  /** Open cards scheduled for the next days, by date, each with its day in `due`. */
  upcoming: WidgetTask[];
  /** Open overdue tasks, oldest first, as the Backlog tab lists them. */
  backlog: WidgetTask[];
  /** Today's scheduled cards already finished (the arc's lit segments). */
  todayDone: number;
  /**
   * Focus today, the daily average over the last 30 days, the best of those
   * days (bestDate null when none had focus), and the daily bar the streak asks for.
   */
  focus: { todayMs: number; avgMs: number; bestMs: number; bestDate: string | null; barMs: number };
  streak: { days: number; save: WidgetStreakSave | null };
  /** The app's accent for light and dark phones. */
  accent: { light: string; dark: string };
  goals: WidgetGoal[];
  /** null while the rooms are not loaded: Android keeps the ones it has. */
  rooms: WidgetRoom[] | null;
}

/** Where a widget tap should land in the app. */
export type WidgetTarget = { kind: 'task' | 'goal' | 'room'; id: string };

export type WidgetAction =
  | { type: 'stop'; taskId: string }
  | ({ type: 'open' } & WidgetTarget);

const MAX_TASKS = 30;
/** How many days ahead the widget gets scheduled cards for, to start a new day without the app. */
const UPCOMING_DAYS = 7;
const MAX_TEXT = 120;
const AVATAR_COLORS = ['#c08a5b', '#5f86c2', '#8a68c8', '#4f9c80', '#c26a6a', '#b59a45'];

const clip = (text: string) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT - 1)}…` : clean;
};

/** The step the card's progress has reached, if any is left. */
const nextStep = (task: Task) => (task.progress < task.steps.length ? clip(task.steps[task.progress]) || null : null);

function taskOrigin(goals: GoalNode[], task: Task): Pick<WidgetTask, 'origin' | 'context' | 'goal'> {
  if (!task.goalNodeId) return { origin: null, context: '', goal: null };
  for (const root of goals) {
    // The card already shows the task itself, so only its parents.
    const parents = pathTitles(root, task.goalNodeId).slice(0, -1);
    if (parents.length) return { origin: clip(parents.slice(0, 2).join(' • ')), context: clip(parents.slice(2).join(' / ')), goal: root.id };
  }
  return { origin: '', context: '', goal: null };
}

function stepCounts(node: GoalNode): { done: number; total: number } {
  if (node.children.length > 0) {
    return node.children.reduce((sum, child) => {
      const next = stepCounts(child);
      return { done: sum.done + next.done, total: sum.total + next.total };
    }, { done: 0, total: 0 });
  }
  if (node.steps && node.steps.length > 0) {
    return { done: (node.stepDone ?? []).slice(0, node.steps.length).filter(Boolean).length, total: node.steps.length };
  }
  return { done: node.completed ? 1 : 0, total: 1 };
}

export function avatarColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function widgetCard(task: Task, index: number, goals: GoalNode[], due: string | null): WidgetTask {
  return {
    id: task.id,
    title: clip(task.title) || 'Untitled',
    ...taskOrigin(goals, task),
    rank: index + 1,
    done: Math.min(task.progress, task.steps.length),
    total: task.steps.length,
    next: nextStep(task),
    due,
  };
}

const byDateThenOrder = (a: Task, b: Task) => (a.targetDate ?? '').localeCompare(b.targetDate ?? '') || a.order - b.order;

/** Today's open cards in the order the Today list shows them. */
export function widgetTodayTasks(todayTasks: Task[], goals: GoalNode[]): WidgetTask[] {
  return todayTasks
    .filter((task) => !isTaskComplete(task))
    .sort((a, b) => a.order - b.order)
    .slice(0, MAX_TASKS)
    .map((task, index) => widgetCard(task, index, goals, null));
}

/** Open backlog cards, oldest due date first, as the Backlog tab shows them. */
export function widgetBacklogTasks(backlogTasks: Task[], goals: GoalNode[]): WidgetTask[] {
  return backlogTasks
    .filter((task) => !isTaskComplete(task) && !!task.targetDate)
    .sort(byDateThenOrder)
    .slice(0, MAX_TASKS)
    .map((task, index) => widgetCard(task, index, goals, (task.targetDate ?? '').slice(0, 10)));
}

/** Open cards scheduled after today, up to UPCOMING_DAYS ahead, by date and then Today order. */
export function widgetUpcomingTasks(tasks: Task[], goals: GoalNode[], today = todayISO()): WidgetTask[] {
  const last = shiftLocalISO(today, UPCOMING_DAYS);
  return tasks
    .filter((task) => {
      const day = (task.targetDate ?? '').slice(0, 10);
      return !isTaskComplete(task) && day > today && day <= last;
    })
    .sort(byDateThenOrder)
    .slice(0, MAX_TASKS)
    .map((task, index) => widgetCard(task, index, goals, (task.targetDate ?? '').slice(0, 10)));
}

export function widgetGoals(goals: GoalNode[]): WidgetGoal[] {
  return goals.map((goal) => {
    const counts = stepCounts(goal);
    return {
      id: goal.id,
      title: clip(goal.title) || 'Untitled goal',
      pct: rollupPct(goal),
      deadline: goal.endDate && /^\d{4}-\d{2}-\d{2}/.test(goal.endDate) ? goal.endDate.slice(0, 10) : null,
      stepsDone: counts.done,
      stepsTotal: counts.total,
    };
  });
}

/**
 * Focus today, the daily average over the 30 days before it (or since focus
 * began, if later), and the best of those days (the latest one on a tie).
 */
export function widgetFocus(byDate: Map<string, number>, barHours: number, today = todayISO()): WidgetSnapshot['focus'] {
  let total = 0;
  let since: string | null = null;
  let bestMs = 0;
  let bestDate: string | null = null;
  for (let back = 30; back >= 1; back--) {
    const day = shiftLocalISO(today, -back);
    const ms = byDate.get(day) ?? 0;
    if (ms > 0 && !since) since = day;
    if (since) total += ms;
    if (ms > 0 && ms >= bestMs) {
      bestMs = ms;
      bestDate = day;
    }
  }
  const days = since ? -daysUntil(since, today) : 0;
  return {
    todayMs: byDate.get(today) ?? 0,
    avgMs: days ? Math.round(total / days) : 0,
    bestMs,
    bestDate,
    barMs: streakBarMs(barHours),
  };
}

/** The streak shown on Progress, keeping one that can still be restored. */
export function widgetStreak(
  streak: {
    current: number;
    revive: {
      active: boolean;
      windowEnds: string;
      previousStreak: number;
      mode?: 'backlog' | 'challenge';
      remainingTasks?: number;
      remainingScheduled?: number;
      challengeBarHours?: number | null;
    } | null;
  },
  now = Date.now(),
): WidgetSnapshot['streak'] {
  const revive = streak.revive;
  if (!revive?.active || revive.previousStreak <= 0 || !revive.windowEnds) return { days: streak.current, save: null };
  // As focusTrends.ts restores it: a focus challenge, or every saved task done plus a day at the focus bar.
  const left = (revive.remainingTasks ?? 0) + (revive.remainingScheduled ?? 0);
  const hint = revive.mode === 'challenge' && revive.challengeBarHours
    ? `focus ${revive.challengeBarHours}h in a day`
    : left > 0 ? `finish ${left} task${left === 1 ? '' : 's'} and hit your focus bar` : 'hit your focus bar';
  return {
    days: streak.current,
    save: { days: revive.previousStreak, endsAt: now + msUntilEndOfLocalISODate(revive.windowEnds, now), hint },
  };
}

export function widgetAccent(accent: string | undefined): WidgetSnapshot['accent'] {
  // A custom accent (a colour from the user's photo) is read from the saved theme.
  const swatch = accent === 'custom' ? storedAccentSwatch().swatch : accentSwatch({ accent });
  return { light: swatch.light, dark: swatch.dark };
}

/** An emoji avatar as it is; a photo (URL) cannot be drawn on a widget. */
const avatarGlyph = (avatar?: string | null) => (avatar && !/^https?:\/\//i.test(avatar) ? avatar.trim() || null : null);

export function widgetRooms(
  rooms: {
    id: string;
    name: string;
    icon?: string;
    barHours?: number | null;
    seats?: number;
    members: { id: string; name: string; avatar?: string | null; todayMs?: number; barHours?: number }[];
  }[],
  statuses: Record<string, FocusStatus>,
  selfId: string | null = null,
): WidgetRoom[] {
  return rooms.map((room) => ({
    id: room.id,
    name: clip(room.name) || 'Room',
    icon: room.icon?.trim() || '🔥',
    barHours: room.barHours && room.barHours > 0 ? room.barHours : 4,
    seats: room.seats ?? 4,
    members: room.members.slice(0, 4).map((member) => {
      const status = statuses[member.id];
      const first = member.name.trim().split(/\s+/)[0] ?? '';
      return {
        id: member.id,
        name: member.id === selfId ? 'You' : first.slice(0, 12) || '?',
        initial: avatarGlyph(member.avatar) ?? (member.name.trim()[0] ?? '?').toUpperCase(),
        color: avatarColor(member.id),
        state: status?.state ?? 'idle',
        startedAt: status?.startedAt ? Date.parse(status.startedAt) : null,
        pausedMs: status?.pausedMs ?? 0,
        updatedAt: status ? Date.parse(status.updatedAt) : 0,
        todayMs: Math.max(0, member.todayMs ?? 0),
        barHours: Math.max(0, member.barHours ?? 0),
      };
    }),
  }));
}

export function parseWidgetActions(raw: unknown): WidgetAction[] {
  if (!Array.isArray(raw)) return [];
  const out: WidgetAction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { type, taskId, kind, id } = item as Record<string, unknown>;
    if (type === 'stop' && typeof taskId === 'string' && taskId) out.push({ type, taskId });
    else if (type === 'open' && (kind === 'task' || kind === 'goal' || kind === 'room') && typeof id === 'string' && id) out.push({ type, kind, id });
  }
  return out;
}

interface YouDoWidgetsPlugin {
  update(options: { snapshot: string }): Promise<void>;
  takeActions(): Promise<{ actions?: unknown }>;
  status(): Promise<{ roomWidgets?: number }>;
  widgetKey(options: { userId: string | null; url: string; anonKey: string }): Promise<{ key?: string; previousKey?: string }>;
}

const YouDoWidgets = registerPlugin<YouDoWidgetsPlugin>('YouDoWidgets', {
  web: () => ({
    async update() {},
    async takeActions() { return {}; },
    async status() { return {}; },
    async widgetKey() { return {}; },
  }) as YouDoWidgetsPlugin,
});

export const widgetsSupported = () => Capacitor.getPlatform() === 'android';

export async function publishWidgetSnapshot(snapshot: WidgetSnapshot): Promise<void> {
  if (!widgetsSupported()) return;
  try { await YouDoWidgets.update({ snapshot: JSON.stringify(snapshot) }); } catch { /* widgets are best effort */ }
}

export async function takeWidgetActions(): Promise<WidgetAction[]> {
  if (!widgetsSupported()) return [];
  try { return parseWidgetActions((await YouDoWidgets.takeActions()).actions); } catch { return []; }
}

/** Who is focusing in your rooms is fetched only while a Room widget is on the home screen. */
export async function roomWidgetCount(): Promise<number> {
  if (!widgetsSupported()) return 0;
  try { return (await YouDoWidgets.status()).roomWidgets ?? 0; } catch { return 0; }
}

/* ---- Used by useHomeWidgets; kept here so it loads after the first screen. ---- */

let lastPublished = '';

/** Sends the widgets a new snapshot when what they show has changed. */
export interface WidgetSources {
  /** Every task; the next days' scheduled cards are taken from it. */
  tasks: Task[];
  todayTasks: Task[];
  backlogTasks: Task[];
  goals: GoalNode[];
  streak: Parameters<typeof widgetStreak>[0];
  accent: string | undefined;
  rooms: WidgetRoom[] | null;
  /** Net focus by local day (App's streak input), and the daily bar in hours. */
  focusByDate: Map<string, number>;
  barHours: number;
  userId: string | null;
}

export async function syncWidgets(src: WidgetSources): Promise<void> {
  const today = todayISO();
  const focus = widgetFocus(src.focusByDate, src.barHours, today);
  const snapshot: WidgetSnapshot = {
    v: 1,
    date: today,
    today: widgetTodayTasks(src.todayTasks, src.goals),
    upcoming: widgetUpcomingTasks(src.tasks, src.goals, today),
    backlog: widgetBacklogTasks(src.backlogTasks, src.goals),
    todayDone: src.todayTasks.filter(isTaskComplete).length,
    focus,
    streak: widgetStreak(src.streak),
    accent: widgetAccent(src.accent),
    goals: widgetGoals(src.goals),
    // Your own focus today and bar are known here before the room's copy syncs.
    rooms: src.rooms && src.rooms.map((room) => ({
      ...room,
      members: room.members.map((member) => (member.id === src.userId ? { ...member, todayMs: Math.max(member.todayMs, focus.todayMs), barHours: src.barHours > 0 ? src.barHours : member.barHours } : member)),
    })),
  };
  const json = JSON.stringify(snapshot);
  if (json === lastPublished) return;
  lastPublished = json;
  await publishWidgetSnapshot(snapshot);
}

/** What the widgets show once nobody is signed in: no tasks, focus, streak, goals or rooms. */
export function signedOutWidgetSnapshot(accent: WidgetSnapshot['accent'], today = todayISO()): WidgetSnapshot {
  return {
    v: 1,
    date: today,
    today: [],
    upcoming: [],
    backlog: [],
    todayDone: 0,
    focus: { todayMs: 0, avgMs: 0, bestMs: 0, bestDate: null, barMs: 0 },
    streak: { days: 0, save: null },
    accent,
    goals: [],
    // An empty list, not null: null would keep the account's rooms on the Room widget.
    rooms: [],
  };
}

/**
 * Signing out: this phone's widget key leaves the account while the session can
 * still remove it (call before signing out), so a widget session no longer lights
 * that account's room dot.
 */
export async function forgetWidgetKey(): Promise<void> {
  if (!widgetsSupported()) return;
  await syncWidgetKey(null);
}

/** Signed out: the widgets stop showing the account's plan, focus and rooms. */
export async function clearWidgets(): Promise<void> {
  if (!widgetsSupported()) return;
  lastPublished = '';
  await publishWidgetSnapshot(signedOutWidgetSnapshot(widgetAccent('custom')));
}

/** The last Stop and the last place to open, tapped on the widgets since the app last looked. */
export async function drainWidgetActions(): Promise<{ stop: string | null; open: WidgetTarget | null }> {
  let stop: string | null = null;
  let open: WidgetTarget | null = null;
  for (const action of await takeWidgetActions()) {
    if (action.type === 'stop') stop = action.taskId;
    else open = { kind: action.kind, id: action.id };
  }
  return { stop, open };
}

/**
 * Gives this phone's widgets a key for the signed-in account (hub_widget_push.sql),
 * so a session started on the widget lights the starter's room dot with YouDO
 * closed. Signing out or switching accounts forgets the old key.
 */
export async function syncWidgetKey(userId: string | null): Promise<void> {
  try {
    const { supabase, supabaseUrl, supabaseAnonKey } = await import('./supabase');
    const { key, previousKey } = await YouDoWidgets.widgetKey({ userId, url: supabaseUrl, anonKey: supabaseAnonKey });
    if (previousKey) await supabase.rpc('forget_widget_key', { widget_key: previousKey });
    if (key) await supabase.rpc('register_widget_key', { widget_key: key });
  } catch { /* without a key the dot waits until the app opens */ }
}

/**
 * The rooms for Room widgets, or null when they could not be loaded. The list
 * is kept even with no Room widget placed, so adding one can pick a room at
 * once; who is focusing and today's totals (live) are fetched only for a
 * placed widget.
 */
export async function loadWidgetRooms(userId: string, live: boolean): Promise<WidgetRoom[] | null> {
  const [{ fetchMyRoomSummaries, roomMemberLimit }, { fetchFocusStatuses }, { fetchRoomPaceRows }, { fetchPaceRowsForUserIds }] = await Promise.all([
    import('./squads'), import('./focusStatus'), import('./roomFocus'), import('./paceCloud'),
  ]);
  let failed = false;
  const summaries = await fetchMyRoomSummaries(userId, () => { failed = true; });
  // A failed load keeps the rooms the widget has rather than telling it there are none.
  if (failed) return null;
  const ids = [...new Set(summaries.flatMap((summary) => summary.members.map((member) => member.id)))];
  // Each member's focus today, as the room shows it (the Public Board's totals on an older server).
  const [statuses, ...roomRows] = live ? await Promise.all([
    fetchFocusStatuses(ids),
    ...summaries.map((summary) => fetchRoomPaceRows(summary.squad.id)),
  ]) : [{}];
  const todayMs = new Map<string, number>();
  const barHours = new Map<string, number>();
  if (roomRows.some((rows) => rows === null)) {
    for (const row of await fetchPaceRowsForUserIds(ids)) {
      todayMs.set(row.userId, row.todayMs);
      barHours.set(row.userId, row.barHours);
    }
  }
  for (const rows of roomRows) {
    for (const row of Object.values(rows ?? {})) {
      todayMs.set(row.userId, row.todayMs);
      barHours.set(row.userId, row.barHours);
    }
  }
  return widgetRooms(summaries.map((summary) => ({
    id: summary.squad.id,
    name: summary.squad.name,
    icon: summary.squad.description,
    barHours: summary.squad.bar_hours,
    seats: roomMemberLimit(summary.squad),
    members: summary.members.map((member) => ({
      id: member.id,
      name: member.display_name || member.username || '?',
      avatar: member.avatar_url,
      todayMs: todayMs.get(member.id) ?? 0,
      barHours: barHours.get(member.id) ?? 0,
    })),
  })), statuses, userId);
}
