import { describe, expect, it } from 'vitest';
import { cleanPoster, posterDates, posterFileName, posterView, splitRank } from './poster';
import { normalizeExam } from './backup';

const goal = { title: 'UPSC CSE 2027', startDate: '2026-08-15', endDate: '2027-05-23', createdAt: 0 };
const stats = { ms: 412 * 3_600_000 + 20 * 60_000, days: 96 };
const streak = { days: 41, from: '2027-01-02', to: '2027-02-11', minBar: 4, maxBar: 4 };

describe('posterView', () => {
  it('says "I made it" with the hours, the account name and the dates', () => {
    const v = posterView(goal, stats, undefined, 'Itachi', streak);
    expect(v.eyebrow).toBe('UPSC CSE 2027');
    expect(v.heart).toEqual({ label: 'The result', big: 'I made it', under: '412 hours of focus', isRank: false });
    expect(v.name).toBe('Itachi');
    expect(v.detail).toBe('Aug 2026 – May 2027');
    expect(v.facts).toEqual([{ value: '412h', label: 'focused' }, { value: '96', label: 'days' }, { value: '41', label: 'day streak' }]);
    expect(v.streakLine).toBe('41-day streak: I studied 4h or more every day.');
    expect(v.quote).toBeNull();
  });

  it('puts the rank at the heart and uses the names typed for the poster', () => {
    const v = posterView({ ...goal, title: 'My big dream' }, stats, { rankOn: true, rank: 'AIR 318', name: ' Rohan  Verma ', examName: 'UPSC CSE 2027', line: 'Mornings were my best time.' }, 'Itachi');
    expect(v.eyebrow).toBe('I made it');
    expect(v.heart).toEqual({ label: 'All India Rank', big: '318', under: 'UPSC CSE 2027', isRank: true });
    expect(v.name).toBe('Rohan Verma');
    expect(v.detail).toBe('UPSC CSE 2027 · Aug 2026 – May 2027');
    expect(v.quote).toBe('Mornings were my best time.');
  });

  it('can hide the name and the hours; an empty rank falls back to "I made it"', () => {
    const v = posterView(goal, stats, { showName: false, showHours: false, rankOn: true, rank: '  ' }, 'Itachi', streak);
    expect(v.name).toBeNull();
    expect(v.heart).toMatchObject({ big: 'I made it', under: 'UPSC CSE 2027' });
    expect(v.facts.map((f) => f.label)).toEqual(['days', 'day streak']);
  });

  it('leaves out numbers it has none of', () => {
    expect(posterView(goal, { ms: 0, days: 0 }, undefined, null)).toMatchObject({ name: null, facts: [], streakLine: null, heart: { under: 'UPSC CSE 2027' } });
    expect(posterView(goal, stats, undefined, null, { ...streak, days: 1 }).facts.map((f) => f.label)).toEqual(['focused', 'days']);
  });
});

describe('poster helpers', () => {
  it('reads ranks as people type them', () => {
    expect(splitRank('AIR 318')).toEqual({ label: 'All India Rank', value: '318' });
    expect(splitRank('air-1204')).toEqual({ label: 'All India Rank', value: '1,204' });
    expect(splitRank('12045')).toEqual({ label: 'Rank', value: '12,045' });
    expect(splitRank('State rank 12')).toEqual({ label: 'State rank', value: '12' });
    expect(splitRank('Topper')).toEqual({ label: 'Rank', value: 'Topper' });
    expect(splitRank('')).toBeNull();
  });

  it('writes the dates', () => {
    expect(posterDates(goal)).toBe('Aug 2026 – May 2027');
    expect(posterDates({ endDate: '2027-05-23', createdAt: Date.UTC(2026, 9, 2) })).toBe('Oct 2026 – May 2027');
    expect(posterDates({ endDate: '2027-05-23', createdAt: 0 })).toBe('May 2027');
  });

  it('names the file the same way each time', () => {
    expect(posterFileName('UPSC CSE 2027')).toBe('YouDO-UPSC-CSE-2027.png');
    expect(posterFileName('NEET (UG) 2027!')).toBe('YouDO-NEET-UG-2027.png');
    expect(posterFileName('🎓')).toBe('YouDO-poster.png');
  });

  it('keeps only the choices it knows, in backups too', () => {
    expect(cleanPoster({ showName: false, name: 'Rohan', rank: 'AIR 318', line: 'x'.repeat(80), savedAt: 5, junk: 1 })).toEqual({ showName: false, name: 'Rohan', rank: 'AIR 318', line: 'x'.repeat(60), savedAt: 5 });
    expect(cleanPoster('nope')).toBeUndefined();
    expect(normalizeExam({ outcome: 'made', poster: { rankOn: true, rank: 'AIR 9' } })).toEqual({ outcome: 'made', poster: { rankOn: true, rank: 'AIR 9' } });
    expect(normalizeExam({ outcome: 'made', poster: 'junk' })).toEqual({ outcome: 'made' });
  });
});
