import { beforeEach, describe, expect, it } from 'vitest';
import type { GoalNode } from '../types';
import { barLabel, guideFacts, hoursLabel, markTried, mondayOfISO, notTriedYet, readTried, searchGuide } from './guide';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
  });
});

const node = (id: string, title: string, children: GoalNode[] = [], extra: Partial<GoalNode> = {}): GoalNode =>
  ({ id, title, children, completed: false, createdAt: 0, ...extra }) as GoalNode;

const gate = node('g', 'GATE preparation', [
  node('s1', 'Maths', [node('c1', 'Calculus'), node('c2', 'Algebra')]),
  node('s2', 'Networks', [node('c3', 'Routing')]),
], { endDate: '2027-02-07', exam: {} });

const base = { today: '2026-12-03', byDate: new Map<string, number>(), streak: 0, barHours: 4, backlog: 0, reminders: 0, sittings: 0 };

describe('guide facts', () => {
  it('speaks about the nearest dated goal and its shape', () => {
    const facts = guideFacts({ ...base, goals: [node('x', 'Hobby'), gate] });
    expect(facts.countdown).toEqual({ title: 'GATE preparation', days: 66, end: '2027-02-07' });
    expect(facts.goal).toMatchObject({ id: 'g', subjects: 2, chapters: 3 });
    expect(facts.exam).toMatchObject({ id: 'g', end: '2027-02-07' });
  });

  it('leaves out a finished exam goal', () => {
    const done = { ...gate, exam: { outcome: 'made' as const } };
    const facts = guideFacts({ ...base, goals: [done] });
    expect(facts.countdown).toBeNull();
    expect(facts.goal).toBeNull();
    expect(facts.exam).toBeNull();
  });

  it('adds up this week from Monday, lights stars and says what is left of the bar', () => {
    const byDate = new Map([['2026-11-30', 3_600_000], ['2026-12-03', 2 * 3_600_000], ['2026-11-29', 9_000_000]]);
    const facts = guideFacts({ ...base, goals: [], byDate, barHours: 8 });
    expect(facts.weekMs).toBe(3 * 3_600_000);
    expect(facts.firstDay).toBe('2026-11-29');
    expect(facts.minutesPerStar).toBe(13.3);
    expect(facts.stars).toBe(9);
    expect(facts.barLeftMs).toBe(6 * 3_600_000);
  });

  it('finds Monday on any day', () => {
    expect(mondayOfISO('2026-12-03')).toBe('2026-11-30');
    expect(mondayOfISO('2026-11-30')).toBe('2026-11-30');
    expect(mondayOfISO('2026-12-06')).toBe('2026-11-30');
  });

  it('writes hours and bars plainly', () => {
    expect(hoursLabel(8_160_000)).toBe('2h 16m');
    expect(hoursLabel(2_700_000)).toBe('45m');
    expect(hoursLabel(7_200_000)).toBe('2h');
    expect(barLabel(4)).toBe('4h');
    expect(barLabel(4.5)).toBe('4½h');
    expect(barLabel(0.5)).toBe('½h');
  });
});

describe('not tried yet', () => {
  it('drops what was used here and what the data shows', () => {
    markTried('ambient');
    markTried('ambient');
    expect(readTried()).toEqual(['ambient']);
    expect(notTriedYet(readTried(), { exam: true, reminder: false, sound: true })).toEqual(['week', 'reminder', 'stories']);
  });

  it('ignores unknown or broken records', () => {
    store.set('youdo-guide-tried-v1', '["week","nope"]');
    expect(readTried()).toEqual(['week']);
    store.set('youdo-guide-tried-v1', '{');
    expect(readTried()).toEqual([]);
  });
});

describe('search', () => {
  const entries = [
    { topic: 'focus', step: 0, title: 'Start a session', text: 'Tap a card on Today.' },
    { topic: 'settings', step: 1, title: 'A focus sound', text: 'Rain, strings or your own session music.' },
    { topic: 'exam', step: 0, title: 'Your goal is an exam', text: 'Add the result date.' },
  ];
  it('matches the start of words, titles first', () => {
    expect(searchGuide('sess', entries).map((e) => e.title)).toEqual(['Start a session', 'A focus sound']);
    expect(searchGuide('exam result', entries).map((e) => e.topic)).toEqual(['exam']);
    expect(searchGuide('ession', entries)).toEqual([]);
    expect(searchGuide('  ', entries)).toEqual([]);
  });
});
