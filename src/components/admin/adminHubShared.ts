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
