/**
 * Telling someone why their profile photo was removed (supabase/profile_photos.sql):
 * the admin picks a reason, the person sees it on Today until they close it or
 * choose another photo.
 */
import { supabase } from './supabase';

export const PHOTO_REASONS = [
  { id: 'unsuitable', label: 'Not suitable for a study app' },
  { id: 'not_theirs', label: 'Someone else’s photo' },
  { id: 'contact', label: 'Has contact details or links' },
  { id: 'other', label: 'Other' },
] as const;
export type PhotoReason = (typeof PHOTO_REASONS)[number]['id'];
export const PHOTO_NOTE_MAX = 80;

export interface PhotoNotice { reason: PhotoReason | null; note: string | null; removedAt: string }

/** The words for a reason, or null when there is none (an older app removed it). */
export function photoReasonLabel(reason: PhotoReason | null): string | null {
  return PHOTO_REASONS.find((item) => item.id === reason)?.label ?? null;
}

/** What the card says under "Why": the reason, and the note on its own line; "Other" alone says nothing. */
export function photoNoticeWhy(notice: Pick<PhotoNotice, 'reason' | 'note'>): string[] {
  const label = notice.reason === 'other' ? null : photoReasonLabel(notice.reason);
  return [label, notice.note?.trim() || null].filter((line): line is string => Boolean(line));
}

export function parsePhotoNotice(raw: unknown): PhotoNotice | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const reason = PHOTO_REASONS.some((item) => item.id === row.reason) ? (row.reason as PhotoReason) : null;
  const note = typeof row.note === 'string' && row.note.trim() ? row.note.trim() : null;
  return { reason, note, removedAt: typeof row.removed_at === 'string' ? row.removed_at : '' };
}

/** The note as it will be sent: trimmed, at most 80 characters, or null. */
export function cleanPhotoNote(note: string): string | null {
  const clean = note.trim().slice(0, PHOTO_NOTE_MAX);
  return clean || null;
}

const missing = (message?: string) => Boolean(message && /could not find the function|does not exist/i.test(message));

/** The signed-in person's notice, or null (also on an older server). */
export async function fetchPhotoNotice(): Promise<PhotoNotice | null> {
  const { data, error } = await supabase.rpc('my_photo_notice');
  if (error) return null;
  return parsePhotoNotice(data);
}

export async function dismissPhotoNotice(): Promise<void> {
  const { error } = await supabase.rpc('dismiss_photo_notice');
  if (error && !missing(error.message)) throw new Error(error.message || 'Could not close it.');
}
