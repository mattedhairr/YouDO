import { describe, expect, it } from 'vitest';
import type { Task, TaskSession } from '../types';
import { dayTaskInfo } from './dayTasks';
import { dayMonth } from './periodLabels';

const TODAY = '2026-12-12';
const DAY = '2026-12-10';

function task(patch: Partial<Task> = {}): Task {
  return { id: 't', title: 'Map practice', description: '', priority: 'medium', targetDate: DAY, deadline: null, steps: ['Atlas pages', 'Mark the straits', 'Draw from memory'], progress: 3, createdAt: 0, order: 0, ...patch };
}
let n = 0;
/** A sitting of `minutes` on `day` at `hour`, finishing `steps`. */
function sitting(day: string, hour: number, minutes: number, steps: number[], patch: Partial<TaskSession> = {}): TaskSession {
  const startTime = new Date(`${day}T00:00:00`).getTime() + hour * 3_600_000;
  return { id: `s${n++}`, taskId: 't', startTime, endTime: startTime + minutes * 60_000, pausedDuration: 0, pauses: [], netFocusMs: minutes * 60_000, wallClockStart: '', wallClockEnd: '', completed: steps.length ? 'partial' : false, completedStepIndices: steps, ...patch };
}
const byHand = (day: string, steps: number[], completed: boolean | 'partial' = 'partial') => sitting(day, 21, 0, steps, { manual: true, completed });
const info = (t: Task, rows: TaskSession[] = [], date = DAY) => dayTaskInfo(t, date, TODAY, rows)!;
const texts = (t: Task, rows: TaskSession[] = [], date = DAY) => info(t, rows, date).facts.map((f) => f.text);

describe('a finished task on its day', () => {
  it('shows its focus and says it was done on the planned day', () => {
    const rows = [sitting(DAY, 9, 50, [0]), sitting(DAY, 20, 30, [1, 2], { completed: true })];
    const i = info(task(), rows);
    expect(i).toMatchObject({ state: 'done', value: '1h 20m', valueTone: 'focus', note: '' });
    expect(i.facts).toEqual([{ icon: 'day', text: 'Done on the planned day, in 2 sessions' }]);
    expect(i.steps.map((s) => [s.done, s.withoutTimer])).toEqual([[true, false], [true, false], [true, false]]);
  });

  it('marks only the steps ticked by hand when the rest was done in sessions', () => {
    const rows = [sitting(DAY, 9, 50, [0]), sitting(DAY, 20, 30, [1]), byHand(DAY, [2], true)];
    expect(info(task(), rows).steps.filter((s) => s.withoutTimer).map((s) => s.label)).toEqual(['Draw from memory']);
    expect(texts(task(), rows)).toEqual(['Done on the planned day, in 2 sessions']);
  });

  it('counts a step finished in a session as timed, even if it was ticked by hand before', () => {
    const rows = [byHand(DAY, [2]), sitting(DAY, 20, 30, [0, 1, 2], { completed: true })];
    expect(info(task(), rows).steps.some((s) => s.withoutTimer)).toBe(false);
  });

  it('says No timer when everything was ticked by hand, once and not per step', () => {
    const i = info(task(), [byHand(DAY, [0, 1, 2], true)]);
    expect(i).toMatchObject({ value: 'No timer', valueTone: 'quiet' });
    expect(i.facts.map((f) => f.text)).toEqual(['Done on the planned day', 'Marked done without the timer']);
    expect(i.steps.some((s) => s.withoutTimer)).toBe(false);
  });

  it('keeps the focus of a session that finished nothing before the task was ticked by hand', () => {
    const i = info(task({ steps: [], progress: 1 }), [sitting(DAY, 9, 40, []), byHand(DAY, [0], true)]);
    expect(i.value).toBe('40m');
    expect(i.facts.map((f) => f.text)).toEqual(['Done on the planned day, in 1 session', 'Marked done outside a session']);
  });

  it('claims no day for an old card with no record of when it was ticked', () => {
    expect(texts(task())).toEqual(['Marked done without the timer']);
    expect(info(task()).value).toBe('No timer');
  });

  it('says when it was done early', () => {
    const i = info(task(), [sitting('2026-12-09', 9, 70, [0, 1, 2], { completed: true })]);
    expect(i.value).toBe('Done early');
    expect(i.facts.map((f) => f.text)).toEqual([`Done early, on ${dayMonth('2026-12-09')}`, 'Focused 1h 10m on earlier days']);
  });

  it('ignores sessions from later days', () => {
    expect(info(task(), [sitting('2026-12-11', 9, 60, [0])]).value).toBe('No timer');
  });
});

