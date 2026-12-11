/**
 * Discover: what someone sees about an open room before asking to join
 * (room averages only, never names), and the owner's quiet rooms.
 * Server: supabase/room_discover.sql (discover_rooms, owner_quiet_rooms).
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A room with no study for this long sits under "Quiet lately". */
export const QUIET_AFTER_MS = 3 * DAY;

export interface DiscoverRoom {
  id: string;
  name: string;
  description: string;
  bar_hours: number | null;
  created_at: string;
  member_count: number;
  member_limit: number;
  /** Members' pictures (emoji or photo address), the room admin first; null without one. */
  faces: (string | null)[];
  studying: number;
  last_active_at: string | null;
  /** Focus per member on each of the last 7 days, oldest first, in ms. */
  day_ms: number[];
}

const num = (value: unknown, fallback = 0): number => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
};

/** Reads one room from the server, tolerating missing or odd fields. */
export function normalizeDiscoverRoom(raw: unknown): DiscoverRoom | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  const days = Array.isArray(r.day_ms) ? r.day_ms.map((d) => Math.max(0, num(d))) : [];
  while (days.length < 7) days.unshift(0);
  const bar = r.bar_hours == null ? null : num(r.bar_hours, 0);
  return {
    id: r.id,
    name: r.name,
    description: typeof r.description === 'string' ? r.description : '',
    bar_hours: bar && bar > 0 ? bar : null,
    created_at: typeof r.created_at === 'string' ? r.created_at : '',
    member_count: Math.max(0, Math.round(num(r.member_count))),
    member_limit: Math.min(4, Math.max(2, Math.round(num(r.member_limit, 4)))),
    faces: Array.isArray(r.faces) ? r.faces.map((f) => (typeof f === 'string' && f.trim() ? f : null)) : [],
    studying: Math.max(0, Math.round(num(r.studying))),
    last_active_at: typeof r.last_active_at === 'string' ? r.last_active_at : null,
    day_ms: days.slice(-7),
  };
}

export type RoomActivity = 'live' | 'recent' | 'quiet';

