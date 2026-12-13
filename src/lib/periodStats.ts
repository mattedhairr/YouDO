/**
 * Week and month stats for Calendar ("Your weeks and months"): a period's
 * focus day by day, how many days reached the daily bar, sittings, the time
 * of day, focus by goal and, for a month, week by week. Weeks run Monday to
 * Sunday; a month's weeks count only that month's own days. Focus is split
 * by day exactly as Calendar's day summary does (splitSessionByLocalDate), so
 * a week adds up to its days.
 */
import type { GoalNode, Task, TaskSession } from '../types';
import { daysBetweenLocalISO, localISODate, shiftLocalISO } from './dates';
import { clampSessionEnd, isCountableSession, pauseOverlapMs, splitSessionByLocalDate } from './sessionStats';
import { extraGoalId } from './extraFocus';
import { taskOccurrenceOnDate } from './taskTimeline';
import { findGoal, pathNodes } from './goalTree';


/** The Monday of the week holding a local date (weeks run Monday to Sunday). */
function mondayOfLocalISO(iso: string): string {
  const day = new Date(`${iso.slice(0, 10)}T12:00:00`).getDay();
  return shiftLocalISO(iso.slice(0, 10), day === 0 ? -6 : 1 - day);
}
export type PeriodKind = 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth';

export interface PeriodRange {
  kind: 'week' | 'month';
  /** First and last day of the period (inclusive). */
  start: string;
  end: string;
  /** Every day of the period, in order. */
  days: string[];
  /** The days that have happened (all of them for a past period). */
  counted: string[];
  /** True while today is inside the period. */
  running: boolean;
}

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const daysOf = (start: string, end: string) => {
  const out: string[] = [];
  for (let d = start; d <= end; d = shiftLocalISO(d, 1)) out.push(d);
  return out;
};
function shiftMonth(iso: string, months: number): string {
  const [y, m] = iso.split('-').map(Number);
  const d = new Date(y, m - 1 + months, 1);
  return localISODate(d);
}
function monthEnd(firstOfMonth: string): string {
  return shiftLocalISO(shiftMonth(firstOfMonth, 1), -1);
}

/**
 * The period for `kind` on `today`, stepped back `back` whole periods (the
 * review sheet's ‹ ›): This week back 1 is last week, Last month back 1 the
 * month before.
 */
export function periodRange(kind: PeriodKind, today: string, back = 0): PeriodRange {
  if (kind === 'thisWeek' || kind === 'lastWeek') {
    const start = shiftLocalISO(mondayOfLocalISO(today), -7 * ((kind === 'lastWeek' ? 1 : 0) + back));
    const end = shiftLocalISO(start, 6);
    return build('week', start, end, today);
  }
  const start = shiftMonth(monthStart(today), -((kind === 'lastMonth' ? 1 : 0) + back));
  return build('month', start, monthEnd(start), today);
}

function build(kind: 'week' | 'month', start: string, end: string, today: string): PeriodRange {
  const days = daysOf(start, end);
  const counted = days.filter((d) => d <= today);
  return { kind, start, end, days, counted, running: today >= start && today <= end };
}

/**
 * How far back the review can step from This week (or This month): to the
 * period holding the first counted sitting, so it never opens on empty
 * weeks before YouDO was used. With no history, 0.
 */
/** The local date of the first counted sitting, or null with no history. */
export function firstSittingDate(sessionHistory: Record<string, TaskSession[]>): string | null {
  let first = Infinity;
  for (const rows of Object.values(sessionHistory)) for (const s of rows) if (isCountableSession(s) && s.startTime < first) first = s.startTime;
  return Number.isFinite(first) ? localISODate(new Date(first)) : null;
}

/**
 * Whether a period gets a comparison line: only a finished period, and only when
 * the one before it is inside your history (the first week is not "more than" an
 * empty week before YouDO was used).
 */
export function comparable(range: PeriodRange, previous: PeriodRange, firstDay: string | null): boolean {
  return !range.running && firstDay !== null && previous.end >= firstDay;
}

export function oldestBack(sessionHistory: Record<string, TaskSession[]>, kind: 'week' | 'month', today: string): number {
  const day = firstSittingDate(sessionHistory);
  return day ? backTo(kind, day, today) : 0;
}

