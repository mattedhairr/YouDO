import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import { taskOccurrenceOnDate, taskTimelineDates } from './taskTimeline';

function task(patch: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Revise topic',
    description: '',
    priority: 'medium',
    targetDate: '2026-08-20',
    deadline: null,
    steps: ['Watch', 'Notes'],
    progress: 2,
    createdAt: 1,
    order: 0,
    ...patch,
  };
}

describe('task Plan timeline', () => {
  it('keeps a normal process completion only on its scheduled date', () => {
    const item = task();
    expect(taskTimelineDates(item)).toEqual(['2026-08-20']);
    expect(taskOccurrenceOnDate(item, '2026-08-20', '2026-08-31')).toEqual({
      date: '2026-08-20',
      kind: 'scheduled',
      resolved: true,
      completedOnDate: true,
    });
  });

  it('fades both occurrences after backlog completion while preserving the original failure', () => {
    const item = task({
      targetDate: '2026-08-24',
      originalTargetDate: '2026-08-20',
      pastFailedNativeDates: ['2026-08-20'],
    });
    expect(taskOccurrenceOnDate(item, '2026-08-20', '2026-08-31')).toEqual({
      date: '2026-08-20',
      kind: 'failed',
      resolved: true,
      completedOnDate: false,
    });
    expect(taskOccurrenceOnDate(item, '2026-08-24', '2026-08-31')).toEqual({
      date: '2026-08-24',
      kind: 'backlog-completed',
      resolved: true,
      completedOnDate: true,
    });
  });

  it('keeps an unresolved failed task unfaded until it is completed later', () => {
    const item = task({ targetDate: '2026-08-20', progress: 1 });
    expect(taskOccurrenceOnDate(item, '2026-08-20', '2026-08-31')).toEqual({
      date: '2026-08-20',
      kind: 'failed',
      resolved: false,
      completedOnDate: false,
    });
  });

  it('preserves a failed occurrence when backlog is rescheduled as normal work', () => {
    const replanned = task({
      targetDate: '2026-09-02',
      progress: 1,
      pastFailedNativeDates: ['2026-08-20'],
    });

    expect(taskTimelineDates(replanned)).toEqual(['2026-09-02', '2026-08-20']);
    expect(taskOccurrenceOnDate(replanned, '2026-08-20', '2026-08-31')).toEqual({
      date: '2026-08-20',
      kind: 'failed',
      resolved: false,
      completedOnDate: false,
    });
    expect(taskOccurrenceOnDate(replanned, '2026-09-02', '2026-09-02')).toEqual({
      date: '2026-09-02',
      kind: 'scheduled',
      resolved: false,
      completedOnDate: false,
    });

    const completed = { ...replanned, progress: 2 };
    expect(taskOccurrenceOnDate(completed, '2026-08-20', '2026-09-02')).toMatchObject({
      kind: 'failed',
      resolved: true,
      completedOnDate: false,
    });
    expect(taskOccurrenceOnDate(completed, '2026-09-02', '2026-09-02')).toMatchObject({
      kind: 'scheduled',
      resolved: true,
      completedOnDate: true,
    });
  });

  it('preserves the original result of a five-task day after later backlog completion', () => {
    const originalDate = '2026-08-20';
    const completed = [0, 1, 2].map((index) => task({ id: `done-${index}` }));
    const missed = [0, 1].map((index) => task({ id: `missed-${index}`, progress: 1 }));
    const originalOccurrences = [...completed, ...missed]
      .map((item) => taskOccurrenceOnDate(item, originalDate, '2026-08-31'))
      .filter((item): item is NonNullable<typeof item> => item !== null);

    expect(originalOccurrences).toHaveLength(5);
    expect(originalOccurrences.filter((item) => item.completedOnDate)).toHaveLength(3);
    expect(originalOccurrences.filter((item) => item.kind === 'failed')).toHaveLength(2);

    const resolvedBacklog = task({
      id: 'missed-0',
      targetDate: '2026-08-24',
      originalTargetDate: originalDate,
      pastFailedNativeDates: [originalDate],
    });
    expect(taskOccurrenceOnDate(resolvedBacklog, originalDate, '2026-08-31')).toMatchObject({
      kind: 'failed',
      resolved: true,
      completedOnDate: false,
    });
    expect(taskOccurrenceOnDate(resolvedBacklog, '2026-08-24', '2026-08-31')).toMatchObject({
      kind: 'backlog-completed',
      resolved: true,
      completedOnDate: true,
    });
  });
});