export interface DiscoverFacts {
  activity: RoomActivity;
  /** "2 studying now", "Active 3 h ago", "Last active 9 days ago", "No study yet". */
  activityLabel: string;
  seatsOpen: number;
  /** "1 seat open". */
  seatsLabel: string;
  /** Average focus a day per member over the 7 days, in ms. */
  avgDayMs: number;
  /** Days the room's focus per member reached its bar (any focus when it has none). */
  daysAtBar: number;
  /** For the 7 dots, oldest first. */
  dayKept: boolean[];
  /** "Bar 4h · since Aug 2026". */
  subtitle: string;
  /** For a quiet room: "Quiet for 9 days" or "No study yet". */
  quietLabel: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function activityLabel(room: Pick<DiscoverRoom, 'studying' | 'last_active_at'>, now: number): string {
  if (room.studying > 0) return `${room.studying} studying now`;
  const at = room.last_active_at ? Date.parse(room.last_active_at) : NaN;
  if (!Number.isFinite(at)) return 'No study yet';
  const gap = Math.max(0, now - at);
  if (gap < HOUR) return `Active ${Math.max(1, Math.floor(gap / MINUTE))} min ago`;
  if (gap < DAY) return `Active ${Math.floor(gap / HOUR)} h ago`;
  const days = Math.floor(gap / DAY);
  return days === 1 ? 'Active yesterday' : `Last active ${days} days ago`;
}

export function roomActivity(room: Pick<DiscoverRoom, 'studying' | 'last_active_at' | 'created_at'>, now: number): RoomActivity {
  if (room.studying > 0) return 'live';
  const at = Date.parse(room.last_active_at ?? '') || Date.parse(room.created_at) || now;
  return now - at >= QUIET_AFTER_MS ? 'quiet' : 'recent';
}

export function discoverFacts(room: DiscoverRoom, now: number): DiscoverFacts {
  const seatsOpen = Math.max(0, room.member_limit - room.member_count);
  const barMs = (room.bar_hours ?? 0) * HOUR;
  const dayKept = room.day_ms.map((ms) => (barMs > 0 ? ms >= barMs : ms > 0));
  const created = Date.parse(room.created_at);
  const since = Number.isFinite(created) ? `since ${MONTHS[new Date(created).getMonth()]} ${new Date(created).getFullYear()}` : '';
  const bar = room.bar_hours ? `Bar ${room.bar_hours}h` : 'Open room';
  const lastAt = Date.parse(room.last_active_at ?? '');
  const quietDays = Number.isFinite(lastAt) ? Math.floor(Math.max(0, now - lastAt) / DAY) : -1;
  return {
    activity: roomActivity(room, now),
    activityLabel: activityLabel(room, now),
    seatsOpen,
    seatsLabel: `${seatsOpen} ${seatsOpen === 1 ? 'seat' : 'seats'} open`,
    avgDayMs: room.day_ms.length ? room.day_ms.reduce((a, b) => a + b, 0) / room.day_ms.length : 0,
    daysAtBar: dayKept.filter(Boolean).length,
    dayKept,
    subtitle: since ? `${bar} · ${since}` : bar,
    quietLabel: quietDays >= 0 ? `Quiet for ${quietDays} ${quietDays === 1 ? 'day' : 'days'}` : 'No study yet',
  };
}

/** "4h 20m", "45m", "0m". */
export function formatDayAverage(ms: number): string {
  const minutes = Math.round(Math.max(0, ms) / MINUTE);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

/** Splits Discover into rooms in use (studying first, then most recent) and quiet ones. */
export function splitDiscover(rooms: DiscoverRoom[], now: number): { active: DiscoverRoom[]; quiet: DiscoverRoom[] } {
  const at = (r: DiscoverRoom) => Date.parse(r.last_active_at ?? '') || 0;
  const sorted = [...rooms].sort((a, b) => b.studying - a.studying || at(b) - at(a));
  return {
    active: sorted.filter((r) => roomActivity(r, now) !== 'quiet'),
    quiet: sorted.filter((r) => roomActivity(r, now) === 'quiet'),
  };
}

export interface QuietRoom {
  id: string;
  name: string;
  description: string;
  created_at: string;
  last_active_at: string | null;
  quiet_days: number;
  member_count: number;
  usernames: string[];
  open: boolean;
}

export function normalizeQuietRoom(raw: unknown): QuietRoom | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  return {
    id: r.id,
    name: r.name,
    description: typeof r.description === 'string' ? r.description : '',
    created_at: typeof r.created_at === 'string' ? r.created_at : '',
    last_active_at: typeof r.last_active_at === 'string' ? r.last_active_at : null,
    quiet_days: Math.max(0, Math.round(num(r.quiet_days))),
    member_count: Math.max(0, Math.round(num(r.member_count))),
    usernames: Array.isArray(r.usernames) ? r.usernames.filter((u): u is string => typeof u === 'string') : [],
    open: r.open === true,
  };
}

/** What the confirmation says the members will see. */
export function quietRoomNotice(room: Pick<QuietRoom, 'name' | 'quiet_days'>): string {
  return `${room.name} was closed after ${room.quiet_days} days without use.`;
}

/** "@kabir", "@riya and @sam", "@a, @b and 1 more". */
export function memberList(usernames: string[]): string {
  const at = usernames.map((u) => `@${u}`);
  if (at.length <= 1) return at[0] ?? 'nobody';
  if (at.length === 2) return `${at[0]} and ${at[1]}`;
  return `${at[0]}, ${at[1]} and ${at.length - 2} more`;
}

export interface RoomNotice {
  id: string;
  room_name: string;
  room_emoji: string;
  quiet_days: number;
}

export function normalizeRoomNotice(raw: unknown): RoomNotice | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.room_name !== 'string') return null;
  return { id: r.id, room_name: r.room_name, room_emoji: typeof r.room_emoji === 'string' ? r.room_emoji : '', quiet_days: Math.max(0, Math.round(num(r.quiet_days))) };
}
