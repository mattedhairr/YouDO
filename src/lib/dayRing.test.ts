import { describe, expect, it } from 'vitest';
import type { TaskSession } from '../types';
import { arcAt, RING, ringArcs, ringPath, ringPoint, ringTimes, shortRange } from './dayRing';

const DAY = '2026-12-10';
const at = (h: number, m = 0, day = 10) => new Date(2026, 11, day, h, m).getTime();
const session = (id: string, startTime: number, endTime: number, pauses: [number, number][] = []): TaskSession => ({
  id, taskId: 't', startTime, endTime, pausedDuration: 0, pauses: pauses.map(([start, end]) => ({ start, end })), netFocusMs: endTime - startTime,
  wallClockStart: '', wallClockEnd: '', completed: false, completedStepIndices: [],
});

describe('the day as a ring', () => {
  it('puts each session at its own hours, earliest first', () => {
    const arcs = ringArcs([session('b', at(18), at(21)), session('a', at(6), at(12))], DAY);
    expect(arcs.map((a) => [a.id, a.from, a.to, a.start, a.end])).toEqual([['a', 0.25, 0.5, '6:00', '12:00'], ['b', 0.75, 0.875, '6:00', '9:00']]);
  });

  it('cuts out the pauses, so the colour adds up to the focus', () => {
    const [arc] = ringArcs([session('a', at(7), at(9, 20), [[at(8), at(8, 15)]])], DAY);
    const minutes = (paused: boolean) => arc.parts.filter((p) => p.paused === paused).reduce((sum, p) => sum + (p.to - p.from) * 1440, 0);
    expect(minutes(false)).toBeCloseTo(125);
    expect(minutes(true)).toBeCloseTo(15);
  });

  it('cuts a session at midnight, and gives only the time that belongs to the day', () => {
    const night = session('n', at(23), at(1, 0, 11));
    expect(ringArcs([night], DAY)[0]).toMatchObject({ to: 1, start: '11:00', end: null });
    expect(ringArcs([night], '2026-12-11')[0]).toMatchObject({ from: 0, start: null, end: '1:00' });
    expect(ringArcs([night], '2026-12-12')).toEqual([]);
    expect(ringArcs([session('m', at(23), at(0, 0, 11))], DAY)[0]).toMatchObject({ to: 1, end: '12:00' });
    expect(ringArcs([session('m', at(23), at(0, 0, 11))], '2026-12-11')).toEqual([]);
  });

  it('has midnight at the top, 6 am on the right and noon at the bottom', () => {
    const near = ([x, y]: [number, number]) => [Math.round(x - RING.cx), Math.round(y - RING.cy)].map((v) => v + 0);
    expect([0, 0.25, 0.5, 0.75].map((s) => near(ringPoint(s, 100)))).toEqual([[0, -100], [100, 0], [0, 100], [-100, 0]]);
  });

  it('draws the long way round only for more than half the day', () => {
    expect(ringPath(0, 0.4)).toContain(' 0 0 1 ');
    expect(ringPath(0, 0.6)).toContain(' 0 1 1 ');
    expect(ringPath(0, 1)).toContain(' 0 1 1 ');
  });
});

describe('the times round the ring', () => {
  const DAYFUL = [session('a', at(7), at(9, 20)), session('b', at(10, 30), at(12, 40)), session('c', at(16), at(16, 50)), session('d', at(20), at(20, 42))];

  it('gives every start and finish on an ordinary day', () => {
    expect(ringTimes(ringArcs(DAYFUL, DAY)).map((t) => t.text).sort()).toEqual(['10:30', '12:40', '4:00', '4:50', '7:00', '8:00', '8:42', '9:20']);
  });

  it('never lets two touch, leave the drawing or lie on the band', () => {
    const busy = Array.from({ length: 40 }, (_, i) => session(String(i), at(0, i * 35), at(0, i * 35 + 12 + (i % 5) * 4)));
    const times = ringTimes(ringArcs(busy, DAY));
    expect(times.length).toBeGreaterThan(12);
    times.forEach((a, i) => {
      const half = (a.text.length * 6.1) / 2;
      expect(a.x - half).toBeGreaterThanOrEqual(0);
      expect(a.x + half).toBeLessThanOrEqual(RING.width);
      expect(a.y).toBeGreaterThan(6);
      expect(a.y).toBeLessThan(RING.height - 4);
      for (const px of [a.x - half, a.x, a.x + half]) expect(Math.hypot(px - RING.cx, a.y - RING.cy)).toBeGreaterThan(RING.radius + RING.band / 2 + 4);
      for (const b of times.slice(i + 1)) expect(Math.abs(a.x - b.x) >= half + (b.text.length * 6.1) / 2 || Math.abs(a.y - b.y) >= 11).toBe(true);
    });
  });

  it('keeps the longer session’s times when two would touch', () => {
    const times = ringTimes(ringArcs([session('short', at(9, 25), at(9, 30)), session('long', at(7), at(9, 20))], DAY)).map((t) => t.text);
    expect(times).toContain('9:20');
    expect(times).not.toContain('9:25');
  });
});

describe('tapping the ring', () => {
  const arcs = ringArcs([session('a', at(7), at(9)), session('b', at(9, 10), at(9, 15)), session('late', at(23, 50), at(23, 58))], DAY);
  const tap = (h: number, m = 0, radius: number = RING.radius) => arcAt(arcs, ...ringPoint((h * 60 + m) / 1440, radius))?.id ?? null;

  it('opens the session under the finger', () => {
    expect([tap(8), tap(9, 12), tap(8, 0, RING.radius + 30)]).toEqual(['a', 'b', 'a']);
  });

  it('reaches a sliver from close by, also across midnight', () => {
    expect([tap(9, 25), tap(0, 5), tap(6, 45)]).toEqual(['b', 'late', 'a']);
  });

  it('does nothing in the middle or on empty hours', () => {
    expect([tap(8, 0, 20), tap(14), tap(8, 0, 190)]).toEqual([null, null, null]);
  });
});

it('says the half of the day once when it is the same', () => {
  expect([shortRange('8:00 PM – 8:42 PM'), shortRange('10:30 AM – 12:40 PM')]).toEqual(['8:00 – 8:42 pm', '10:30 am – 12:40 pm']);
});
