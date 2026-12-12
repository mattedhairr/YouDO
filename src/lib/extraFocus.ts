/**
 * Extra focus: time spent on a goal through study quick tasks (cards linked to
 * the goal itself, not to a step of its tree). It is shown on the goal as time
 * only; it never changes the goal's progress. Its page (by week and month) is
 * extraFocusPeriod.ts.
 */
import type { GoalNode, Task, TaskSession } from '../types';
import { pathNodes } from './goalTree';
import { mondayOfLocalISO } from './paceBoard';
import { isCountableSession, splitSessionByLocalDate } from './sessionStats';

/** The goal a sitting counts toward as Extra focus, if any. */
function sittingGoal(session: TaskSession, task: Task | undefined): string | undefined {
  if (session.goalNodeId) return undefined;
  return session.goalId ?? (task && !task.goalNodeId ? task.goalId : undefined);
}

/** The top-level goal a sitting is Extra focus for, or null (a planned sitting, or no goal). */
export function extraGoalId(session: TaskSession, task: Task | undefined, goals: GoalNode[]): string | null {
  const id = sittingGoal(session, task);
  if (!id) return null;
  return goals.find((root) => root.id === id || pathNodes(root, id).length > 0)?.id ?? null;
}

/** The goal's one line: this week's Extra focus, and whether there was ever any (so its history stays in reach). */
export function extraFocusLine(goalId: string, history: Record<string, TaskSession[]>, tasks: Task[], goals: GoalNode[], today: string): { weekMs: number; ever: boolean } {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const weekStart = mondayOfLocalISO(today);
  let weekMs = 0;
  let ever = false;
  for (const [taskId, sessions] of Object.entries(history)) {
    for (const s of sessions) {
      if (!isCountableSession(s) || extraGoalId(s, byId.get(taskId), goals) !== goalId) continue;
      ever = true;
      for (const slice of splitSessionByLocalDate(s)) if (slice.date >= weekStart && slice.date <= today) weekMs += slice.netFocusMs;
    }
  }
  return { weekMs, ever };
}
