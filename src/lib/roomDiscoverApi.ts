import { supabase } from './supabase';
import { normalizeDiscoverRoom, normalizeRoomNotice, type DiscoverRoom, type RoomNotice } from './roomDiscover';

/**
 * Discover with room stats (room_discover.sql). Null when the server doesn't
 * have it yet, so the caller falls back to fetchDiscoverableSquads.
 */
export async function fetchDiscoverRooms(): Promise<DiscoverRoom[] | null> {
  const { data, error } = await supabase.rpc('discover_rooms', {
    board_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  });
  if (error) {
    console.error('fetchDiscoverRooms error:', error);
    return null;
  }
  return (Array.isArray(data) ? data : []).map(normalizeDiscoverRoom).filter((r): r is DiscoverRoom => r !== null);
}

/** Rooms of yours the owner closed for being unused; empty on an older server. */
export async function fetchRoomNotices(): Promise<RoomNotice[]> {
  const { data, error } = await supabase.rpc('my_room_notices');
  if (error) return [];
  return (Array.isArray(data) ? data : []).map(normalizeRoomNotice).filter((n): n is RoomNotice => n !== null);
}

export async function dismissRoomNotice(id: string): Promise<void> {
  await supabase.rpc('dismiss_room_notice', { target_notice: id });
}
