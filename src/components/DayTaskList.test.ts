import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { GoalNode, Task, TaskSession } from '../types';
import DaySessions from './DaySessions';
import DayTaskList, { FullPath } from './DayTaskList';

const node = (id: string, title: string, children: GoalNode[] = []): GoalNode => ({ id, title, kind: 'node', createdAt: 0, children });
const goals = [{ ...node('g', 'UPSC CSE 2027', [node('p', 'GS Paper I', [node('h', 'Modern History', [node('c', 'Chapter 4', [node('l', 'Lecture 12')])])])]), kind: 'goal' as const }];
const task = (patch: Partial<Task>): Task => ({ id: 't', title: 'Lecture 12', description: '', priority: 'medium', targetDate: '2026-12-10', deadline: null, steps: ['Watch'], progress: 1, createdAt: 0, order: 0, goalNodeId: 'l', ...patch });
const start = new Date(2026, 11, 10, 9).getTime();
const sitting: TaskSession = { id: 's', taskId: 't', startTime: start, endTime: start + 125 * 60_000, pausedDuration: 0, pauses: [], netFocusMs: 125 * 60_000, wallClockStart: '', wallClockEnd: '', completed: true, completedStepIndices: [0], goalNodeId: 'l' };
const noop = () => {};
const list = (tasks: Task[]) => renderToStaticMarkup(createElement(DayTaskList, { tasks, date: '2026-12-10', today: '2026-12-12', goals, sessionHistory: { t: [sitting] }, onJumpToGoal: noop }));

describe('a day’s tasks in Calendar', () => {
  it('has the goal and next layer in the chip, the rest of the path below, and the time once', () => {
    const html = list([task({})]);
    expect(html).toContain('Jump to this task in Goals');
    expect(html.indexOf('GS Paper I')).toBeLessThan(html.indexOf('Lecture 12</b>'));
    expect(html.indexOf('Lecture 12</b>')).toBeLessThan(html.indexOf('Modern History'));
    expect(html.match(/2h 05m/g)).toHaveLength(1);
  });

  it('says Missed once, and never Failed', () => {
    const html = list([task({ id: 'm', title: 'Lecture 13', progress: 0 })]);
    expect(html.match(/Missed/g)).toHaveLength(1);
    expect(html).not.toMatch(/failed/i);
  });

  it('puts missed tasks before finished ones', () => {
    const html = list([task({}), task({ id: 'm', title: 'Lecture 13', progress: 0 })]);
    expect(html.indexOf('Lecture 13</b>')).toBeLessThan(html.indexOf('Lecture 12</b>'));
  });

  it('gives a quick task its goal to jump to, and one without a goal no link', () => {
    expect(list([task({ id: 'q', goalNodeId: undefined, goalId: 'g' })])).toContain('⚡ Quick');
    const plain = list([task({ id: 'q', goalNodeId: undefined })]);
    expect(plain).toContain('Quick task');
    expect(plain).not.toContain('Jump to this task in Goals');
  });

  it('says Done later once when a quick task has no path to show', () => {
    const html = list([task({ id: 'q', goalNodeId: undefined, goalId: 'g', targetDate: '2026-12-12', originalTargetDate: '2026-12-10' })]);
    expect(html.match(/Done later/g)).toHaveLength(1);
  });

  it('never cuts an opened path', () => {
    const path = ['Geography', 'World geography and physical features', 'Regional mapping', 'West Asia and the Middle East', 'Seas, gulfs and straits'];
    const html = renderToStaticMarkup(createElement(FullPath, { path }));
    for (const name of path) expect(html).toContain(name);
  });
});

it('names the task of each session in Full stats', () => {
  const html = renderToStaticMarkup(createElement(DaySessions, { sessions: [sitting], date: '2026-12-10', tasks: [task({})], goals, onJumpToGoal: noop }));
  expect(html).toContain('Lecture 12');
  expect(html).not.toContain('Session 1');
});
