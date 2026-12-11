import { describe, expect, it } from 'vitest';
import { orderTodayTasks } from './todayOrder';

const task = (id: string, order: number, done = false) => ({ id, order, steps: ['a', 'b'], progress: done ? 2 : 0 });

describe('orderTodayTasks', () => {
  it('puts finished tasks after the open ones, each in the user order', () => {
    const { tasks, doneFrom } = orderTodayTasks([task('c', 3), task('a', 1, true), task('d', 4, true), task('b', 2)], null);
    expect(tasks.map((t) => t.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(doneFrom).toBe(2);
  });

  it('keeps the running task first', () => {
    const { tasks } = orderTodayTasks([task('a', 1), task('b', 2), task('c', 3, true)], 'b');
    expect(tasks.map((t) => t.id)).toEqual(['b', 'a', 'c']);
  });

  it('counts a task without steps as done once ticked', () => {
    const { tasks, doneFrom } = orderTodayTasks([{ id: 'x', order: 1, steps: [], progress: 1 }, { id: 'y', order: 2, steps: [], progress: 0 }], null);
    expect(tasks.map((t) => t.id)).toEqual(['y', 'x']);
    expect(doneFrom).toBe(1);
  });

  it('says where finished tasks start when all or none are done', () => {
    expect(orderTodayTasks([task('a', 1, true)], null).doneFrom).toBe(0);
    expect(orderTodayTasks([task('a', 1)], null).doneFrom).toBe(1);
  });
});
