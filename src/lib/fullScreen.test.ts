import { describe, expect, it, vi } from 'vitest';
import { takeFullScreen, type FullScreenPage } from './fullScreen';

function fakePage(allowed = true) {
  const listeners = new Set<() => void>();
  const page = {
    fullscreenElement: null as unknown,
    documentElement: {
      requestFullscreen: vi.fn(async () => {
        if (!allowed) throw new Error('no');
        page.fullscreenElement = {};
        listeners.forEach((run) => run());
      }),
    },
    exitFullscreen: vi.fn(async () => {
      page.fullscreenElement = null;
      listeners.forEach((run) => run());
    }),
    addEventListener: (_: string, run: () => void) => { listeners.add(run); },
    removeEventListener: (_: string, run: () => void) => { listeners.delete(run); },
  };
  return page satisfies FullScreenPage;
}
const settle = () => new Promise((done) => setTimeout(done, 0));

describe('taking the whole screen', () => {
  it('takes it, and gives it back when closed without calling onLeave', async () => {
    const page = fakePage();
    const left = vi.fn();
    const close = takeFullScreen(page, left);
    await settle();
    expect(page.fullscreenElement).toBeTruthy();
    close();
    await settle();
    expect(page.fullscreenElement).toBeNull();
    expect(left).not.toHaveBeenCalled();
  });

  it('tells the screen when the person leaves with Esc', async () => {
    const page = fakePage();
    const left = vi.fn();
    const close = takeFullScreen(page, left);
    await settle();
    await page.exitFullscreen();
    expect(left).toHaveBeenCalledTimes(1);
    close();
  });

  it('stays full screen through a close and reopen in the same moment', async () => {
    const page = fakePage();
    takeFullScreen(page, vi.fn())();
    const close = takeFullScreen(page, vi.fn());
    await settle();
    expect(page.fullscreenElement).toBeTruthy();
    close();
    await settle();
    expect(page.fullscreenElement).toBeNull();
  });

  it('carries on when the browser says no', async () => {
    const page = fakePage(false);
    const left = vi.fn();
    const close = takeFullScreen(page, left);
    await settle();
    close();
    await settle();
    expect(left).not.toHaveBeenCalled();
    expect(page.exitFullscreen).not.toHaveBeenCalled();
  });
});
