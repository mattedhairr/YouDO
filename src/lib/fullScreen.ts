/** The parts of the page's full screen used here (a stand-in in tests). */
export interface FullScreenPage {
  documentElement: { requestFullscreen?: (options?: { navigationUI?: 'hide' }) => Promise<void> };
  fullscreenElement: unknown;
  exitFullscreen?: () => Promise<void>;
  addEventListener: (type: 'fullscreenchange', listener: () => void) => void;
  removeEventListener: (type: 'fullscreenchange', listener: () => void) => void;
}

/** How many screens want it now: React may close and reopen one before the browser has answered. */
let wanted = 0;

/**
 * Takes the whole screen until the returned function is called; `onLeave` runs
 * when the person leaves it themselves (Esc). A browser that says no changes nothing.
 */
export function takeFullScreen(page: FullScreenPage, onLeave: () => void): () => void {
  const leave = () => {
    if (page.fullscreenElement) void page.exitFullscreen?.().catch(() => {});
  };
  let on = Boolean(page.fullscreenElement);
  let closed = false;
  const changed = () => {
    if (page.fullscreenElement) on = true;
    else if (on && !closed) {
      on = false;
      onLeave();
    }
  };
  wanted += 1;
  page.addEventListener('fullscreenchange', changed);
  if (!page.fullscreenElement) {
    void page.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => { if (!wanted) leave(); })
      .catch(() => {});
  }
  return () => {
    if (closed) return;
    closed = true;
    wanted -= 1;
    page.removeEventListener('fullscreenchange', changed);
    // A reopening in the same moment (React's double mount) keeps it.
    queueMicrotask(() => { if (!wanted) leave(); });
  };
}
