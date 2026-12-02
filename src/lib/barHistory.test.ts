import { describe, expect, it } from 'vitest';
import { barOn, barPeriods, longestBarStreak, streakWords } from './barHistory';
import { applyStreakBarHours, barNotesOf, mergeStreakMeta, sanitizeStreakMeta, type StreakMeta } from './focusTrends';

const notes = [{ from: '2026-09-20', hours: 4 }, { from: '2026-11-29', hours: 5 }, { from: '2027-01-28', hours: 6 }];
const H = 3_600_000;

describe('bar periods', () => {
  it('knows the bar on a day', () => {
    expect(barOn(notes, '2026-09-19')).toBeNull();
    expect(barOn(notes, '2026-09-20')).toBe(4);
    expect(barOn(notes, '2027-05-23')).toBe(6);
  });

  it('splits a span into its bars, with "any focus" before the first', () => {
    expect(barPeriods(notes, '2026-08-15', '2027-05-23')).toEqual([
      { from: '2026-08-15', to: '2026-09-19', days: 36, hours: null },
      { from: '2026-09-20', to: '2026-11-28', days: 70, hours: 4 },
      { from: '2026-11-29', to: '2027-01-27', days: 60, hours: 5 },
      { from: '2027-01-28', to: '2027-05-23', days: 116, hours: 6 },
    ]);
    expect(barPeriods(notes, '2026-12-01', '2026-12-10')).toEqual([{ from: '2026-12-01', to: '2026-12-10', days: 10, hours: 5 }]);
    expect(barPeriods([{ from: '2026-01-01', hours: 3 }, { from: '2026-02-01', hours: 3 }], '2026-01-01', '2026-02-10')).toHaveLength(1);
  });
});

describe('longestBarStreak', () => {
  const days = (from: string, n: number, hours: number, map = new Map<string, number>()) => {
    const d = new Date(`${from}T12:00:00`);
    for (let i = 0; i < n; i++) {
      const iso = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i).toLocaleDateString('en-CA');
      map.set(iso, hours * H);
    }
    return map;
  };

  it('counts days that reached that day\'s bar', () => {
    const focus = days('2026-11-20', 15, 5); // 20 Nov – 4 Dec at 5h: the bar is 4h, then 5h from 29 Nov
    const s = longestBarStreak(focus, notes, '2026-08-15', '2027-05-23');
    expect(s).toEqual({ days: 15, from: '2026-11-20', to: '2026-12-04', minBar: 4, maxBar: 5 });
    expect(streakWords(s!)).toBe('15-day streak: 4h or more every day, rising to 5h.');
  });

  it('breaks on a day under the bar', () => {
    const focus = days('2027-02-01', 5, 6);
    focus.set('2027-02-03', 5 * H); // under the 6h bar
    expect(longestBarStreak(focus, notes, '2027-02-01', '2027-02-10')).toMatchObject({ days: 2, minBar: 6, maxBar: 6 });
    expect(streakWords({ days: 41, from: '', to: '', minBar: 4, maxBar: 4 })).toBe('41-day streak: I studied 4h or more every day.');
  });

  it('counts any focus before the first bar', () => {
    const focus = days('2026-09-10', 12, 0.1);
    expect(longestBarStreak(focus, notes, '2026-08-15', '2026-12-01')).toMatchObject({ days: 10, minBar: null, maxBar: null });
    expect(streakWords({ days: 21, from: '', to: '', minBar: null, maxBar: null })).toBe('21-day streak: I studied every day.');
    const mixed = days('2026-09-15', 10, 4);
    expect(streakWords(longestBarStreak(mixed, notes, '2026-09-01', '2026-10-01')!)).toBe('10-day streak: I studied every day, rising to 4h or more.');
    expect(longestBarStreak(new Map(), notes, '2026-09-01', '2026-10-01')).toBeNull();
  });
});

describe('bar history in the streak data', () => {
  const meta: StreakMeta = { bestStreak: 3, barHours: 4, barEffectiveFrom: '2026-09-20', revive: null, updatedAt: 1 };

  it('starts from the current bar and keeps each change', () => {
    expect(barNotesOf(meta)).toEqual([{ from: '2026-09-20', hours: 4 }]);
    const a = applyStreakBarHours(meta, 5, '2026-11-29');
    expect(a.barHistory).toEqual([{ from: '2026-09-20', hours: 4 }, { from: '2026-11-29', hours: 5 }]);
    const b = applyStreakBarHours(a, 6, '2026-11-29');
    expect(b.barHistory).toEqual([{ from: '2026-09-20', hours: 4 }, { from: '2026-11-29', hours: 6 }]);
    expect(applyStreakBarHours(b, 6, '2026-12-01').barHistory).toBe(b.barHistory);
  });

  it('survives backups and merges both devices', () => {
    const clean = sanitizeStreakMeta({ ...meta, barHistory: [{ from: '2026-11-29', hours: 5 }, { from: 'x', hours: 2 }, { from: '2026-09-20', hours: 99 }] }, '2026-12-01');
    expect(clean?.barHistory).toEqual([{ from: '2026-09-20', hours: 10 }, { from: '2026-11-29', hours: 5 }]);
    const local = { ...meta, updatedAt: 5, barHistory: [{ from: '2026-09-20', hours: 4 }, { from: '2026-11-29', hours: 5 }] };
    const remote = { ...meta, updatedAt: 9, barHistory: [{ from: '2026-09-20', hours: 4 }, { from: '2026-12-10', hours: 6 }] };
    expect(mergeStreakMeta(local, remote).barHistory).toEqual([{ from: '2026-09-20', hours: 4 }, { from: '2026-11-29', hours: 5 }, { from: '2026-12-10', hours: 6 }]);
  });
});
