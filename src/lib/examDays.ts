/**
 * The small, first-screen part of exam goals: which goals are finished (their
 * result told) and the line a goal row shows. The rest (cards, notifications,
 * stats) lives in exam.ts and loads only when an exam goal exists.
 */
import type { GoalNode, GoalExam, Task } from '../types';
import { isTaskComplete } from './goalTree';

const ISO = /^\d{4}-\d{2}-\d{2}/;

/** An exam goal whose result was told: it leaves Goals, Today, the countdown and widgets. */
export const examDone = (g: Pick<GoalNode, 'exam'>): boolean => Boolean(g.exam?.outcome);

/** Top-level goals still in play (a finished exam goal left out). */
export function openGoals(goals: GoalNode[]): GoalNode[] {
  return goals.some(examDone) ? goals.filter((g) => !examDone(g)) : goals;
}

/** Ids of every node under finished exam goals. */
function finishedIds(goals: GoalNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (n: GoalNode) => { ids.add(n.id); n.children.forEach(walk); };
  goals.filter(examDone).forEach(walk);
  return ids;
}

/** Open cards of a finished exam goal leave Today and Backlog; finished cards stay. */
export function hideFinishedCards(tasks: Task[], goals: GoalNode[]): Task[] {
  if (!goals.some(examDone)) return tasks;
  const ids = finishedIds(goals);
  return tasks.filter((t) => {
    const id = t.goalNodeId ?? t.goalId;
    return !id || !ids.has(id) || isTaskComplete(t);
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "23 May" for 2027-05-23. */
export function dayMonth(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''}`;
}

/** "Exam 23 May · Result 14 Jun" / "Exam 2 May · Result not known" / "Exam date not set". */
export function examLine(g: { endDate?: string; exam?: GoalExam }): string {
  const exam = g.endDate && ISO.test(g.endDate) ? `Exam ${dayMonth(g.endDate)}` : 'Exam date not set';
  const r = g.exam?.resultDate;
  return `${exam} · ${r && ISO.test(r) ? `Result ${dayMonth(r)}` : 'Result not known'}`;
}
