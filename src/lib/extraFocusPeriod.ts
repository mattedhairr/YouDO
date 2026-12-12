/**
 * The Extra focus page: one goal's study quick tasks over a week or a month,
 * one row per task (a repeating task's daily cards are one row), with when it
 * was done. Days split at midnight, as Calendar does, so it adds up with
 * Calendar's review.
 */
import type { GoalNode, Task, TaskSession } from '../types';
import { localISODate } from './dates';
import { extraGoalId } from './extraFocus';
import { rootGoalId, type PeriodRange } from './periodStats';
import { isCountableSession, splitSessionByLocalDate } from './sessionStats';

/** A bar: a day of the week, or a month's week (only that month's days). */
export interface ExtraBucket { start: string; end: string; ms: number; future: boolean }
export interface ExtraTask {
  /** The task's name; null when it was deleted before names were kept. */
  title: string | null;
  ms: number;
  days: number;
  /** Focus per bucket, in the buckets' order. */
  parts: number[];
}
export interface ExtraFocusPeriod {
  totalMs: number;
  /** All focus on the goal in the period, planned work included. */
  goalMs: number;
  buckets: ExtraBucket[];
  /** Most focus first. */
  tasks: ExtraTask[];
}

const isMonday = (iso: string) => new Date(iso + 'T12:00:00').getDay() === 1;

export function extraFocusPeriod(goalId: string, history: Record<string, TaskSession[]>, tasks: Task[], goals: GoalNode[], range: PeriodRange, today: string): ExtraFocusPeriod {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const buckets: ExtraBucket[] = [];
  const bucketOf = new Map<string, number>();
  for (const day of range.days) {
    if (range.kind === 'week' || !buckets.length || isMonday(day)) buckets.push({ start: day, end: day, ms: 0, future: day > today });
    const last = buckets[buckets.length - 1];
    last.end = day;
    bucketOf.set(day, buckets.length - 1);
  }
  const rows = new Map<string, { title: string | null; at: number; ms: number; days: Set<string>; parts: number[] }>();
  let totalMs = 0;
  let goalMs = 0;
  for (const [taskId, sessions] of Object.entries(history)) {
    const task = byId.get(taskId);
    for (const s of sessions) {
      if (!isCountableSession(s) || rootGoalId(s, task, goals) !== goalId) continue;
      const extra = extraGoalId(s, task, goals) === goalId;
      for (const slice of splitSessionByLocalDate(s)) {
        const bucket = bucketOf.get(slice.date);
        if (bucket === undefined || slice.netFocusMs <= 0) continue;
        goalMs += slice.netFocusMs;
        if (!extra) continue;
        totalMs += slice.netFocusMs;
        buckets[bucket].ms += slice.netFocusMs;
        const title = (task?.title ?? s.title)?.trim() || null;
        const key = title?.toLowerCase() ?? '';
        const row = rows.get(key) ?? { title, at: 0, ms: 0, days: new Set<string>(), parts: buckets.map(() => 0) };
        if (s.startTime >= row.at) { row.title = title; row.at = s.startTime; }
        row.ms += slice.netFocusMs;
        row.days.add(slice.date);
        row.parts[bucket] += slice.netFocusMs;
        rows.set(key, row);
      }
    }
  }
  return {
    totalMs,
    goalMs,
    buckets,
    tasks: [...rows.values()]
      .sort((a, b) => Number(a.title === null) - Number(b.title === null) || b.ms - a.ms)
      .map(({ title, ms, days, parts }) => ({ title, ms, days: days.size, parts })),
  };
}

/** The local date of the goal's first Extra focus, or null (how far back the page can go). */
export function firstExtraDate(goalId: string, history: Record<string, TaskSession[]>, tasks: Task[], goals: GoalNode[]): string | null {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  let first = Infinity;
  for (const [taskId, sessions] of Object.entries(history)) {
    for (const s of sessions) if (s.startTime < first && isCountableSession(s) && extraGoalId(s, byId.get(taskId), goals) === goalId) first = s.startTime;
  }
  return Number.isFinite(first) ? localISODate(new Date(first)) : null;
}
