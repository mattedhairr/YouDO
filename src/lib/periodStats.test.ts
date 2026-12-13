import { describe, expect, it } from 'vitest';
import type { GoalNode, Task, TaskSession } from '../types';
import { bestHours, comparable, comparisonLabel, firstSittingDate, hmShort, oldestBack, periodName, periodRange, periodStats, previousRange, splitSessionBySlot, twoHoursLabel } from './periodStats';
import { calendarFocusSummary } from './calendarSummary';

const H = 3_600_000;
const at = (iso: string) => new Date(iso).getTime();
let n = 0;
const sitting = (start: string, end: string, extra: Partial<TaskSession> = {}): TaskSession => {
  const s = at(start);
  const e = at(end);
  return { id: `s${n++}`, taskId: 't1', startTime: s, endTime: e, pausedDuration: 0, pauses: [], netFocusMs: e - s, wallClockStart: '', wallClockEnd: '', completed: true, completedStepIndices: [], ...extra };
};
const goal = (id: string, title: string, children: GoalNode[] = []): GoalNode => ({ id, kind: 'goal', title, children } as GoalNode);
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, title: id, description: '', priority: 'medium', targetDate: '2026-11-16', deadline: null, steps: [], progress: 0, createdAt: 0, order: 0, ...extra });

describe('periods', () => {
  // Wednesday 25 November 2026.
  const today = '2026-11-25';
  it('runs weeks Monday to Sunday', () => {
    expect(periodRange('thisWeek', today)).toMatchObject({ start: '2026-11-23', end: '2026-11-29', running: true });
    expect(periodRange('thisWeek', today).counted).toEqual(['2026-11-23', '2026-11-24', '2026-11-25']);
    expect(periodRange('lastWeek', today)).toMatchObject({ start: '2026-11-16', end: '2026-11-22', running: false });
    expect(periodRange('lastWeek', today, 1).start).toBe('2026-11-09');
    expect(periodRange('thisWeek', '2026-11-29').start).toBe('2026-11-23'); // a Sunday stays in its week
  });

  it('takes calendar months, also across a year', () => {
    expect(periodRange('lastMonth', today)).toMatchObject({ start: '2026-10-01', end: '2026-10-31' });
    expect(periodRange('thisMonth', today).days).toHaveLength(30);
    expect(periodRange('lastMonth', '2027-01-10')).toMatchObject({ start: '2026-12-01', end: '2026-12-31' });
    expect(periodRange('lastMonth', '2027-03-05').days).toHaveLength(28);
  });

  it('compares a running period with the same days of the one before', () => {
    const now = periodRange('thisWeek', today);
    expect(previousRange(now, today).days).toEqual(['2026-11-16', '2026-11-17', '2026-11-18']);
    expect(previousRange(periodRange('lastMonth', today), today)).toMatchObject({ start: '2026-09-01', end: '2026-09-30' });
  });
});

