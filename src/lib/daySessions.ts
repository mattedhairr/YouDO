/** Calendar: one session in detail, with its pauses (the whole day is in dayRing.ts). */
import type { GoalNode, Task, TaskSession } from '../types';
import { localISODate, nextLocalMidnight } from './dates';
import { formatDuration } from './format';
import { pathTitles } from './goalTree';
import { hm } from './periodStats';
import { sessionClockLabel, sessionClockRange } from './sessionClock';
import { sessionOverlapsLocalDate } from './sessionStats';

/** "2h 05m", "40m"; under a minute in seconds. */
export const focusLabel = (ms: number): string => (ms < 60_000 ? formatDuration(ms) : hm(ms));

const dayStart = (date: string) => new Date(date + 'T00:00:00').getTime();

/** A stretch of a session: studying or paused. */
export interface SessionPart {
  startMs: number;
  endMs: number;
  paused: boolean;
}

/** A session between two moments, cut where it was paused and started again. */
export function sessionParts(session: Pick<TaskSession, 'endTime' | 'pauses'>, start: number, end: number): SessionPart[] {
  const parts: SessionPart[] = [];
  let cursor = start;
  // A pause still open when the session ended runs to its end.
  const pauses = session.pauses
    .map((p) => ({ from: Math.max(start, p.start), to: Math.min(end, typeof p.end === 'number' && p.end >= p.start ? p.end : session.endTime) }))
    .filter((p) => p.to > p.from)
    .sort((a, b) => a.from - b.from);
  for (const pause of pauses) {
    const from = Math.max(cursor, pause.from);
    if (pause.to <= from) continue;
    if (from > cursor) parts.push({ startMs: cursor, endMs: from, paused: false });
    parts.push({ startMs: from, endMs: pause.to, paused: true });
    cursor = pause.to;
  }
  if (end > cursor) parts.push({ startMs: cursor, endMs: end, paused: false });
  return parts;
}

/** "8:42", for a place that already says morning or evening. */
export const shortClock = (ms: number): string => sessionClockLabel(ms).replace(/\s?[AP]M$/i, '');

export interface BarPart {
  /** Shares of the bar, 0 to 1 from its left. */
  from: number;
  to: number;
  paused: boolean;
  /** "15m", or nothing when it doesn't fit. */
  label: string;
}

/** The bar's narrowest likely width, in px: what fits here fits everywhere. */
const BAR_PX = 250;

/** One session as a bar: how long each part was, and the time of each change that fits under it. */
export function sessionBar(parts: SessionPart[]): { parts: BarPart[]; times: { at: number; text: string }[] } {
  if (parts.length === 0) return { parts: [], times: [] };
  const start = parts[0].startMs;
  const end = parts[parts.length - 1].endMs;
  const share = (ms: number) => (ms - start) / Math.max(1, end - start);
  const bar = parts.map((p) => {
    const label = focusLabel(p.endMs - p.startMs);
    const fits = (share(p.endMs) - share(p.startMs)) * BAR_PX >= label.length * 6.8 + 4;
    return { from: share(p.startMs), to: share(p.endMs), paused: p.paused, label: fits ? label : '' };
  });
  // Both ends always; the changes between them only where they don't touch.
  const width = (text: string) => text.length * 5.8;
  const first = shortClock(start);
  const last = shortClock(end);
  const right = BAR_PX - width(last) - 5;
  let taken = width(first) + 5;
  const times = [{ at: 0, text: first }];
  for (const p of parts.slice(1)) {
    const text = shortClock(p.startMs);
    const middle = share(p.startMs) * BAR_PX;
    if (middle - width(text) / 2 < taken || middle + width(text) / 2 > right) continue;
    taken = middle + width(text) / 2 + 5;
    times.push({ at: share(p.startMs), text });
  }
  return { parts: bar, times: [...times, { at: 1, text: last }] };
}

export interface SessionPauseRow {
  range: string;
  length: string;
}

export interface SessionDetail {
  title: string;
  /** Where the task lives, without the task itself. */
  path: string[];
  /** What the chip jumps to in Goals; null when that place is gone. */
  jumpId: string | null;
  quick: boolean;
  range: string;
  /** The session ran past midnight, and only this day's part is shown. */
  pastMidnight: boolean;
  focusMs: number;
  pausedMs: number;
  efficiency: number;
  /** When it was running and when it was paused. */
  parts: SessionPart[];
  pauses: SessionPauseRow[];
  /** Steps ticked when the session was stopped. */
  finishedSteps: string[];
  /** What to say instead when there are none to list. */
  outcome: string;
}

/** One session as it counts on `date`, or null when none of it falls on that day. */
export function sessionDetail(session: TaskSession, date: string, task: Task | undefined, goals: GoalNode[]): SessionDetail | null {
  const slice = sessionOverlapsLocalDate(session, date);
  if (!slice || (slice.durationMs <= 0 && slice.netFocusMs <= 0)) return null;
  const nodeId = session.goalNodeId ?? task?.goalNodeId;
  const goalId = nodeId ?? session.goalId ?? task?.goalId;
  let titles: string[] = [];
  if (goalId) for (const root of goals) if ((titles = pathTitles(root, goalId)).length) break;

  const midnight = dayStart(date);
  const start = Math.max(session.startTime, midnight);
  const end = Math.min(session.endTime, nextLocalMidnight(midnight));
  const parts = sessionParts(session, start, end);

  const indices = [...new Set(session.completedStepIndices ?? [])].sort((a, b) => a - b);
  const finishedSteps = task ? indices.filter((i) => i >= 0 && i < task.steps.length).map((i) => task.steps[i]) : [];
  const outcome = session.completed === true
    ? 'You finished the task in this session.'
    : indices.length > 0 ? `${indices.length} ${indices.length === 1 ? 'step' : 'steps'} finished in this session.` // its names are gone
      : task && task.steps.length > 0 ? 'No steps finished in this session.' : 'The task wasn’t finished in this session.';
  return {
    title: task?.title ?? session.title ?? (nodeId ? titles[titles.length - 1] : undefined) ?? 'Deleted task',
    path: nodeId ? titles.slice(0, -1) : titles,
    jumpId: titles.length ? goalId! : null,
    quick: !nodeId,
    range: sessionClockRange(session.startTime, session.endTime, session.wallClockStart, session.wallClockEnd),
    pastMidnight: localISODate(new Date(session.startTime)) !== localISODate(new Date(Math.max(session.startTime, session.endTime - 1))),
    focusMs: slice.netFocusMs,
    pausedMs: Math.max(0, slice.durationMs - slice.netFocusMs),
    efficiency: slice.durationMs > 0 ? Math.min(100, Math.round((slice.netFocusMs / slice.durationMs) * 100)) : 0,
    parts,
    pauses: parts.filter((p) => p.paused).map((p) => ({ range: sessionClockRange(p.startMs, p.endMs), length: focusLabel(p.endMs - p.startMs) })),
    finishedSteps,
    outcome,
  };
}
