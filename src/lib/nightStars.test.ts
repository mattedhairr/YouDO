import { describe, expect, it } from 'vitest';
import { nightStars } from './nightStars';

const H = 3_600_000;

describe('night stars', () => {
  it('keeps the evening’s stars after midnight, until sunrise', () => {
    // 1 Dec, 00:30: 3h studied on 30 Nov, nothing yet today.
    expect(nightStars('2026-12-01', 0.5, 6.9, 0, 3 * H)).toEqual({ dateKey: '2026-11-30', focusMs: 3 * H });
  });

  it('adds focus done after midnight to the night’s stars', () => {
    expect(nightStars('2026-12-01', 1.5, 6.9, 0.75 * H, 3 * H)).toEqual({ dateKey: '2026-11-30', focusMs: 3.75 * H });
  });

  it('goes by the calendar day from sunrise', () => {
    expect(nightStars('2026-12-01', 6.9, 6.9, 0.75 * H, 3 * H)).toEqual({ dateKey: '2026-12-01', focusMs: 0.75 * H });
    expect(nightStars('2026-12-01', 21, 6.9, 2 * H, 3 * H)).toEqual({ dateKey: '2026-12-01', focusMs: 2 * H });
  });

  it('crosses a month and a year', () => {
    expect(nightStars('2027-01-01', 0.1, 7.2, 0, H).dateKey).toBe('2026-12-31');
  });

  it('falls back to the calendar day without a sunrise, and never goes negative', () => {
    expect(nightStars('2026-12-01', 0.5, NaN, H, 3 * H)).toEqual({ dateKey: '2026-12-01', focusMs: H });
    expect(nightStars('2026-12-01', 0.5, 6.9, -5, -5).focusMs).toBe(0);
  });
});