describe('a week of focus', () => {
  const today = '2026-11-25';
  const range = periodRange('lastWeek', today); // 16–22 Nov
  const goals = [goal('upsc', 'UPSC', [goal('polity', 'Polity')]), goal('soc', 'Sociology')];
  const history = {
    t1: [
      sitting('2026-11-16T09:00:00', '2026-11-16T12:00:00', { goalNodeId: 'polity' }), // Mon 3h, morning
      sitting('2026-11-19T18:00:00', '2026-11-19T20:00:00', { goalNodeId: 'polity' }), // Thu 2h, evening
      sitting('2026-11-22T23:00:00', '2026-11-23T01:00:00', { goalNodeId: 'polity' }), // Sun 1h + next Mon 1h
    ],
    t2: [sitting('2026-11-19T13:00:00', '2026-11-19T14:00:00', { taskId: 't2', goalId: 'soc' })], // quick task, 1h
    t3: [sitting('2026-11-18T10:00:00', '2026-11-18T10:00:10', { taskId: 't3' })], // 10 s: not counted
  };
  const stats = periodStats(history, [task('t1', { targetDate: '2026-11-19', progress: 1 })], goals, range, 2.5, today);

  it('adds up to the days Calendar shows, splitting a sitting at midnight', () => {
    expect(stats.totalMs).toBe(7 * H);
    for (const day of stats.byDay) {
      expect(day.ms).toBe(calendarFocusSummary(Object.values(history).flat(), day.date).netFocusMs);
    }
    expect(stats.byDay.find((d) => d.date === '2026-11-22')?.ms).toBe(1 * H);
  });

  it('counts days at the bar, the best day and the longest run', () => {
    expect(stats.daysAtBar).toBe(2); // Mon 3h, Thu 3h
    expect(stats.best).toEqual({ date: '2026-11-16', ms: 3 * H });
  });

  it('counts sittings (only their part inside the week) and finished tasks', () => {
    expect(stats.sessions).toBe(4);
    expect(stats.averageDayMs).toBe(H); // 7h over 7 days, the three without study included
    expect(stats.bestHour).toBe(9); // 9–11 am and 10 am–12 pm are equal; the earlier one
    expect(stats.finished).toBe(1);
  });

  it('splits focus by time of day and by top goal', () => {
    const slot = Object.fromEntries(stats.slots.map((s) => [s.id, s.ms]));
    expect(slot).toEqual({ morning: 3 * H, afternoon: 1 * H, evening: 2 * H, night: 1 * H });
    expect(stats.topSlot).toBe('morning');
    expect(stats.goals.map((g) => [g.title, g.ms])).toEqual([['UPSC', 6 * H], ['Sociology', 1 * H]]);
    expect(stats.goals[0].share).toBeCloseTo(6 / 7);
  });

  it('is empty for a quiet week', () => {
    const quiet = periodStats({}, [], goals, periodRange('lastWeek', '2026-12-30'), 2.5, '2026-12-30');
    expect(quiet).toMatchObject({ totalMs: 0, daysAtBar: 0, best: null, sessions: 0, topSlot: null, goals: [] });
  });
});

describe('a month', () => {
  it('splits into Monday weeks of the month’s own days, each with its own bar', () => {
    const range = periodRange('lastMonth', '2026-11-25'); // October: starts Thursday
    const history = { t1: [sitting('2026-10-02T09:00:00', '2026-10-02T20:00:00')] }; // 11h on Fri 2 Oct
    const stats = periodStats(history, [], [], range, 2.5, '2026-11-25');
    expect(stats.weeks.map((w) => [w.start, w.end, w.days])).toEqual([
      ['2026-10-01', '2026-10-04', 4],
      ['2026-10-05', '2026-10-11', 7],
      ['2026-10-12', '2026-10-18', 7],
      ['2026-10-19', '2026-10-25', 7],
      ['2026-10-26', '2026-10-31', 6],
    ]);
    expect(stats.weeks[0]).toMatchObject({ ms: 11 * H, targetMs: 10 * H, reached: true });
    expect(stats.weeks[1].reached).toBe(false);
  });

  it('leaves days still to come out of the counts', () => {
    const range = periodRange('thisMonth', '2026-11-25');
    const stats = periodStats({}, [], [], range, 2.5, '2026-11-25');
    expect(stats.daysCounted).toBe(25);
    expect(stats.byDay.filter((d) => d.future)).toHaveLength(5);
  });
});

describe('time slots and comparisons', () => {
  it('takes pauses out of the slot they fall in', () => {
    const s = sitting('2026-11-16T11:00:00', '2026-11-16T13:00:00', { pauses: [{ start: at('2026-11-16T12:00:00'), end: at('2026-11-16T12:30:00') }], netFocusMs: 1.5 * H });
    const parts = splitSessionBySlot(s);
    expect(parts.map((p) => [p.slot, p.ms])).toEqual([['morning', 1 * H], ['afternoon', 0.5 * H]]);
  });

  it('says how a period compares, naming the days compared', () => {
    const fmt = (ms: number) => `${ms / H}h`;
    const today = '2026-11-25';
    const lastWeek = previousRange(periodRange('lastWeek', today), today);
    expect(periodName(lastWeek)).toMatch(/^(9–15 Nov|Nov 9–15)$/);
    expect(comparisonLabel(5 * H, 3 * H, lastWeek, fmt)).toEqual({ text: `▲ 2h more than ${periodName(lastWeek)}`, trend: 'up' });
    const sameDays = previousRange(periodRange('thisWeek', today), today); // Mon–Wed last week
    expect(periodName(sameDays)).toMatch(/^(16–18 Nov|Nov 16–18)$/);
    expect(comparisonLabel(1 * H, 3 * H, sameDays, fmt).trend).toBe('down');
    const firstOfMonth = previousRange(periodRange('thisMonth', '2026-12-01'), '2026-12-01');
    expect(periodName(firstOfMonth)).toMatch(/^(1 Nov|Nov 1)$/);
    expect(comparisonLabel(2 * H, 2 * H, firstOfMonth, fmt).text).toBe(`Same as ${periodName(firstOfMonth)}`);
    expect(periodName(previousRange(periodRange('lastMonth', today), today))).toBe(new Date(2026, 8, 15).toLocaleDateString(undefined, { month: 'long' }));
    expect(periodName(periodRange('thisWeek', '2026-12-02'))).toMatch(/30 Nov – 6 Dec|Nov 30 – Dec 6/);
  });
});

