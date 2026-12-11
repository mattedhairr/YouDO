/**
 * The notices that can sit above Today's list, most urgent first. When more
 * than one shows, only the first stays a full card; the rest fold into one-line
 * rows that open on a tap, so the list stays in view.
 */
export const NOTICE_ORDER = ['exam', 'email', 'streak'] as const;
export type NoticeId = (typeof NOTICE_ORDER)[number];
export type ShownNotices = Partial<Record<NoticeId, boolean>>;

/** True when a more urgent notice is showing, so this one shows as a row. */
export function noticeFolded(id: NoticeId, shown: ShownNotices): boolean {
  return NOTICE_ORDER.slice(0, NOTICE_ORDER.indexOf(id)).some((k) => shown[k]);
}
