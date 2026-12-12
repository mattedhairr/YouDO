import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import RemindersGroup from './RemindersGroup';

const reminder = { id: 'r1', title: 'Return library books', description: '', priority: 'medium', targetDate: '2026-12-12', deadline: null, steps: [], progress: 0, createdAt: 0, order: 0, kind: 'general' } as Task;
const noop = () => {};
const html = (dimmed: boolean) => renderToStaticMarkup(createElement(RemindersGroup, { reminders: [reminder], today: '2026-12-12', dimmed, onTick: noop, onUntick: noop, onDelete: noop }));

describe('RemindersGroup during a focus session', () => {
  it('fades its cards like the other tasks, but they can still be ticked', () => {
    expect(html(true)).toContain('card-dimmed !pointer-events-auto');
    expect(html(false)).not.toContain('card-dimmed');
  });
});
