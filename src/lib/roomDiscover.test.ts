import { describe, expect, it } from 'vitest';
import {
  activityLabel,
  discoverFacts,
  formatDayAverage,
  memberList,
  normalizeDiscoverRoom,
  normalizeQuietRoom,
  quietRoomNotice,
  splitDiscover,
  type DiscoverRoom,
} from './roomDiscover';

const H = 3_600_000;
const now = Date.parse('2026-12-11T12:00:00Z');
const room = (over: Partial<DiscoverRoom> = {}): DiscoverRoom => ({
  id: 'r1',
  name: 'Morning Larks',
  description: '🌅',
  bar_hours: 4,
  created_at: '2026-08-03T10:00:00Z',
  member_count: 3,
  member_limit: 4,
  faces: ['🦊', null, '🌻'],
  studying: 0,
  last_active_at: new Date(now - 3 * H).toISOString(),
  day_ms: [5 * H, 4 * H, 3 * H, 0, 4.5 * H, 4 * H, 1 * H],
  ...over,
});

describe('normalizeDiscoverRoom', () => {
  it('reads the server row and fills gaps', () => {
    const r = normalizeDiscoverRoom({ id: 'x', name: 'GATE', bar_hours: '3', member_count: '2', faces: ['🐼', '', 7], day_ms: ['3600000'], studying: '1' });
    expect(r).toMatchObject({ bar_hours: 3, member_count: 2, member_limit: 4, faces: ['🐼', null, null], studying: 1, last_active_at: null });
    expect(r?.day_ms).toEqual([0, 0, 0, 0, 0, 0, H]);
  });
  it('drops rows without an id or name', () => {
    expect(normalizeDiscoverRoom({ name: 'x' })).toBeNull();
    expect(normalizeDiscoverRoom(null)).toBeNull();
  });
});

describe('discoverFacts', () => {
  it('counts seats, the average and days at the bar', () => {
    const f = discoverFacts(room(), now);
    expect(f.seatsOpen).toBe(1);
    expect(f.seatsLabel).toBe('1 seat open');
    expect(formatDayAverage(f.avgDayMs)).toBe('3h 04m');
    expect(f.dayKept).toEqual([true, true, false, false, true, true, false]);
    expect(f.daysAtBar).toBe(4);
    expect(f.subtitle).toBe('Bar 4h · since Aug 2026');
    expect(f.quietLabel).toBe('Quiet for 0 days');
    expect(f.activity).toBe('recent');
  });
  it('without a bar, any focus keeps the day', () => {
    const f = discoverFacts(room({ bar_hours: null, member_count: 2, member_limit: 3 }), now);
    expect(f.daysAtBar).toBe(6);
    expect(f.subtitle).toBe('Open room · since Aug 2026');
    expect(discoverFacts(room({ last_active_at: new Date(now - 9.5 * 24 * H).toISOString() }), now).quietLabel).toBe('Quiet for 9 days');
    expect(discoverFacts(room({ last_active_at: null }), now).quietLabel).toBe('No study yet');
    expect(f.seatsLabel).toBe('1 seat open');
  });
});

describe('activityLabel', () => {
  it('says who is studying, or when someone last did', () => {
    expect(activityLabel({ studying: 2, last_active_at: null }, now)).toBe('2 studying now');
    expect(activityLabel({ studying: 0, last_active_at: new Date(now - 20 * 60_000).toISOString() }, now)).toBe('Active 20 min ago');
    expect(activityLabel({ studying: 0, last_active_at: new Date(now - 3 * H).toISOString() }, now)).toBe('Active 3 h ago');
    expect(activityLabel({ studying: 0, last_active_at: new Date(now - 30 * H).toISOString() }, now)).toBe('Active yesterday');
    expect(activityLabel({ studying: 0, last_active_at: new Date(now - 9 * 24 * H).toISOString() }, now)).toBe('Last active 9 days ago');
    expect(activityLabel({ studying: 0, last_active_at: null }, now)).toBe('No study yet');
  });
});

describe('splitDiscover', () => {
  it('puts studying rooms first and quiet ones apart', () => {
    const quiet = room({ id: 'q', last_active_at: new Date(now - 9 * 24 * H).toISOString() });
    const live = room({ id: 'l', studying: 1, last_active_at: new Date(now - 10 * 24 * H).toISOString() });
    const recent = room({ id: 'r' });
    const fresh = room({ id: 'n', last_active_at: null, created_at: new Date(now - H).toISOString() });
    const { active, quiet: q } = splitDiscover([quiet, recent, fresh, live], now);
    expect(active.map((r) => r.id)).toEqual(['l', 'r', 'n']);
    expect(q.map((r) => r.id)).toEqual(['q']);
  });
});

describe('quiet rooms', () => {
  it('reads the owner list and words the notice', () => {
    const q = normalizeQuietRoom({ id: 'q', name: 'Night Shift', quiet_days: 41, member_count: 1, usernames: ['kabir'], open: true });
    expect(q).toMatchObject({ quiet_days: 41, usernames: ['kabir'], open: true });
    expect(quietRoomNotice(q!)).toBe('Night Shift was closed after 41 days without use.');
  });
  it('lists members briefly', () => {
    expect(memberList(['kabir'])).toBe('@kabir');
    expect(memberList(['riya', 'sam'])).toBe('@riya and @sam');
    expect(memberList(['a', 'b', 'c'])).toBe('@a, @b and 1 more');
    expect(memberList([])).toBe('nobody');
  });
});

describe('formatDayAverage', () => {
  it('reads like the mock', () => {
    expect(formatDayAverage(4 * H + 20 * 60_000)).toBe('4h 20m');
    expect(formatDayAverage(45 * 60_000)).toBe('45m');
    expect(formatDayAverage(2 * H)).toBe('2h');
    expect(formatDayAverage(0)).toBe('0m');
  });
});
