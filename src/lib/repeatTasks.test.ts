import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import { taskOccurrenceOnDate } from './taskTimeline';
import { isBacklogTask } from './goalTree';
import { repeatCardId, rollStudyRepeats, whenSummary } from './repeatTasks';

const card = (extra: Partial<Task> = {}): Task => ({
  id: 'csat', title: 'CSAT · 2 passages', description: '', priority: 'medium', targetDate: '2026-11-20', deadline: null,
  steps: ['Passage 1', 'Passage 2'], progress: 0, createdAt: 1, order: 5, goalId: 'g-upsc', repeat: { every: 'daily' }, ...extra,
});

describe('rollStudyRepeats', () => {
  it('leaves today and non-repeating cards alone', () => {
    const tasks = [card({ targetDate: '2026-11-21' }), card({ id: 'x', repeat: undefined, targetDate: '2026-11-19' })];
    expect(rollStudyRepeats(tasks, '2026-11-21', 9)).toBe(tasks);
  });

  it('keeps a done card on its day and makes a fresh one for today', () => {
    const out = rollStudyRepeats([card({ progress: 2 })], '2026-11-21', 9);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 'csat', targetDate: '2026-11-20', progress: 2, repeat: undefined });
    expect(out[1]).toMatchObject({ id: 'csat~2026-11-21', targetDate: '2026-11-21', progress: 0, repeat: { every: 'daily' }, goalId: 'g-upsc', createdAt: 9 });
    expect(taskOccurrenceOnDate(out[0], '2026-11-20', '2026-11-21')?.completedOnDate).toBe(true);
  });

  it('records a missed card as missed on its day, out of Backlog', () => {
    const out = rollStudyRepeats([card({ progress: 1, resumeNote: 'p2' })], '2026-11-21', 9);
    expect(out[0]).toMatchObject({ targetDate: null, pastFailedNativeDates: ['2026-11-20'], repeat: undefined, resumeNote: undefined, progress: 1 });
    expect(isBacklogTask(out[0], '2026-11-21')).toBe(false);
    expect(taskOccurrenceOnDate(out[0], '2026-11-20', '2026-11-21')).toMatchObject({ kind: 'failed', resolved: false });
    expect(out[1]).toMatchObject({ id: 'csat~2026-11-21', progress: 0, pastFailedNativeDates: undefined, resumeNote: 'p2' });
  });

  it('starts the next card fresh after a finished one', () => {
    const out = rollStudyRepeats([card({ progress: 2, resumeNote: 'p2' })], '2026-11-21', 9);
    expect(out[1].resumeNote).toBeUndefined();
  });

  it('jumps to the next chosen day after days away', () => {
    // 2026-11-20 is a Friday; Mon/Wed from Saturday the 21st → Monday the 23rd.
    const out = rollStudyRepeats([card({ repeat: { every: 'days', days: [1, 3] } })], '2026-11-21', 9);
    expect(out[1]).toMatchObject({ id: 'csat~2026-11-23', targetDate: '2026-11-23' });
    expect(rollStudyRepeats([card()], '2026-11-25', 9)[1].targetDate).toBe('2026-11-25');
  });

  it('makes the same next card on every device, and never twice', () => {
    const once = rollStudyRepeats([card()], '2026-11-21', 9);
    const fromSync = [card(), { ...once[1] }];
    const again = rollStudyRepeats(fromSync, '2026-11-21', 10);
    expect(again.map((t) => t.id)).toEqual(['csat', 'csat~2026-11-21']);
    expect(repeatCardId({ id: 'csat~2026-11-21' }, '2026-11-22')).toBe('csat~2026-11-22');
  });

  it('waits for a card with a running session', () => {
    const tasks = [card()];
    expect(rollStudyRepeats(tasks, '2026-11-21', 9, 'csat')).toBe(tasks);
  });

  it('never touches reminders', () => {
    const tasks = [card({ kind: 'general' })];
    expect(rollStudyRepeats(tasks, '2026-11-21', 9)).toBe(tasks);
  });
});

describe('whenSummary', () => {
  const today = '2026-11-20';
  it('says it in words', () => {
    expect(whenSummary(today, today)).toBe('Today');
    expect(whenSummary('2026-11-21', today)).toBe('Tomorrow');
    expect(whenSummary('2026-11-28', today, undefined, '18:30')).toBe('Sat 28 Nov · 6:30 pm');
    expect(whenSummary(today, today, { every: 'daily' }, '18:30')).toBe('Every day from today · 6:30 pm');
    expect(whenSummary('2026-11-21', today, { every: 'days', days: [1, 3, 5] })).toBe('Mon Wed Fri from tomorrow');
    expect(whenSummary(today, today, { every: 'days', days: [1, 2, 3, 4, 5] })).toBe('Weekdays from today');
  });
});
