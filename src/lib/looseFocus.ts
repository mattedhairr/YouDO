/** What Calendar's "Not in a goal" time was: one row per task, with why it has no goal. */
import type { GoalNode, Task, TaskSession } from '../types';
import { rootGoalId, type PeriodRange } from './periodStats';
import { isCountableSession, splitSessionByLocalDate } from './sessionStats';

export interface LooseTask {
  /** The task's name; null when it is gone. */
  title: string | null;
  /** Its goal (or its place in one) was deleted; an old quick task (before v9.2) never had one; null when that can't be known. */
  why: 'deleted' | 'quick' | null;
  ms: number;
  /** The days it was studied on, in order. */
  days: string[];
}

/** Adds up with the review's "Not in a goal" row. Most focus first, lost names last. */
export function looseFocus(history: Record<string, TaskSession[]>, tasks: Task[], goals: GoalNode[], range: PeriodRange): LooseTask[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const inRange = new Set(range.days);
  const rows = new Map<string, { title: string | null; why: LooseTask['why']; at: number; ms: number; days: Set<string> }>();
  for (const [taskId, sessions] of Object.entries(history)) {
    for (const s of sessions) {
      const task = byId.get(s.taskId ?? taskId);
      if (!isCountableSession(s) || rootGoalId(s, task, goals) !== null) continue;
      const title = (task?.title ?? s.title)?.trim() || null;
      const hadGoal = Boolean(s.goalNodeId ?? task?.goalNodeId ?? s.goalId ?? task?.goalId);
      const why = hadGoal ? 'deleted' : title ? 'quick' : null;
      const key = `${why}:${title?.toLowerCase() ?? ''}`;
      for (const slice of splitSessionByLocalDate(s)) {
        if (!inRange.has(slice.date) || slice.netFocusMs <= 0) continue;
        const row = rows.get(key) ?? { title, why, at: 0, ms: 0, days: new Set<string>() };
        if (s.startTime >= row.at) { row.title = title; row.at = s.startTime; }
        row.ms += slice.netFocusMs;
        row.days.add(slice.date);
        rows.set(key, row);
      }
    }
  }
  return [...rows.values()]
    .sort((a, b) => Number(a.title === null) - Number(b.title === null) || b.ms - a.ms)
    .map(({ title, why, ms, days }) => ({ title, why, ms, days: [...days].sort() }));
}
