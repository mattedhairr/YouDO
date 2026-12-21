import { can } from '../../lib/adminHub';
import { requestSegment } from '../../lib/successStories';
import type { AdminHubData } from './useAdminHubData';

export type QueueFilter = 'all' | 'reports' | 'hashtags' | 'appeals' | 'backers' | 'stories';
export type CommunityPage = 'broadcast' | 'hashtags' | 'quotes' | 'log' | 'stories' | 'stories-live' | 'story-tags' | 'quiet-rooms';
export type OwnerPage = 'cleanup' | 'staff' | 'support' | 'backers' | 'growth';

export const COMMUNITY_PAGE_TITLES: Record<CommunityPage, string> = {
  broadcast: 'Board broadcast', hashtags: 'Hashtag rooms', quotes: 'Header quotes', log: 'Activity log',
  stories: 'Story requests', 'stories-live': 'Published stories', 'story-tags': 'Story tags', 'quiet-rooms': 'Quiet rooms',
};

export const OWNER_PAGE_TITLES: Record<OwnerPage, string> = {
  cleanup: 'Account cleanup', staff: 'Staff', support: 'Support YouDO', backers: 'Backers', growth: 'Growth',
};

/** How many items wait in each part of the queue (backer claims only for the owner). */
export function queueCounts(data: AdminHubData) {
  const reports = new Set(data.reports.map((report) => report.messageId)).size;
  const hashtags = data.hashtagRequests.length;
  const appeals = data.appeals.length;
  const backers = can(data.role, 'money') ? data.pendingBackers : 0;
  // Success stories to check or that got a reply (not those waiting on the person).
  const stories = data.stories.filter((story) => { const s = requestSegment(story); return s === 'check' || s === 'replied'; }).length;
  return { reports, hashtags, appeals, backers, stories, all: reports + hashtags + appeals + backers + stories };
}

/** One thing waiting in the Inbox, for the computer's list; `ids` are the rows behind it. */
export interface InboxItem {
  key: string; kind: 'report' | 'hashtag' | 'appeal' | 'backers' | 'story';
  id: string; ids: string[]; title: string; text: string; at: string;
}

/** Everything waiting, kind by kind: a message reported twice, or an exam asked for by several people, is one item. */
export function inboxItems(data: AdminHubData): InboxItem[] {
  const name = (id?: string) => (id && data.names.get(id)) || 'A member';
  const items = new Map<string, InboxItem>();
  const add = (kind: InboxItem['kind'], id: string, rowId: string, title: string, text: string, at: string) => {
    const key = `${kind}:${id}`;
    const known = items.get(key);
    if (known) items.set(key, { ...known, ids: [...known.ids, rowId], at: at > known.at ? at : known.at });
    else items.set(key, { key, kind, id, ids: [rowId], title, text, at });
  };
  for (const report of data.reports) {
    const message = data.reportMessages.find((one) => one.id === report.messageId);
    add('report', report.messageId, report.id, message ? name(message.authorId) : 'A removed message', message ? `${report.reason} · “${message.body}”` : report.reason, report.createdAt);
  }
  for (const request of data.hashtagRequests) {
    const reply = request.details.startsWith('[Reply]');
    const words = request.details.replace(/^\[Reply\]\s*/, '').trim();
    add('hashtag', request.normalizedExam || request.examName.toLowerCase(), request.id, request.examName,
      request.status === 'waiting' ? `Waiting for ${name(request.requesterId)}` : `${name(request.requesterId)}${reply ? ' replied' : ''}${words ? `: ${words}` : ''}`, request.createdAt);
  }
  for (const appeal of data.appeals) add('appeal', appeal.id, appeal.id, name(appeal.userId), appeal.message, appeal.createdAt);
  if (can(data.role, 'money') && data.pendingBackers > 0) {
    add('backers', 'all', 'all', `${data.pendingBackers} ${data.pendingBackers === 1 ? 'claim' : 'claims'} to check`, 'Match each one against your UPI app', '');
  }
  for (const story of data.stories) {
    const segment = requestSegment(story);
    if (segment === 'check' || segment === 'replied') add('story', story.id, story.id, story.firstName || story.displayName || 'A member', `${segment === 'replied' ? 'Replied · ' : ''}${story.exam}`, story.updatedAt);
  }
  const order: InboxItem['kind'][] = ['report', 'hashtag', 'appeal', 'backers', 'story'];
  // A sort keeps the order inside a kind.
  return [...items.values()].map((item) => (item.kind === 'hashtag' && item.ids.length > 1 ? { ...item, text: `${item.ids.length} people asked` } : item))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
