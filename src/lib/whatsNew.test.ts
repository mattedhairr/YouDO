import { beforeEach, describe, expect, it } from 'vitest';
import { markWhatsNewSeen, readWhatsNewSeen, WHATS_NEW_ID, whatsNewDue } from './whatsNew';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
  });
});

describe("what's new", () => {
  it('shows to someone who used YouDO before, once', () => {
    expect(whatsNewDue(true, null)).toBe(true);
    expect(whatsNewDue(true, 'older-cards')).toBe(true);
    expect(whatsNewDue(true, WHATS_NEW_ID)).toBe(false);
  });

  it('never shows on a fresh install (the start tour covers it)', () => {
    expect(whatsNewDue(false, null)).toBe(false);
  });

  it('remembers it was seen', () => {
    expect(readWhatsNewSeen()).toBeNull();
    markWhatsNewSeen();
    expect(readWhatsNewSeen()).toBe(WHATS_NEW_ID);
    expect(whatsNewDue(true, readWhatsNewSeen())).toBe(false);
  });
});
