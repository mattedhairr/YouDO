import { supabase } from './supabase';
import { normalizeQuietRoom, type QuietRoom } from './roomDiscover';

/** The owner's rooms with no study for 30+ days; null when the server can't list them. */
export async function fetchQuietRooms(): Promise<QuietRoom[] | null> {
  const { data, error } = await supabase.rpc('owner_quiet_rooms', { min_days: 30 });
  if (error) return null;
  return (Array.isArray(data) ? data : []).map(normalizeQuietRoom).filter((r): r is QuietRoom => r !== null);
}

/** Deletes a quiet room; its members get a note in Rooms. */
export async function deleteQuietRoom(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.rpc('owner_delete_quiet_room', { target_room: id });
  return error ? { ok: false, error: error.message || 'Could not delete the room.' } : { ok: true };
}
