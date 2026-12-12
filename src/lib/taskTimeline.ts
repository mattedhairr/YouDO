import type { Task } from '../types';
import { todayISO } from './dates';
import { isTaskComplete } from './goalTree';

export type TaskOccurrenceKind = 'scheduled' | 'failed' | 'backlog-completed';

export interface TaskOccurrence {
  date: string;
  kind: TaskOccurrenceKind;
  /** Whether the card should use the completed/faded treatment in Plan. */
  resolved: boolean;
  /** Whether it counts as completed on this specific date for daily stats. */
  completedOnDate: boolean;
}

export function taskTimelineDates(task: Task): string[] {
  const dates = new Set<string>();
  if (task.targetDate) dates.add(task.targetDate);
  if (task.originalTargetDate) dates.add(task.originalTargetDate);
  task.pastFailedNativeDates?.forEach((date) => dates.add(date));
  return [...dates];
}

/** Interpret one task snapshot as a date-specific Plan occurrence. */
export function taskOccurrenceOnDate(
  task: Task,
  date: string,
  today = todayISO(),
): TaskOccurrence | null {
  const recordedFailure =
    task.originalTargetDate === date || task.pastFailedNativeDates?.includes(date) === true;
  if (recordedFailure) {
    return {
      date,
      kind: 'failed',
      resolved: isTaskComplete(task),
      completedOnDate: false,
    };
  }

  if (task.targetDate !== date) return null;

  if (task.originalTargetDate && task.originalTargetDate !== date) {
    if (!isTaskComplete(task)) return null;
    return { date, kind: 'backlog-completed', resolved: true, completedOnDate: true };
  }

  if (!isTaskComplete(task) && date < today) {
    return { date, kind: 'failed', resolved: false, completedOnDate: false };
  }

  const complete = isTaskComplete(task);
  return { date, kind: 'scheduled', resolved: complete, completedOnDate: complete };
}