/** How many weeks (or months) before today's the one holding `day` is; 0 for today's or later. */
export function backTo(kind: 'week' | 'month', day: string, today: string): number {
  if (day >= today) return 0;
  if (kind === 'week') return Math.round(daysBetweenLocalISO(mondayOfLocalISO(day), mondayOfLocalISO(today)) / 7);
  const [y1, m1] = day.split('-').map(Number);
  const [y2, m2] = today.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

/** The period just before (for the comparison), cut to as many days as `range` has had so far. */
export function previousRange(range: PeriodRange, today: string): PeriodRange {
  const start = range.kind === 'week' ? shiftLocalISO(range.start, -7) : shiftMonth(range.start, -1);
  const end = range.kind === 'week' ? shiftLocalISO(range.end, -7) : monthEnd(start);
  const full = build(range.kind, start, end, today);
  if (!range.running) return full;
  const cut = full.days.slice(0, range.counted.length);
  return { ...full, end: cut[cut.length - 1] ?? start, days: cut, counted: cut, running: false };
}

export const TIME_SLOTS = [
  { id: 'morning', label: 'Morning', from: 5, to: 12, hours: '5 am – 12 pm' },
  { id: 'afternoon', label: 'Afternoon', from: 12, to: 17, hours: '12 – 5 pm' },
  { id: 'evening', label: 'Evening', from: 17, to: 21, hours: '5 – 9 pm' },
  { id: 'night', label: 'Night', from: 21, to: 29, hours: '9 pm – 5 am' },
] as const;
export type TimeSlotId = (typeof TIME_SLOTS)[number]['id'];

function slotOf(hour: number): TimeSlotId {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

/** The next slot boundary (5, 12, 17 or 21 o'clock, or midnight: days split there) after `ts`. */
function nextSlotEdge(ts: number): number {
  const d = new Date(ts);
  for (const h of [5, 12, 17, 21, 24, 29]) {
    const edge = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
    edge.setHours(h);
    if (edge.getTime() > ts) return edge.getTime();
  }
  return ts + 3_600_000;
}

/**
 * A sitting's focus split by local day and time slot. Pauses come out when
 * the pause log matches the sitting's net focus (as splitSessionByLocalDate
 * does); otherwise the focus is spread over the sitting evenly.
 */
export function splitSessionBySlot(s: Sitting): { date: string; slot: TimeSlotId; ms: number }[] {
  return splitSession(s, nextSlotEdge).map(({ date, hour, ms }) => ({ date, slot: slotOf(hour), ms }));
}

type Sitting = Pick<TaskSession, 'startTime' | 'endTime' | 'pauses' | 'netFocusMs'>;

const nextHourEdge = (ts: number) => {
  const d = new Date(ts);
  return ts + 3_600_000 - (d.getMinutes() * 60_000 + d.getSeconds() * 1000 + d.getMilliseconds());
};

function splitSession(s: Sitting, nextEdge: (ts: number) => number): { date: string; hour: number; ms: number }[] {
  const start = s.startTime;
  const end = clampSessionEnd(start, s.endTime);
  if (!(end > start)) return [];
  const wall = end - start;
  const target = Math.max(0, Math.min(Number.isFinite(s.netFocusMs) ? s.netFocusMs : 0, wall));
  const usePauses = (s.pauses?.length ?? 0) > 0 && Math.abs(wall - pauseOverlapMs(s.pauses, start, end) - target) < 1;
  const out: { date: string; hour: number; ms: number }[] = [];
  let cursor = start;
  while (cursor < end) {
    const stop = Math.min(end, nextEdge(cursor));
    const span = stop - cursor;
    const ms = usePauses ? Math.max(0, span - pauseOverlapMs(s.pauses, cursor, stop)) : target * (span / wall);
    const at = new Date(cursor);
    out.push({ date: localISODate(at), hour: at.getHours(), ms });
    cursor = stop;
  }
  return out;
}

/** The two hours of the day with the most focus, as the hour they begin (23 is 11 pm – 1 am), or null with none. */
export function bestHours(hourMs: number[]): number | null {
  let best: number | null = null;
  let bestMs = 0;
  for (let h = 0; h < 24; h++) {
    const ms = hourMs[h] + hourMs[(h + 1) % 24];
    // On a tie, the pair whose first hour is the fuller one: focus from 2 to 3 pm reads 2–4 pm, not 1–3 pm.
    if (ms > bestMs + 1 || (best !== null && ms > bestMs - 1 && hourMs[h] > hourMs[best] + 1)) { best = h; bestMs = ms; }
  }
  return best;
}

/** "2–4 pm", "11 am–1 pm": the two hours from `hour`. */
export function twoHoursLabel(hour: number): string {
  const end = (hour + 2) % 24;
  const half = (h: number) => (h < 12 ? 'am' : 'pm');
  const clock = (h: number) => h % 12 || 12;
  return half(hour) === half(end) ? `${clock(hour)}–${clock(end)} ${half(end)}` : `${clock(hour)} ${half(hour)}–${clock(end)} ${half(end)}`;
}

export interface GoalShare { id: string | null; title: string; ms: number; share: number; /** The part from study quick tasks (Extra focus). */ extraMs: number }
export interface MonthWeek { start: string; end: string; days: number; ms: number; targetMs: number; reached: boolean }

export interface PeriodStats {
  range: PeriodRange;
  totalMs: number;
  /** Focus per day of the period (future days 0). */
  byDay: { date: string; ms: number; atBar: boolean; future: boolean }[];
  daysAtBar: number;
  /** Days counted so far. */
  daysCounted: number;
  best: { date: string; ms: number } | null;
  sessions: number;
  /** Focus a day over the days counted, days without study included. */
  averageDayMs: number;
  /** The hour the best two hours begin, or null. */
  bestHour: number | null;
  finished: number;
  slots: { id: TimeSlotId; ms: number; share: number }[];
  topSlot: TimeSlotId | null;
  goals: GoalShare[];
  weeks: MonthWeek[];
}

/** The top-level goal a sitting counts toward, or null. */
export function rootGoalId(session: TaskSession, task: Task | undefined, goals: GoalNode[]): string | null {
  const nodeId = session.goalNodeId ?? task?.goalNodeId;
  if (nodeId) {
    for (const root of goals) if (root.id === nodeId || pathNodes(root, nodeId).length) return root.id;
  }
  const quickGoal = session.goalId ?? task?.goalId;
  if (quickGoal && findGoal(goals, quickGoal)) {
    for (const root of goals) if (root.id === quickGoal || pathNodes(root, quickGoal).length) return root.id;
  }
  return null;
}

export function periodStats(
  sessionHistory: Record<string, TaskSession[]>,
  tasks: Task[],
  goals: GoalNode[],
  range: PeriodRange,
  barHours: number,
  today: string,
): PeriodStats {
  const barMs = (Number.isFinite(barHours) && barHours > 0 ? barHours : 4) * 3_600_000;
  const inRange = new Set(range.days);
  const dayMs = new Map<string, number>();
  const slotMs = new Map<TimeSlotId, number>();
  const goalMs = new Map<string | null, number>();
  const extraMs = new Map<string | null, number>();
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const hourMs = new Array<number>(24).fill(0);
  let sessions = 0;

  for (const [taskId, list] of Object.entries(sessionHistory)) {
    for (const session of list) {
      if (!isCountableSession(session)) continue;
      let inside = 0;
      for (const slice of splitSessionByLocalDate(session)) {
        if (!inRange.has(slice.date) || slice.netFocusMs <= 0) continue;
        dayMs.set(slice.date, (dayMs.get(slice.date) ?? 0) + slice.netFocusMs);
        inside += slice.netFocusMs;
      }
      if (inside <= 0) continue;
      sessions++;
      const task = taskById.get(session.taskId ?? taskId);
      const goal = rootGoalId(session, task, goals);
      goalMs.set(goal, (goalMs.get(goal) ?? 0) + inside);
      if (goal && extraGoalId(session, task, goals) === goal) extraMs.set(goal, (extraMs.get(goal) ?? 0) + inside);
      for (const part of splitSession(session, nextHourEdge)) {
        if (!inRange.has(part.date)) continue;
        hourMs[part.hour] += part.ms;
        const slot = slotOf(part.hour);
        slotMs.set(slot, (slotMs.get(slot) ?? 0) + part.ms);
      }
    }
  }

  const byDay = range.days.map((date) => {
    const ms = dayMs.get(date) ?? 0;
    return { date, ms, atBar: ms >= barMs, future: date > today };
  });
  const totalMs = byDay.reduce((sum, d) => sum + d.ms, 0);
  const counted = byDay.filter((d) => !d.future);
  const daysAtBar = counted.filter((d) => d.atBar).length;

  const best = counted.reduce<PeriodStats['best']>((top, d) => (d.ms > 0 && (!top || d.ms > top.ms) ? { date: d.date, ms: d.ms } : top), null);

  const finishedIds = new Set<string>();
  for (const task of tasks) {
    for (const date of range.counted) {
      if (taskOccurrenceOnDate(task, date, today)?.completedOnDate) { finishedIds.add(task.id); break; }
    }
  }

  const slotTotal = [...slotMs.values()].reduce((a, b) => a + b, 0);
  const slots = TIME_SLOTS.map((slot) => {
    const ms = slotMs.get(slot.id) ?? 0;
    return { id: slot.id, ms, share: slotTotal > 0 ? ms / slotTotal : 0 };
  });
  const topSlot = slotTotal > 0 ? slots.reduce((a, b) => (b.ms > a.ms ? b : a)).id : null;

  const goalTotal = [...goalMs.values()].reduce((a, b) => a + b, 0);
  const goalsOut = [...goalMs.entries()]
    .map(([id, ms]) => ({ id, ms, title: id ? findGoal(goals, id)?.title ?? 'A deleted goal' : 'Not in a goal', share: goalTotal > 0 ? ms / goalTotal : 0, extraMs: extraMs.get(id) ?? 0 }))
    .sort((a, b) => Number(a.id === null) - Number(b.id === null) || b.ms - a.ms);

  const weeks: MonthWeek[] = [];
  if (range.kind === 'month') {
    let chunk: typeof byDay = [];
    const flush = () => {
      if (!chunk.length) return;
      const ms = chunk.reduce((s, d) => s + d.ms, 0);
      const targetMs = chunk.length * barMs;
      weeks.push({ start: chunk[0].date, end: chunk[chunk.length - 1].date, days: chunk.length, ms, targetMs, reached: ms >= targetMs });
      chunk = [];
    };
    for (const d of byDay) {
      if (chunk.length && new Date(d.date + 'T12:00:00').getDay() === 1) flush();
      chunk.push(d);
    }
    flush();
  }

  return {
    range,
    totalMs,
    byDay,
    daysAtBar,
    daysCounted: counted.length,
    best,
    sessions,
    averageDayMs: counted.length > 0 ? totalMs / counted.length : 0,
    bestHour: bestHours(hourMs),
    finished: finishedIds.size,
    slots,
    topSlot,
    goals: goalsOut,
    weeks,
  };
}

/**
 * How a period compares with the one before, naming the days compared, so it reads
 * plainly: "▲ 4h 03m more than 1 Nov", "than 16–18 Nov", "than October".
 */
export function comparisonLabel(nowMs: number, beforeMs: number, before: PeriodRange, format: (ms: number) => string): { text: string; trend: 'up' | 'down' | 'same' } {
  const name = periodName(before);
  const diff = nowMs - beforeMs;
  if (Math.abs(diff) < 60_000) return { text: `Same as ${name}`, trend: 'same' };
  return diff > 0
    ? { text: `▲ ${format(diff)} more than ${name}`, trend: 'up' }
    : { text: `▼ ${format(-diff)} less than ${name}`, trend: 'down' };
}

/** A period in words: a whole month by its name, otherwise its dates ("1 Nov", "16–22 Nov", "26 Oct – 1 Nov"). */
export function periodName(range: PeriodRange): string {
  const date = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, opts);
  if (range.kind === 'month' && range.days.length === spanDays(range.start, monthEnd(range.start))) return date(range.start, { month: 'long' });
  const first = date(range.start, { day: 'numeric', month: 'short' });
  if (range.start === range.end) return first;
  const last = date(range.end, { day: 'numeric', month: 'short' });
  if (range.start.slice(0, 7) !== range.end.slice(0, 7)) return `${first} – ${last}`;
  // Same month: "16–22 Nov" or "Nov 16–22", as the phone writes dates.
  const d1 = Number(range.start.slice(8));
  const d2 = Number(range.end.slice(8));
  return /^\d/.test(first) ? `${d1}–${last}` : `${first}–${d2}`;
}

/** Days between two dates, inclusive ("6 days in a row"). */
export const spanDays = (start: string, end: string) => daysBetweenLocalISO(start, end) + 1;

/** "3h 06m", "50m", "0m": hours and minutes, the way the review reads them. */
export function hm(ms: number): string {
  const minutes = Math.round(Math.max(0, ms) / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

/** The short form under a day of the month: "4:40", "3h", "50m". */
export function hmShort(ms: number): string {
  const minutes = Math.round(Math.max(0, ms) / 60_000);
  const m = minutes % 60;
  return minutes < 60 || !m ? hm(ms) : `${Math.floor(minutes / 60)}:${String(m).padStart(2, '0')}`;
}
