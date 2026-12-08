import { describe, expect, it, vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: {} }));
import { roomUnreadCount } from './messages';

describe('a room chat’s unread count', () => {
  const at = (iso: string) => Date.parse(iso);
  const messages = [
    { sender: 'sys', system: true, at: at('2026-12-08T10:00:00Z') },
    { sender: 'me', at: at('2026-12-08T10:05:00Z') },
    { sender: 'anjali', at: at('2026-12-08T09:00:00Z') },
    { sender: 'anjali', at: at('2026-12-08T10:10:00Z') },
    { sender: 'anjali', at: at('2026-12-08T10:11:00Z') },
  ];

  it('counts only others’ messages after the last read', () => {
    expect(roomUnreadCount(messages, 'me', '2026-12-08T09:30:00Z')).toBe(2);
  });

  it('counts everything from others when the room was never read', () => {
    expect(roomUnreadCount(messages, 'me', undefined)).toBe(3);
    expect(roomUnreadCount(messages, 'me', 'not a date')).toBe(3);
  });

  it('is zero once read up to the latest message', () => {
    expect(roomUnreadCount(messages, 'me', '2026-12-08T10:11:00Z')).toBe(0);
  });
});
