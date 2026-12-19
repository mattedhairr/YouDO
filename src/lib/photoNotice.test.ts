import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));

const { cleanPhotoNote, parsePhotoNotice, photoNoticeWhy, photoReasonLabel } = await import('./photoNotice');

describe('telling someone why their photo was removed', () => {
  it('reads the server notice and ignores what it does not know', () => {
    expect(parsePhotoNotice({ reason: 'contact', note: '  Remove the phone number. ', removed_at: '2026-12-19T08:00:00Z' }))
      .toEqual({ reason: 'contact', note: 'Remove the phone number.', removedAt: '2026-12-19T08:00:00Z' });
    expect(parsePhotoNotice({ reason: 'rude', note: '' })).toEqual({ reason: null, note: null, removedAt: '' });
    expect(parsePhotoNotice(null)).toBeNull();
  });

  it('says the reason in words, with the note on its own line', () => {
    expect(photoReasonLabel('unsuitable')).toBe('Not suitable for a study app');
    expect(photoNoticeWhy({ reason: 'not_theirs', note: null })).toEqual(['Someone else’s photo']);
    expect(photoNoticeWhy({ reason: 'other', note: 'It shows a ticket.' })).toEqual(['It shows a ticket.']);
    expect(photoNoticeWhy({ reason: 'contact', note: 'The number.' })).toEqual(['Has contact details or links', 'The number.']);
    // An older app removed it without a reason: the card says only that it was removed.
    expect(photoNoticeWhy({ reason: null, note: null })).toEqual([]);
  });

  it('trims the note and keeps it to 80 characters', () => {
    expect(cleanPhotoNote('   ')).toBeNull();
    expect(cleanPhotoNote(' Hi ')).toBe('Hi');
    expect(cleanPhotoNote('x'.repeat(100))).toHaveLength(80);
  });
});
