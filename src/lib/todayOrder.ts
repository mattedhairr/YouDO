import { isTaskComplete } from './goalTree';

type OrderedTask = { id: string; order: number; steps: string[]; progress: number };

/**
 * Today's list: the running task first, then what is still to do in the
 * user's own order, then what is finished (also in their order), so the next
 * task is always on top. `doneFrom` is where the finished ones start.
 */
export function orderTodayTasks<T extends OrderedTask>(tasks: T[], activeTaskId: string | null): { tasks: T[]; doneFrom: number } {
  const byOrder = [...tasks].sort((a, b) => a.order - b.order);
  const open = byOrder.filter((t) => !isTaskComplete(t));
  const done = byOrder.filter((t) => isTaskComplete(t));
  const active = activeTaskId ? open.findIndex((t) => t.id === activeTaskId) : -1;
  if (active > 0) open.unshift(...open.splice(active, 1));
  return { tasks: [...open, ...done], doneFrom: open.length };
}
