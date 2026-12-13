import { describe, expect, it } from 'vitest';
import type { GoalNode, Task, TaskSession } from '../types';
import { looseFocus } from './looseFocus';
import { periodRange, periodStats } from './periodStats';

const M = 60_000;
let n = 0;
const sitting = (start: string, minutes: number, extra: Partial<TaskSession> = {}): TaskSession => {
  const s = new Date(start).getTime();
  return { id: `s${n++}`, taskId: '', startTime: s, endTime: s + minutes * M, pausedDuration: 0, pauses: [], netFocusMs: minutes * M, wallClockStart: '', wallClockEnd: '', completed: true, completedStepIndices: [], ...extra };
};
const goals = [{ id: 'upsc', kind: 'goal', title: 'UPSC', children: [{ id: 'polity', kind: 'node', title: 'Polity', children: [] }] }] as unknown as GoalNode[];
const task = (id: string, title: string, extra: Partial<Task> = {}) => ({ id, title, description: '', priority: 'medium', targetDate: null, deadline: null, steps: [], progress: 0, createdAt: 0, order: 0, ...extra }) as Task;
const today = '2026-12-13';
const range = periodRange('thisMonth', today);

describe('Not in a goal', () => {
  const tasks = [task('in', 'Polity notes', { goalNodeId: 'polity' }), task('q', 'Newspaper notes'), task('gone', 'Chapter 3 questions', { goalNodeId: 'x' })];
  const history = {
    in: [sitting('2026-12-01T09:00:00', 60, { taskId: 'in', goalNodeId: 'polity' })],
    q: [sitting('2026-12-02T09:00:00', 35, { taskId: 'q' }), sitting('2026-11-02T09:00:00', 90, { taskId: 'q' })],
    gone: [sitting('2026-12-08T09:00:00', 25, { taskId: 'gone', goalNodeId: 'x' }), sitting('2026-12-11T09:00:00', 20, { taskId: 'gone', goalNodeId: 'x' })],
    lost1: [sitting('2026-12-03T09:00:00', 70, { taskId: 'lost1' })],
    lost2: [sitting('2026-12-03T12:00:00', 10, { taskId: 'lost2' })],
    extra: [sitting('2026-12-04T09:00:00', 15, { taskId: 'extra', goalId: 'old-goal', title: 'Map practice' })],
  };

  it('lists each task with its time, its days and why it has no goal', () => {
    expect(looseFocus(history, tasks, goals, range)).toEqual([
      { title: 'Chapter 3 questions', why: 'deleted', ms: 45 * M, days: ['2026-12-08', '2026-12-11'] },
      { title: 'Newspaper notes', why: 'quick', ms: 35 * M, days: ['2026-12-02'] },
      { title: 'Map practice', why: 'deleted', ms: 15 * M, days: ['2026-12-04'] },
      { title: null, why: null, ms: 80 * M, days: ['2026-12-03'] },
    ]);
  });

  it('adds up to the review’s row', () => {
    const row = periodStats(history, tasks, goals, range, 6, today).goals.find((g) => g.id === null);
    expect(looseFocus(history, tasks, goals, range).reduce((sum, t) => sum + t.ms, 0)).toBe(row?.ms);
  });
});
