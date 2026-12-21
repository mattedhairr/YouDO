import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkFriendshipStatus, withdrawFriendRequest } from './profiles';

const { replies, calls } = vi.hoisted(() => ({
  replies: [] as { data: unknown; error: unknown }[],
  calls: [] as [string, ...unknown[]][],
}));

vi.mock('./supabase', () => {
  const query: Record<string, unknown> = {};
  for (const name of ['delete', 'select', 'eq', 'or', 'maybeSingle']) {
    query[name] = (...args: unknown[]) => { calls.push([name, ...args]); return query; };
  }
  query.then = (done: (reply: unknown) => unknown) => Promise.resolve(replies.shift()).then(done);
  return { supabase: { from: () => query } };
});

beforeEach(() => { replies.length = 0; calls.length = 0; });

describe('withdrawing a friend request', () => {
  it('deletes only your own request that is still pending', async () => {
    replies.push({ data: [{ id: 'r1' }], error: null });
    expect(await withdrawFriendRequest('me', 'them')).toEqual({ ok: true });
    expect(calls).toEqual([['delete'], ['eq', 'requester_id', 'me'], ['eq', 'receiver_id', 'them'], ['eq', 'status', 'pending'], ['select', 'id']]);
  });

  it('keeps the friendship when they accepted first', async () => {
    replies.push({ data: [], error: null }, { data: { status: 'accepted' }, error: null });
    expect(await withdrawFriendRequest('me', 'them')).toMatchObject({ ok: false, accepted: true });
  });

  it('is done when they had already declined', async () => {
    replies.push({ data: [], error: null }, { data: null, error: null });
    expect(await withdrawFriendRequest('me', 'them')).toEqual({ ok: true });
  });

  it('says so when it could not be withdrawn', async () => {
    replies.push({ data: null, error: { message: 'offline' } });
    expect(await withdrawFriendRequest('me', 'them')).toMatchObject({ ok: false, error: 'Could not withdraw the request. Try again.' });
    replies.push({ data: [], error: null }, { data: { status: 'pending' }, error: null });
    expect((await withdrawFriendRequest('me', 'them')).ok).toBe(false);
  });
});

describe('how two people stand', () => {
  it.each([
    [null, { state: 'none' }],
    [{ id: 'r1', status: 'accepted', requester_id: 'them' }, { state: 'friends' }],
    [{ id: 'r1', status: 'pending', requester_id: 'me' }, { state: 'sent' }],
    [{ id: 'r1', status: 'pending', requester_id: 'them' }, { state: 'received', requestId: 'r1' }],
  ])('%o', async (data, expected) => {
    replies.push({ data, error: null });
    expect(await checkFriendshipStatus('me', 'them')).toEqual(expected);
  });
});