describe('a task cleared from Backlog', () => {
  const cleared = task({ originalTargetDate: '2026-12-08', pastFailedNativeDates: ['2026-12-08'] });

  it('is Late on the day it was done, with how late', () => {
    const i = info(cleared, [sitting(DAY, 10, 115, [0, 1, 2], { completed: true })]);
    expect(i).toMatchObject({ state: 'done', value: '1h 55m', note: 'Late' });
    expect(i.facts).toEqual([{ icon: 'late', text: `Planned for ${dayMonth('2026-12-08')}, done 2 days late` }]);
  });

  it('counts a step finished in a session on an earlier day as timed', () => {
    const rows = [sitting('2026-12-08', 10, 60, [0, 1]), sitting(DAY, 10, 30, [2], { completed: true })];
    const i = info(cleared, rows);
    expect(i.steps.some((s) => s.withoutTimer)).toBe(false);
    expect(i.facts.map((f) => f.text)).toContain('Focused 1h on earlier days');
  });

  it('is Missed on the day it was planned for, and says it was done later', () => {
    const i = info(cleared, [], '2026-12-08');
    expect(i).toMatchObject({ state: 'missed', value: 'Missed', note: 'Done later', steps: [] });
    expect(i.facts.map((f) => f.text)).toEqual([`Done later, on ${dayMonth(DAY)}`]);
  });

  it('says 1 day late', () => {
    expect(texts(task({ originalTargetDate: '2026-12-09' }))[0]).toBe(`Planned for ${dayMonth('2026-12-09')}, done 1 day late`);
  });
});

describe('a missed task', () => {
  it('is waiting in Backlog until it is done', () => {
    const i = info(task({ progress: 0 }));
    expect(i).toMatchObject({ state: 'missed', value: 'Missed', valueTone: 'missed', note: '', steps: [] });
    expect(i.facts.map((f) => f.text)).toEqual(['Not done yet, waiting in Backlog']);
  });

  it('keeps the focus it got and the steps it finished', () => {
    const i = info(task({ progress: 1 }), [sitting(DAY, 9, 40, [0])]);
    expect(i.facts[0].text).toBe('Focused 40m that day, but not finished');
    expect(i.steps.map((s) => s.done)).toEqual([true, false, false]);
  });

  it('says when it was planned again', () => {
    const replanned = task({ progress: 0, targetDate: '2026-12-14', pastFailedNativeDates: [DAY] });
    expect(texts(replanned)).toEqual([`Planned again for ${dayMonth('2026-12-14')}`]);
    expect(texts({ ...replanned, targetDate: TODAY })).toEqual(['Planned again for today']);
  });

  it('a missed day of a repeating task is not in Backlog', () => {
    expect(texts(task({ progress: 0, targetDate: null, pastFailedNativeDates: [DAY] }))).toEqual(['Not done that day']);
  });
});

describe('a task still to do', () => {
  it('shows what it got so far today', () => {
    const i = info(task({ targetDate: TODAY, progress: 1 }), [sitting(TODAY, 9, 85, [0])], TODAY);
    expect(i).toMatchObject({ state: 'open', value: '1h 25m', note: '1 of 3 steps' });
    expect(i.facts.map((f) => f.text)).toEqual(['Focused 1h 25m so far, in 1 session']);
  });

  it('says so when it is not started, or still ahead', () => {
    expect(texts(task({ targetDate: TODAY, progress: 0 }), [], TODAY)).toEqual(['Not started yet']);
    expect(texts(task({ targetDate: '2026-12-15', progress: 0 }), [], '2026-12-15')).toEqual(['Planned for this day']);
  });

  it('remembers the day it was first planned for', () => {
    expect(texts(task({ targetDate: TODAY, progress: 0, pastFailedNativeDates: ['2026-12-08'] }), [], TODAY)).toEqual(['Not started yet', `First planned for ${dayMonth('2026-12-08')}`]);
  });

  it('uses a live Goals task’s own ticks, which can be out of order', () => {
    const i = dayTaskInfo(task({ targetDate: TODAY, progress: 1 }), TODAY, TODAY, [], [false, true, false])!;
    expect(i.steps.map((s) => s.done)).toEqual([false, true, false]);
  });
});

it('is nothing on a day the task has no part in', () => {
  expect(dayTaskInfo(task(), '2026-12-11', TODAY, [])).toBeNull();
});
