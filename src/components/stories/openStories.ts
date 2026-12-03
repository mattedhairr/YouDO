/**
 * "Open Success stories" from the Hub header (a separate, lazily loaded
 * piece): the Hub screen listens and opens the page.
 */
export const OPEN_STORIES_EVENT = 'youdo-open-stories';

export function requestOpenStories(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_STORIES_EVENT));
}

/**
 * Open Success stories right after switching to the Hub tab: the Hub loads
 * lazily, so ask again until its page is open (a few seconds at most).
 */
export function openStoriesSoon(): void {
  const host = document.getElementById('overlay-root');
  let tries = 0;
  const timer = window.setInterval(() => {
    tries += 1;
    if ((host && host.childElementCount > 0) || tries > 15) { window.clearInterval(timer); return; }
    requestOpenStories();
  }, 200);
}
