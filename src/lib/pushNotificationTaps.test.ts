import { describe, expect, it, vi } from 'vitest';

// A native phone with every listener captured, so a tap can be played back.
const listeners = vi.hoisted(() => new Map<string, (event: unknown) => void>());
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    addListener: (name: string, fn: (event: unknown) => void) => {
      listeners.set(name, fn);
      return Promise.resolve({ remove: () => undefined });
    },
    checkPermissions: () => Promise.resolve({ receive: 'denied' }),
    requestPermissions: () => Promise.resolve({ receive: 'denied' }),
    register: () => Promise.resolve(),
  },
}));

import { initPushNotifications } from './pushNotifications';

const tap = (data: Record<string, unknown>) =>
  listeners.get('pushNotificationActionPerformed')?.({ actionId: 'tap', notification: { data } });

describe('tapping a push', () => {
  it('opens the Admin Hub for every Admin Hub kind, the success stories included', () => {
    const onNavigate = vi.fn();
    const stop = initPushNotifications(undefined, { onNavigate });
    for (const type of ['admin_request', 'admin_reply', 'admin_report', 'admin_backer', 'admin_hub', 'admin_story']) tap({ type });
    expect(onNavigate.mock.calls.map((c) => c[0])).toEqual(Array(6).fill('admin'));
    stop();
  });

  it("opens the story's goal for the writer's answer from the team", () => {
    const onNavigate = vi.fn();
    const stop = initPushNotifications(undefined, { onNavigate });
    tap({ type: 'story', goal: 'g-upsc' });
    expect(onNavigate).toHaveBeenLastCalledWith('goal', 'g-upsc');
    tap({ type: 'story' });
    expect(onNavigate).toHaveBeenLastCalledWith('goal', undefined);
    stop();
  });

  it('leaves the other kinds as they were', () => {
    const onNavigate = vi.fn();
    const stop = initPushNotifications(undefined, { onNavigate });
    tap({ type: 'morning_briefing' });
    tap({ type: 'board_update' });
    tap({ type: 'unknown_kind' });
    expect(onNavigate.mock.calls.map((c) => c[0])).toEqual(['today', 'social']);
    stop();
  });
});
