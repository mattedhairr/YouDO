import type { Task } from '../types';

/** The fields Edit task can change on a quick task. */
export type TaskEdit = Partial<Pick<Task,
  'title' | 'description' | 'priority' | 'targetDate' | 'deadline' | 'steps' | 'repeat' | 'remindAt' | 'goalId'>>;

/**
 * A quick task after Edit task. Progress counts ticked steps from the top, so it is kept
 * within the new list; a task whose steps are all removed stays done only if it was done.
 */
export function applyTaskEdit(task: Task, edit: TaskEdit): Task {
  const next: Task = { ...task, ...edit };
  if (!next.repeat) delete next.repeat;
  if (!next.remindAt) delete next.remindAt;
  const oldTotal = Math.max(task.steps.length, 1);
  const steps = next.steps ?? [];
  next.progress = steps.length === 0
    ? (task.progress >= oldTotal ? 1 : 0)
    : Math.min(task.progress, steps.length);
  return next;
}
