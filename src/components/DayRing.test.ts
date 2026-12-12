import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TaskSession } from '../types';
import DayRing from './DayRing';

const at = (h: number, m = 0) => new Date(2026, 11, 10, h, m).getTime();
const session = (id: string, startTime: number, endTime: number, pauses: [number, number][] = []): TaskSession => ({
  id, taskId: 't', startTime, endTime, pausedDuration: 0, pauses: pauses.map(([start, end]) => ({ start, end })), netFocusMs: endTime - startTime,
  wallClockStart: '', wallClockEnd: '', completed: false, completedStepIndices: [],
});
const ring = (sessions: TaskSession[]) => renderToStaticMarkup(createElement(DayRing, { sessions, date: '2026-12-10', tasks: [], goals: [], total: '2h 05m', count: '1 session', bar: '6h is your daily bar' }));
const count = (html: string, name: string) => html.split(`class="${name}"`).length - 1;

describe('the day ring', () => {
  it('has 24 hours, the total in the middle and the times outside', () => {
    const html = ring([session('a', at(7), at(9, 20), [[at(8), at(8, 15)]])]);
    expect(count(html, 'cal-ring-hour')).toBe(24);
    expect([count(html, 'cal-ring-focus'), count(html, 'cal-ring-pause')]).toEqual([2, 1]);
    for (const text of ['2h 05m', '1 session', '7:00', '9:20', 'When you studied: 7:00 to 9:20']) expect(html).toContain(text);
  });

  it('explains the colours only when there was a pause', () => {
    expect(ring([session('a', at(7), at(9), [[at(8), at(8, 5)]])])).toContain('Pause');
    expect(ring([session('a', at(7), at(9))])).not.toContain('Pause');
  });

  it('keeps two sessions apart when one follows straight after the other', () => {
    expect(count(ring([session('a', at(7), at(8)), session('b', at(8, 1), at(9))]), 'cal-ring-gap')).toBe(1);
    expect(count(ring([session('a', at(7), at(8)), session('b', at(8, 30), at(9))]), 'cal-ring-gap')).toBe(0);
  });
});
