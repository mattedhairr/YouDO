/**
 * "Open Success stories" from the Hub header (a separate, lazily loaded
 * piece): the Hub screen listens and opens the page.
 */
export const OPEN_STORIES_EVENT = 'youdo-open-stories';

export function requestOpenStories(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_STORIES_EVENT));
}
