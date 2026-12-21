import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/supabase', () => ({ supabase: {}, supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'anon' }));
vi.mock('../../hooks/useUiPrefs', () => ({ useUiPrefs: () => [{ liquidGlass: false, legacyStyle: false }] }));

import AdminQueue from './AdminQueue';
import AdminInboxDesk from './AdminInboxDesk';
import AdminCommunity from './AdminCommunity';
import AdminOwner from './AdminOwner';
import AdminHome from './AdminHome';
import AdminEmail from './AdminEmail';
import { inboxItems, queueCounts } from './adminHubShared';
import type { AdminHubData } from './useAdminHubData';
import type { AdminRole } from '../../lib/adminHub';
import type { AdminStory } from '../../lib/successStories';

// Made-up people and messages.
function hub(role: AdminRole): AdminHubData {
  return {
    role,
    context: {
      available: true, dayKey: '2026-11-24', isAdmin: true, canJoin: true, canPost: true, banned: false, staffIds: [],
      settings: { roomEnabled: true, appreciationsEnabled: true, announcement: 'v8.9.0 is out' },
    },
    activity: { dayKey: '2026-11-24', asOf: '2026-11-24T10:00:00Z', activeRecently: 3, visitedToday: 11, boardMembers: 40 },
    reports: [
      { id: 'r1', messageId: 'm1', reporterId: 'u2', reason: 'Spam', createdAt: '2026-11-24T09:00:00Z' },
      { id: 'r2', messageId: 'm1', reporterId: 'u3', reason: 'Spam', createdAt: '2026-11-24T09:05:00Z' },
    ],
    reportMessages: [{ id: 'm1', authorId: 'u9', body: 'Free PYQ pdfs here', createdAt: '2026-11-24T08:55:00Z', expiresAt: '2026-11-25T08:55:00Z' }],
    appeals: [{ id: 'a1', userId: 'u7', message: 'Sorry, my friend used my phone.', status: 'open', adminResponse: '', createdAt: '2026-11-23T10:00:00Z' }],
    members: [],
    audit: [{ id: 1, adminId: 'u5', action: 'member.mute_7d', targetUserId: 'u9', reason: '', createdAt: '2026-11-24T09:10:00Z' }],
    hashtagRequests: [],
    hashtags: [],
    hashtagError: '',
    quotes: [],
    quoteError: '',
    update: null,
    updateReplies: [],
    pendingBackers: 2,
    stories: [],
    storyTags: [],
    storyError: '',
    growth: role === 'owner' ? {
      accounts: 222, confirmed: 191, started: 40, cameBack: 10, active7d: 9, active30d: 21, new7d: 14, new7dConfirmed: 9, studyingNow: 3,
      weeks: [{ week: '2026-11-17', signups: 14, confirmed: 9, started: 4, cameBack: 1, deleted: 0, active7d: 3 }],
      beforeV8: { signups: 120, started: 20, cameBack: 4 }, sinceV8: { signups: 102, started: 20, cameBack: 6 },
      cleanup: { unconfirmed: 31, empty: 104 }, databaseBytes: 43_000_000, largestTables: [],
      days: [{ day: '2026-11-24', opened: 12, signedIn: 8, withoutAccount: 4, newAccounts: 2, newConfirmed: 1, studied: 5 }],
      opensSince: '2026-11-24',
      thisWeek: { opened: 30, withoutAccount: 9, regulars: 7, newAccounts: 14 },
      lastWeek: { opened: 25, withoutAccount: 8, regulars: 5, newAccounts: 16 },
      deleted: { count: 0, confirmed: 0, started: 0, cameBack: 0 },
    } : null,
    growthError: '',
    names: new Map([['u9', 'quickmarks'], ['u7', 'Ravi K.'], ['u5', 'Anjali R.']]),
  };
}

const noop = () => {};
const refresh = async () => {};

