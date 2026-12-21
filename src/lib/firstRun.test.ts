import { describe, expect, it } from 'vitest';
import { firstRun } from './firstRun';

const base = { authLoading: false, userId: 'a', cloudCheckedFor: null, empty: true, startedEmpty: true };

describe('firstRun', () => {
  it('waits for the cloud before calling a signed-in account new', () => {
    expect(firstRun(base)).toBe('wait');
    expect(firstRun({ ...base, cloudCheckedFor: 'someone-else' })).toBe('wait');
    expect(firstRun({ ...base, authLoading: true, userId: null })).toBe('wait');
  });
  it('opens nothing once the account’s plan has arrived', () => {
    expect(firstRun({ ...base, empty: false })).toBe('skip');
    expect(firstRun({ ...base, empty: false, cloudCheckedFor: 'a' })).toBe('skip');
  });
  it('gives a truly new account the tour', () => {
    expect(firstRun({ ...base, cloudCheckedFor: 'a' })).toBe('tour');
  });
  it('gives the tour at once without an account', () => {
    expect(firstRun({ ...base, userId: null })).toBe('tour');
  });
  it('gives the guide to a device that already held a plan', () => {
    expect(firstRun({ ...base, empty: false, startedEmpty: false })).toBe('guide');
    expect(firstRun({ ...base, userId: null, empty: false, startedEmpty: false })).toBe('guide');
  });
});