describe('how far back the review goes', () => {
  it('stops at the week and month of the first sitting', () => {
    const history = { t1: [sitting('2026-09-30T09:00:00', '2026-09-30T10:00:00'), sitting('2026-11-20T09:00:00', '2026-11-20T10:00:00')] };
    expect(oldestBack(history, 'week', '2026-11-25')).toBe(8); // Mon 28 Sep
    expect(periodRange('thisWeek', '2026-11-25', 8).start).toBe('2026-09-28');
    expect(oldestBack(history, 'month', '2026-11-25')).toBe(2); // September
    expect(oldestBack({}, 'week', '2026-11-25')).toBe(0);
  });
});

describe('when a comparison is shown', () => {
  const history = { t1: [sitting('2026-09-02T09:00:00', '2026-09-02T10:00:00')] }; // Wed 2 Sep
  const first = firstSittingDate(history);
  const today = '2026-12-01';
  it('never for a running week or month', () => {
    const now = periodRange('thisWeek', today);
    expect(comparable(now, previousRange(now, today), first)).toBe(false);
    const month = periodRange('thisMonth', today);
    expect(comparable(month, previousRange(month, today), first)).toBe(false);
  });
  it('for a finished week, but not the first one in your history', () => {
    const last = periodRange('lastWeek', today);
    expect(comparable(last, previousRange(last, today), first)).toBe(true);
    const firstWeek = periodRange('thisWeek', today, 13); // 31 Aug – 6 Sep
    expect(firstWeek.start).toBe('2026-08-31');
    expect(comparable(firstWeek, previousRange(firstWeek, today), first)).toBe(false);
    expect(comparable(last, previousRange(last, today), firstSittingDate({}))).toBe(false);
  });
});

describe('the numbers at the bottom of the review', () => {
  const hours = (parts: Record<number, number>) => Array.from({ length: 24 }, (_, h) => (parts[h] ?? 0) * 60_000);

  it('finds the two hours with the most focus', () => {
    expect(bestHours(hours({}))).toBeNull();
    expect(bestHours(hours({ 9: 50, 14: 40, 15: 45 }))).toBe(14);
    expect(bestHours(hours({ 14: 30 }))).toBe(14); // not 1–3 pm
    expect(bestHours(hours({ 23: 40, 0: 50, 10: 60 }))).toBe(23); // across midnight
  });

  it('writes them as a clock does', () => {
    expect([14, 9, 10, 11, 22, 23, 0].map(twoHoursLabel)).toEqual(['2–4 pm', '9–11 am', '10 am–12 pm', '11 am–1 pm', '10 pm–12 am', '11 pm–1 am', '12–2 am']);
  });

  it('averages a running week over its days so far, and splits pauses out of the hours', () => {
    const s = sitting('2026-11-23T14:30:00', '2026-11-23T17:30:00', { netFocusMs: 2 * H, pauses: [{ start: at('2026-11-23T15:00:00'), end: at('2026-11-23T16:00:00') }] as TaskSession['pauses'] });
    const stats = periodStats({ t1: [s] }, [], [], periodRange('thisWeek', '2026-11-25'), 4, '2026-11-25');
    expect(stats.averageDayMs).toBe(2 * H / 3); // Mon, Tue, Wed
    expect(stats.bestHour).toBe(16);
  });

  it('shortens a time for a day of the month', () => {
    expect([0, 50, 59.6, 60, 180, 185, 280].map((m) => hmShort(m * 60_000))).toEqual(['0m', '50m', '1h', '1h', '3h', '3:05', '4:40']);
  });
});