describe('the Admin Hub', () => {
  it('counts a message reported twice once, and backer claims only for the owner', () => {
    expect(queueCounts(hub('owner'))).toEqual({ reports: 1, hashtags: 0, appeals: 1, backers: 2, stories: 0, all: 4 });
    expect(queueCounts(hub('admin'))).toEqual({ reports: 1, hashtags: 0, appeals: 1, backers: 0, stories: 0, all: 2 });
  });

  it('counts success stories to check and replies, never those waiting on the person', () => {
    const story = (id: string, status: AdminStory['status'], fromStaff: boolean[]) => ({
      id, userId: 'u' + id, firstName: 'Rohan', exam: 'UPSC', backer: false, focusMinutes: 0, days: 0, bestStreak: 0, streakMinBar: null, streakMaxBar: null, line: '',
      rankChecked: false, planUses: 0, tags: [], publishedAt: '', mine: false, proofs: [], status, hidden: false, updatedAt: '',
      messages: fromStaff.map((staff, i) => ({ id: i, fromStaff: staff, kind: staff ? 'ask' as const : 'reply' as const, body: '', reasons: [], at: '' })),
    });
    const data = { ...hub('admin'), stories: [story('1', 'waiting', []), story('2', 'waiting', [true, false]), story('3', 'asked', [true]), story('4', 'published', [])] };
    expect(queueCounts(data)).toMatchObject({ stories: 2, all: 4 });
    // Today's Needs you lists them too (it once showed an empty card).
    const today = renderToStaticMarkup(createElement(AdminHome, { data, onQueue: () => {}, onStories: () => {}, onBroadcast: () => {}, onOwner: () => {} }));
    expect(today).toContain('Success stories');
    expect(today).toContain('Rohan · UPSC, Rohan · UPSC');
  });

  it('shows the Inbox with two clear choices on each card, and more behind •••', () => {
    const html = renderToStaticMarkup(createElement(AdminQueue, {
      data: hub('admin'), filter: 'all', onFilter: noop, onRefresh: refresh, onOpenBackers: noop, onOpenPerson: noop, onOpenStories: noop,
    }));
    expect(html).toContain('Free PYQ pdfs here');
    expect(html).toContain('quickmarks');
    expect(html).toContain('>Inbox</h1>');
    expect(html).toContain('>Remove</button>');
    expect(html).toContain('>Keep</button>');
    expect(html).toContain('aria-label="More choices"');
    expect(html).not.toContain('Remove + mute 7 days'); // behind •••
    expect(html).toContain('Ravi K.');
    expect(html).toContain('>Restore</button>');
    expect(html).not.toContain('Backers');
    expect(html).not.toContain('Backer claims');
  });

  it('lists the computer Inbox kind by kind, one item for an exam several people asked for', () => {
    const ask = (id: string, requesterId: string, details: string, status: 'open' | 'waiting' = 'open') => ({
      id, requesterId, examName: 'RRB NTPC', normalizedExam: 'rrbntpc', details, status, adminResponse: '', createdAt: `2026-11-2${id}T10:00:00Z`,
    });
    const data = { ...hub('owner'), hashtagRequests: [ask('1', 'u7', 'Please'), ask('2', 'u5', '')] };
    const items = inboxItems(data);
    expect(items.map((item) => item.kind)).toEqual(['report', 'hashtag', 'appeal', 'backers']);
    expect(items[0]).toMatchObject({ ids: ['r1', 'r2'], title: 'quickmarks', text: 'Spam · “Free PYQ pdfs here”' });
    expect(items[1]).toMatchObject({ ids: ['1', '2'], title: 'RRB NTPC', text: '2 people asked', at: '2026-11-22T10:00:00Z' });
    expect(inboxItems({ ...hub('admin'), hashtagRequests: [ask('1', 'u7', '[Reply] Group D')] })[1].text).toBe('Ravi K. replied: Group D');
    expect(inboxItems(hub('admin')).some((item) => item.kind === 'backers')).toBe(false);
  });

  it('opens a hashtag request beside the Inbox list on a computer', () => {
    const data = { ...hub('admin'), reports: [], hashtagRequests: [{ id: '1', requesterId: 'u7', examName: 'XII Boards', normalizedExam: 'xii', details: '[Reply] CBSE', status: 'open' as const, adminResponse: 'Which board?', createdAt: '2026-11-24T10:00:00Z' }] };
    const html = renderToStaticMarkup(createElement(AdminInboxDesk, { data, onRefresh: refresh, onOpenBackers: noop, onOpenPerson: noop }));
    expect(html).toContain('1 person asked for this room');
    // Our question first, then their reply.
    expect(html.indexOf('Which board?')).toBeLessThan(html.indexOf('>CBSE<'));
    expect(html).toContain('>Approve</button>');
  });

  it('gives the owner the backer claims in the queue', () => {
    const html = renderToStaticMarkup(createElement(AdminQueue, {
      data: hub('owner'), filter: 'all', onFilter: noop, onRefresh: refresh, onOpenBackers: noop, onOpenPerson: noop, onOpenStories: noop,
    }));
    expect(html).toContain('Claims 2');
    expect(html).toContain('Backer claims');
    expect(html).toContain('2 claims to check');
  });

  it('lets only the owner switch the room or edit the broadcast', () => {
    const admin = renderToStaticMarkup(createElement(AdminCommunity, { data: hub('admin'), selfId: 'u5', page: null, onPage: noop, onRefresh: refresh }));
    expect(admin).not.toContain('role="switch"');
    expect(admin).toContain('The switches and the broadcast are the owner’s.');
    expect(admin).not.toContain('Board broadcast');
    const owner = renderToStaticMarkup(createElement(AdminCommunity, { data: hub('owner'), selfId: 'u1', page: null, onPage: noop, onRefresh: refresh }));
    expect(owner.match(/role="switch"/g)).toHaveLength(2);
    expect(owner).toContain('Board broadcast');
    // The log's latest line, with who did it.
    expect(admin).toContain('Muted quickmarks for 7 days · You');
    expect(owner).toContain('Muted quickmarks for 7 days · Anjali R.');
  });

  it('never renders the broadcast editor for an admin', () => {
    const html = renderToStaticMarkup(createElement(AdminCommunity, { data: hub('admin'), selfId: 'u5', page: 'broadcast', onPage: noop, onRefresh: refresh }));
    expect(html).toBe('');
  });

  it('shows the owner a short overview, with the charts on their own Growth page', () => {
    const html = renderToStaticMarkup(createElement(AdminOwner, {
      data: hub('owner'), page: null, onPage: noop, onOpenPerson: noop, onRefresh: refresh,
    }));
    expect(html).toContain('<b>30</b><span>people opened YouDO this week</span>');
    expect(html).not.toContain('than last week'); // counting began inside last week: nothing to compare with yet
    expect(html).toContain('Charts and funnel');
    expect(html).not.toContain('From sign-up to habit'); // on the Growth page
    expect(html).toContain('135 to look at');
    const growth = renderToStaticMarkup(createElement(AdminOwner, {
      data: hub('owner'), page: 'growth', onPage: noop, onOpenPerson: noop, onRefresh: refresh,
    }));
    expect(growth).toContain('>Growth</h1>');
    expect(growth).toContain('People using YouDO');
    expect(growth).toContain('New people');
    expect(growth).toContain('<b>30</b><span>people opened YouDO</span>');
    expect(growth).toContain('This week');
    expect(growth).toContain('Last week');
    expect(growth).toContain('Compared with last week once Sunday ends.');
    expect(growth).toContain('back 3+ days');
    // The day dots can be tapped, not only the letters under them, and one ring shows at a time.
    const dayChart = growth.slice(growth.indexOf('aria-label="People each day"'), growth.indexOf('class="gr-days"'));
    expect(dayChart).toContain('class="gr-hit"');
    expect(dayChart.match(/class="gr-ring"/g)).toHaveLength(1);
    expect(growth).not.toContain('Studied');
    expect(growth).toContain('From sign-up to habit');
    expect(growth).toContain('Confirmed their email');
    // Account totals right now, at the top of Accounts.
    expect(html).toContain('<b>222</b><span>Accounts</span>');
    expect(html).toContain('<b>191</b><span>Confirmed</span>');
    expect(html).toContain('<b>31</b><span>Not yet</span>');
    expect(html).toContain('<b>21</b><span>Active 30d</span>');
    const cleanup = renderToStaticMarkup(createElement(AdminOwner, {
      data: hub('owner'), page: 'cleanup', onPage: noop, onOpenPerson: noop, onRefresh: refresh,
    }));
    expect(cleanup).toContain('222 accounts now · 191 confirmed');
    expect(html).toContain('2 claims waiting');
    expect(html).toContain('41 MB of 500 MB');
  });

  it('keeps Today to today and what needs you', () => {
    const props = { onQueue: noop, onStories: noop, onBroadcast: noop, onOwner: noop };
    const owner = renderToStaticMarkup(createElement(AdminHome, { data: hub('owner'), ...props }));
    expect(owner).toContain('>Today</h1>');
    expect(owner).toContain('aria-label="Today so far"');
    expect(owner).toContain('<span>Opened</span>');
    expect(owner).toContain('5 studied today');
    expect(owner).toContain('<small>1 confirmed</small>');
    expect(owner).not.toContain('than last'); // no comparison while today is still going
    expect(owner).toContain('Needs you');
    expect(owner).toContain('Worth a look');
    expect(owner).toContain('135 accounts to clean up');
    expect(owner).not.toContain('Came back');
    expect(owner).not.toContain('New this week');
    const admin = renderToStaticMarkup(createElement(AdminHome, { data: hub('admin'), ...props }));
    expect(admin).toContain('Used the Board');
    expect(admin).not.toContain('<span>Opened</span>');
    expect(admin).not.toContain('Worth a look');
  });
  it('lets only the owner write to backers or thank them', () => {
    const admin = renderToStaticMarkup(createElement(AdminEmail, { role: 'admin', selfId: 'u5' }));
    expect(admin).toContain('New email');
    expect(admin).not.toContain('>Templates<'); // editing templates is the owner's
    expect(admin).not.toContain('Backers');
    expect(admin).not.toContain('Thank you');
    const owner = renderToStaticMarkup(createElement(AdminEmail, { role: 'owner', selfId: 'u1', start: { audience: 'backers', kind: 'thanks' } }));
    expect(owner).toContain('Thank you for backing YouDO');
    expect(owner).toContain('{amount}');
    expect(owner).toContain('Stop these emails');
  });
});
