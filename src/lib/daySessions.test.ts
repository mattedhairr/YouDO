import { describe, expect, it } from 'vitest';
import type { GoalNode, Task, TaskSession } from '../types';
import { focusLabel, sessionBar, sessionDetail, sessionParts } from './daySessions';

const DAY = '2026-12-10';
const at = (h: number, m = 0, day = 10) => new Date(2026, 11, day, h, m).getTime();
const node = (id: string, title: string, children: GoalNode[] = []): GoalNode => ({ id, title, kind: 'node', createdAt: 0, children });
const goals = [{ ...node('g', 'UPSC CSE 2027', [node('p', 'GS Paper I', [node('m', 'Map practice')])]), kind: 'goal' as const }];
const task: Task = { id: 't', title: 'Map practice', description: '', priority: 'medium', targetDate: DAY, deadline: null, steps: ['Atlas pages', 'Mark the straits'], progress: 1, createdAt: 0, order: 0, goalNodeId: 'm' };
const session = (patch: Partial<TaskSession> = {}): TaskSession => ({
  id: 's', taskId: 't', startTime: at(20), endTime: at(20, 42), pausedDuration: 12 * 60_000, pauses: [{ start: at(20, 15), end: at(20, 22) }, { start: at(20, 29), end: at(20, 34) }] as TaskSession['pauses'],
  netFocusMs: 30 * 60_000, wallClockStart: '', wallClockEnd: '', completed: 'partial', completedStepIndices: [1], goalNodeId: 'm', ...patch,
});

describe('one session in detail', () => {
  it('adds up and says where it belongs', () => {
    const d = sessionDetail(session(), DAY, task, goals)!;
    expect(d).toMatchObject({ title: 'Map practice', path: ['UPSC CSE 2027', 'GS Paper I'], jumpId: 'm', quick: false, focusMs: 30 * 60_000, pausedMs: 12 * 60_000, efficiency: 71, pastMidnight: false, range: '8:00 PM – 8:42 PM', finishedSteps: ['Mark the straits'] });
    expect(d.pauses).toEqual([{ range: '8:15 PM – 8:22 PM', length: '7m' }, { range: '8:29 PM – 8:34 PM', length: '5m' }]);
    expect(d.parts.map((p) => [p.paused, (p.endMs - p.startMs) / 60_000])).toEqual([[false, 15], [true, 7], [false, 7], [true, 5], [false, 8]]);
  });

  it('a pause still open runs to the session’s end', () => {
    const d = sessionDetail(session({ startTime: at(21, 54), endTime: at(23, 59), pauses: [{ start: at(22, 10), end: at(22, 25) }, { start: at(23, 48) }] as TaskSession['pauses'] }), DAY, task, goals)!;
    expect(d.pauses.map((p) => p.range)).toEqual(['10:10 PM – 10:25 PM', '11:48 PM – 11:59 PM']);
  });

  it('shows only this day’s part of a session that ran past midnight', () => {
    const night = session({ startTime: at(23), endTime: at(1, 0, 11), netFocusMs: 110 * 60_000, pauses: [{ start: at(0, 10, 11), end: at(0, 20, 11) }] as TaskSession['pauses'] });
    const first = sessionDetail(night, DAY, task, goals)!;
    const second = sessionDetail(night, '2026-12-11', task, goals)!;
    expect(first).toMatchObject({ pastMidnight: true, pauses: [], focusMs: 60 * 60_000, efficiency: 100 });
    expect(second).toMatchObject({ pastMidnight: true, focusMs: 50 * 60_000, pausedMs: 10 * 60_000 });
    expect([first.parts[0].startMs, first.parts[0].endMs]).toEqual([at(23), at(0, 0, 11)]);
    expect([second.parts[0].startMs, second.parts[2].endMs]).toEqual([at(0, 0, 11), at(1, 0, 11)]);
    expect(second.pauses).toHaveLength(1);
    expect(sessionDetail(night, '2026-12-12', task, goals)).toBeNull();
  });

  it('a session that ended exactly at midnight did not run past it', () => {
    expect(sessionDetail(session({ startTime: at(23), endTime: at(0, 0, 11), netFocusMs: 60 * 60_000, pauses: [] }), DAY, task, goals)!.pastMidnight).toBe(false);
  });

  it('says what happened when there are no steps to list', () => {
    const outcome = (patch: Partial<TaskSession>, t: Task | undefined = task) => sessionDetail(session(patch), DAY, t, goals)!.outcome;
    expect(outcome({ completed: false, completedStepIndices: [] })).toBe('No steps finished in this session.');
    expect(outcome({ completed: true, completedStepIndices: [] }, { ...task, steps: [] })).toBe('You finished the task in this session.');
    expect(outcome({ completed: false, completedStepIndices: [] }, { ...task, steps: [] })).toBe('The task wasn’t finished in this session.');
    expect(sessionDetail(session(), DAY, undefined, goals)!.outcome).toBe('1 step finished in this session.');
  });

  it('keeps its name once the card is deleted', () => {
    expect(sessionDetail(session(), DAY, undefined, goals)!.title).toBe('Map practice');
    const quick = sessionDetail(session({ goalNodeId: undefined, goalId: 'g', title: 'Newspaper notes' }), DAY, undefined, goals)!;
    expect(quick).toMatchObject({ title: 'Newspaper notes', quick: true, path: ['UPSC CSE 2027'], jumpId: 'g' });
    expect(sessionDetail(session({ goalNodeId: undefined }), DAY, undefined, goals)).toMatchObject({ title: 'Deleted task', path: [], jumpId: null });
  });

  it('has nothing to jump to when its place in Goals is gone', () => {
    expect(sessionDetail(session({ goalNodeId: 'gone' }), DAY, { ...task, goalNodeId: 'gone' }, goals)).toMatchObject({ path: [], jumpId: null, title: 'Map practice' });
  });
});

