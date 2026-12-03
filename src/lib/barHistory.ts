/**
 * The daily bar over time: its periods (for Settings and a finished exam goal)
 * and the longest streak over a span of days, counted as the app counts it: a
 * day qualifies when its focus reaches that day's bar. Days before the first
 * bar on record count with any focus, as they always did. Pure.
 */
import type { BarNote } from './focusTrends';
import { daysBetweenLocalISO, shiftLocalISO } from './dates';
import { MIN_COUNTABLE_MS } from './sessionStats';

export interface BarPeriod {
  from: string;
  /** The last day (inclusive). */
  to: string;
  days: number;
  /** null: before any bar on record, when any focus counted. */
  hours: number | null;
}

/** The bar on a day, or null before the first one on record. */
export function barOn(notes: BarNote[], date: string): number | null {
  let hours: number | null = null;
  for (const n of notes) {
    if (n.from <= date) hours = n.hours;
    else break;
  }
  return hours;
}

/** The bar's periods between two days (inclusive), oldest first. */
export function barPeriods(notes: BarNote[], start: string, end: string): BarPeriod[] {
  if (end < start) return [];
  const sorted = [...notes].sort((a, b) => a.from.localeCompare(b.from));
  const edges: { from: string; hours: number | null }[] = [{ from: start, hours: barOn(sorted, start) }];
  for (const n of sorted) if (n.from > start && n.from <= end) edges.push({ from: n.from, hours: n.hours });
  const out: BarPeriod[] = [];
  edges.forEach((e, i) => {
    const to = i + 1 < edges.length ? shiftLocalISO(edges[i + 1].from, -1) : end;
    const last = out[out.length - 1];
    if (last && last.hours === e.hours) {
      last.to = to;
      last.days = daysBetweenLocalISO(last.from, to) + 1;
    } else out.push({ from: e.from, to, days: daysBetweenLocalISO(e.from, to) + 1, hours: e.hours });
  });
  return out;
}

export interface BarStreak {
  days: number;
  from: string;
  to: string;
  /** The lowest and highest bar during it (null: some days had none, any focus counted). */
  minBar: number | null;
  maxBar: number | null;
}

/** The longest run of qualifying days between two days (inclusive). */
export function longestBarStreak(focusByDate: Map<string, number>, notes: BarNote[], start: string, end: string): BarStreak | null {
  const sorted = [...notes].sort((a, b) => a.from.localeCompare(b.from));
  let best: BarStreak | null = null;
  let run: BarStreak | null = null;
  let anyNull = false;
  for (let d = start; d <= end; d = shiftLocalISO(d, 1)) {
    const bar = barOn(sorted, d);
    const ok = (focusByDate.get(d) ?? 0) >= (bar === null ? MIN_COUNTABLE_MS : bar * 3_600_000);
    if (!ok) {
      run = null;
      continue;
    }
    if (!run) {
      run = { days: 0, from: d, to: d, minBar: bar, maxBar: bar };
      anyNull = bar === null;
    }
    run.days += 1;
    run.to = d;
    if (bar === null) anyNull = true;
    else {
      run.maxBar = Math.max(run.maxBar ?? bar, bar);
      run.minBar = anyNull ? null : Math.min(run.minBar ?? bar, bar);
    }
    if (!best || run.days > best.days) best = { ...run };
  }
  return best;
}

const h = (hours: number) => `${Number.isInteger(hours) ? hours : hours.toFixed(1)}h`;

/** "I studied 4h or more every day." What a streak meant, in words anyone understands. */
export function streakBody(s: Pick<BarStreak, 'minBar' | 'maxBar'>): string {
  if (s.maxBar === null) return 'I studied every day.';
  if (s.minBar === null) return `I studied every day, rising to ${h(s.maxBar)} or more.`;
  if (s.minBar === s.maxBar) return `I studied ${h(s.minBar)} or more every day.`;
  return `${h(s.minBar)} or more every day, rising to ${h(s.maxBar)}.`;
}

/** "41-day streak: I studied 4h or more every day." */
export const streakWords = (s: BarStreak): string => `${s.days}-day streak: ${streakBody(s)}`;

/** "4h", "2.5h", or "Any focus". */
export const barLabel = (hours: number | null) => (hours === null ? 'Any focus' : h(hours));
