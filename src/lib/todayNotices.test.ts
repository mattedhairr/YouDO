import { describe, expect, it } from 'vitest';
import { noticeFolded } from './todayNotices';

describe('noticeFolded', () => {
  it('keeps a notice full when it is the only one', () => {
    expect(noticeFolded('exam', { exam: true })).toBe(false);
    expect(noticeFolded('email', { email: true })).toBe(false);
    expect(noticeFolded('streak', {})).toBe(false);
  });

  it('folds every notice under a more urgent one', () => {
    const all = { exam: true, email: true };
    expect(noticeFolded('exam', all)).toBe(false);
    expect(noticeFolded('email', all)).toBe(true);
    expect(noticeFolded('streak', all)).toBe(true);
  });

  it('lets the email card lead when there is no exam card', () => {
    expect(noticeFolded('email', { exam: false, email: true })).toBe(false);
    expect(noticeFolded('streak', { email: true })).toBe(true);
  });
});
