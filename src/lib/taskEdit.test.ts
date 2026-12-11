import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import { applyTaskEdit } from './taskEdit';

const task = (extra: Partial<Task> = {}): Task => ({
  id: 't', title: 'Polity PYQs', description: '', priority: 'medium', targetDate: '2026-11-20', deadline: null,
  steps: ['20 questions', 'Their analysis'], progress: 1, createdAt: 0, order: 0, goalId: 'g', ...extra,
});

describe('applyTaskEdit', () => {
  it('changes the fields and keeps the ticked steps', () => {
    const t = applyTaskEdit(task(), { title: 'Polity PYQs · set 2', steps: ['20 questions', 'Their analysis', 'Revise notes'] });
    expect(t.title).toBe('Polity PYQs · set 2');
    expect(t.steps).toHaveLength(3);
    expect(t.progress).toBe(1);
  });

  it('keeps progress within a shorter list', () => {
    expect(applyTaskEdit(task({ progress: 2 }), { steps: ['20 questions'] }).progress).toBe(1);
  });

  it('a task left with no steps is done only if it was done', () => {
    expect(applyTaskEdit(task({ progress: 1 }), { steps: [] }).progress).toBe(0);
    expect(applyTaskEdit(task({ progress: 2 }), { steps: [] }).progress).toBe(1);
  });

  it('turning Repeat off or clearing a reminder leaves no empty field', () => {
    const t = applyTaskEdit(task({ repeat: { every: 'daily' } }), { repeat: undefined });
    expect('repeat' in t).toBe(false);
    const r = applyTaskEdit(task({ kind: 'general', steps: [], progress: 0, remindAt: '18:30' }), { remindAt: undefined });
    expect('remindAt' in r).toBe(false);
  });
});
