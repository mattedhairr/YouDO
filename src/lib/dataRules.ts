/**
 * "How YouDO keeps your data" (Settings → Backup and data): the rules in plain
 * words. The numbers come from the code that enforces them, so the page can't
 * drift from what the app does.
 */
import { MAX_BACKUP_BYTES, MAX_VISIT_SNAPSHOTS } from './cloudBackup';
import { DELETED_GOALS_KEEP } from './storageKeys';

export { DELETED_GOALS_KEEP, MAX_BACKUP_BYTES, MAX_VISIT_SNAPSHOTS };

/** Private chats and community messages leave the chat after this long (server: messages.ts, community.sql). */
export const CHAT_HOURS = 24;
/** Community messages are deleted for good this many days after leaving the chat (prune_community_history). */
export const COMMUNITY_DELETE_DAYS = 7;

/** "31 KB", "1.2 MB": a size in everyday units. */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** About how large the cloud backup is: the same parts the sync uploads, as compact JSON. */
export function backupSizeBytes(parts: Record<string, unknown>): number {
  return new TextEncoder().encode(JSON.stringify(parts)).byteLength;
}

export interface DataRule { icon: string; title: string; detail: string; keep: string }
export interface DataRuleGroup { title: string; rules: DataRule[] }

export function dataRuleGroups(usedBytes: number): DataRuleGroup[] {
  return [
    {
      title: 'Kept for good',
      rules: [
        { icon: '⏱️', title: 'Your study history', detail: 'Every focus session: Calendar, streak, weeks and months, goal totals. On this phone and in your cloud backup.', keep: 'Forever' },
        { icon: '🎯', title: 'Goals, tasks and plans', detail: 'Until you delete them.', keep: 'Until you delete' },
      ],
    },
    {
      title: 'Kept for a while',
      rules: [
        { icon: '🗑️', title: 'Recently Deleted goals', detail: `The last ${DELETED_GOALS_KEEP} deleted goals can be brought back. A new one pushes out the oldest.`, keep: `Last ${DELETED_GOALS_KEEP}` },
        { icon: '☁️', title: 'Cloud Restore Points', detail: `A copy of your data from each of your last ${MAX_VISIT_SNAPSHOTS} visits, to go back to.`, keep: `Last ${MAX_VISIT_SNAPSHOTS}` },
      ],
    },
    {
      title: 'Disappears on purpose',
      rules: [
        { icon: '💬', title: 'Private chats', detail: `Messages disappear after ${CHAT_HOURS} hours.`, keep: `${CHAT_HOURS} hours` },
        { icon: '👥', title: 'Community chat', detail: `Messages disappear after ${CHAT_HOURS} hours and are deleted for good ${COMMUNITY_DELETE_DAYS} days later.`, keep: `${COMMUNITY_DELETE_DAYS} days` },
      ],
    },
    {
      title: 'Space',
      rules: [
        { icon: '📦', title: 'Cloud backup size', detail: `Up to ${formatSize(MAX_BACKUP_BYTES)}. A year of daily study takes about 600 KB, so there is room for years.`, keep: `${formatSize(usedBytes)} used` },
        { icon: '📱', title: 'Export Backup', detail: 'A file with everything, to keep yourself. Import it on any phone.', keep: '' },
      ],
    },
    {
      title: 'When you delete your account',
      rules: [
        { icon: '🔒', title: 'Gone from the server', detail: 'Your cloud backup, restore points, profile, photo and messages are deleted from YouDO’s server.', keep: '' },
      ],
    },
  ];
}
