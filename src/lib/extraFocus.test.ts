import { describe, expect, it } from 'vitest';
import type { GoalNode, Task, TaskSession } from '../types';
import { extraFocusLine, extraGoalId } from './extraFocus';
import { extraFocusPeriod, firstExtraDate } from './extraFocusPeriod';
import { backTo, periodRange, periodStats } from './periodStats';
import { sanitizeSession } from './sessionStats';

const at = (iso: string) => new Date(iso).getTime();
const sitting = (taskId: string, start: string, minutes: number, extra: Partial<TaskSession> = {}): TaskSession => ({
  id: `${taskId}-${start}`, taskId, startTime: at(start), endTime: at(start) + minutes * 60000, pausedDuration: 0, pauses: [],
  netFocusMs: minutes * 60000, wallClockStart: '', wallClockEnd: '', completed: false, completedStepIndices: [], ...extra,
});
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: id, description: '', priority: 'medium', targetDate: '2026-11-27', deadline: null, steps: [], progress: 0, createdAt: 0, order: 0, ...extra,
});
const goal = (id: string, children: GoalNode[] = []): GoalNode => ({ id, kind: 'goal', title: id, children, createdAt: 0 });
const MIN = 60000;

// 2026-11-27 is a Friday; its week starts Monday 23 Nov.
const today = '2026-11-27';
const goals = [goal('g1', [goal('n1')]), goal('g2')];
const tasks = [
  task('pyq~26', { goalId: 'g1', title: 'Polity PYQs' }), task('pyq~27', { goalId: 'g1', title: 'Polity PYQs' }),
  task('step', { goalNodeId: 'n1', goalId: 'g1' }), task('other', { goalId: 'g2' }),
];
const history = {
  'pyq~27': [sitting('pyq~27', '2026-11-27T09:00:00', 48)],
  'pyq~26': [sitting('pyq~26', '2026-11-26T09:00:00', 30), sitting('pyq~26', '2026-11-20T09:00:00', 60)],
  step: [sitting('step', '2026-11-27T11:00:00', 90, { goalNodeId: 'n1' })],
  other: [sitting('other', '2026-11-27T12:00:00', 20)],
  gone: [sitting('gone', '2026-11-25T08:00:00', 25, { goalId: 'g1', title: 'Map work' })],
  old: [sitting('old', '2026-11-24T08:00:00', 15, { goalId: 'g1' })],
};
const range = (kind: 'thisWeek' | 'thisMonth', back = 0) => periodRange(kind, today, back);

describe('the goal’s Extra focus line', () => {
  it('adds this week’s quick-task focus for that goal only', () => {
    expect(extraFocusLine('g1', history, tasks, goals, today)).toEqual({ weekMs: (48 + 30 + 25 + 15) * MIN, ever: true });
  });

  it('stays for a goal with only earlier Extra focus, and never shows without any', () => {
    expect(extraFocusLine('g1', history, tasks, goals, '2026-12-09')).toEqual({ weekMs: 0, ever: true });
    expect(extraFocusLine('g3', history, tasks, goals, today)).toEqual({ weekMs: 0, ever: false });
  });

  it('never counts planned sittings', () => {
    expect(extraGoalId(history.step[0], tasks[2], goals)).toBeNull();
  });
});

describe('the Extra focus page', () => {
  it('shows a repeating task as one row, with its days and when', () => {
    const week = extraFocusPeriod('g1', history, tasks, goals, range('thisWeek'), today);
    expect(week.tasks.map((t) => [t.title, t.days, t.ms / MIN])).toEqual([['Polity PYQs', 2, 78], ['Map work', 1, 25], [null, 1, 15]]);
    expect(week.tasks[0].parts.map((ms) => ms / MIN)).toEqual([0, 0, 0, 30, 48, 0, 0]);
    expect(week.buckets.map((b) => b.ms / MIN)).toEqual([0, 15, 25, 30, 48, 0, 0]);
    expect(week.buckets.map((b) => b.future)).toEqual([false, false, false, false, false, true, true]);
    expect([week.totalMs / MIN, week.goalMs / MIN]).toEqual([118, 208]);
  });

  it('groups a month by its weeks, with only the month’s own days', () => {
    const month = extraFocusPeriod('g1', history, tasks, goals, range('thisMonth'), today);
    expect(month.buckets.map((b) => `${b.start.slice(8)}-${b.end.slice(8)}`)).toEqual(['01-01', '02-08', '09-15', '16-22', '23-29', '30-30']);
    expect(month.buckets.map((b) => b.ms / MIN)).toEqual([0, 0, 0, 60, 118, 0]);
    expect(month.tasks[0]).toMatchObject({ title: 'Polity PYQs', days: 3, ms: 138 * MIN });
  });

  it('adds up with Calendar’s review, also over midnight', () => {
    const late = { ...history, 'pyq~26': [sitting('pyq~26', '2026-11-22T23:30:00', 60)] }; // Sunday into Monday
    for (const r of [range('thisWeek'), range('thisWeek', 1), range('thisMonth')]) {
      const share = periodStats(late, tasks, goals, r, 4, today).goals.find((g) => g.id === 'g1');
      const page = extraFocusPeriod('g1', late, tasks, goals, r, today);
      expect([share?.extraMs, share?.ms]).toEqual([page.totalMs, page.goalMs]);
      expect(page.buckets.reduce((s, b) => s + b.ms, 0)).toBe(page.totalMs);
    }
    expect(extraFocusLine('g1', late, tasks, goals, today).weekMs).toBe(extraFocusPeriod('g1', late, tasks, goals, range('thisWeek'), today).totalMs);
  });

  it('goes back as far as the first Extra focus', () => {
    expect(firstExtraDate('g1', history, tasks, goals)).toBe('2026-11-20');
    expect(firstExtraDate('g3', history, tasks, goals)).toBeNull();
    expect([backTo('week', '2026-11-20', today), backTo('month', '2026-11-20', today), backTo('week', today, today)]).toEqual([1, 0, 0]);
  });
});

it('a saved sitting keeps its quick task’s name', () => {
  expect(sanitizeSession(history.gone[0])).toMatchObject({ goalId: 'g1', title: 'Map work' });
  expect(sanitizeSession({ ...history.gone[0], title: 5 })?.title).toBeUndefined();
});