describe('one session as a bar', () => {
  const bar = (patch: Partial<TaskSession> = {}) => { const s = session(patch); return sessionBar(sessionParts(s, s.startTime, s.endTime)); };

  it('says how long each part was and when each began', () => {
    expect(bar().parts.map((p) => [p.label, p.paused])).toEqual([['15m', false], ['7m', true], ['7m', false], ['5m', true], ['8m', false]]);
    expect(bar().times.map((t) => t.text)).toEqual(['8:00', '8:15', '8:22', '8:29', '8:34', '8:42']);
    expect(bar().times[1].at).toBeCloseTo(15 / 42);
  });

  it('is one part without pauses', () => {
    expect(bar({ pauses: [] })).toEqual({ parts: [{ from: 0, to: 1, paused: false, label: '42m' }], times: [{ at: 0, text: '8:00' }, { at: 1, text: '8:42' }] });
  });

  it('leaves out what would not fit, never the two ends', () => {
    const long = bar({ startTime: at(14), endTime: at(17, 5), pauses: [{ start: at(14, 28), end: at(14, 30) }, { start: at(17, 2), end: at(17, 4) }] as TaskSession['pauses'] });
    expect(long.parts.map((p) => p.label)).toEqual(['28m', '', '2h 32m', '', '']);
    expect(long.times.map((t) => t.text)).toEqual(['2:00', '2:30', '5:05']);
  });

  it('joins pauses that overlap', () => {
    const s = session({ pauses: [{ start: at(20, 10), end: at(20, 20) }, { start: at(20, 12), end: at(20, 15) }, { start: at(20, 18), end: at(20, 25) }] as TaskSession['pauses'] });
    expect(sessionParts(s, s.startTime, s.endTime).filter((p) => !p.paused).map((p) => (p.endMs - p.startMs) / 60_000)).toEqual([10, 17]);
  });
});

it('writes a focus time shortly', () => {
  expect([focusLabel(125 * 60_000), focusLabel(40 * 60_000), focusLabel(20_000)]).toEqual(['2h 05m', '40m', '20s']);
});
