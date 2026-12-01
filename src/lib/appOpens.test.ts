import { describe, expect, it } from 'vitest';
import { countableVisit, deviceNumber, localDay, openDue, setUsageCountOn, usageCountOn } from './appOpens';
import { STORAGE_KEYS } from './storageKeys';

const memory = () => {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } };
};

describe('the daily open note', () => {
  it('is on until turned off', () => {
    const storage = memory();
    expect(usageCountOn(storage)).toBe(true);
    setUsageCountOn(false, storage);
    expect(usageCountOn(storage)).toBe(false);
    expect(openDue(storage, '2026-11-24', true)).toBe(false);
  });

  it('stays on when there is no storage at all', () => {
    const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new ReferenceError('localStorage is not defined'); } });
    try {
      expect(usageCountOn()).toBe(true);
      expect(() => setUsageCountOn(false)).not.toThrow();
    } finally {
      if (saved) Object.defineProperty(globalThis, 'localStorage', saved); else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it('goes once a day, and only online', () => {
    const storage = memory();
    expect(openDue(storage, '2026-11-24', false)).toBe(false);
    expect(openDue(storage, '2026-11-24', true)).toBe(true);
    storage.setItem(STORAGE_KEYS.lastOpenNote, '2026-11-24');
    expect(openDue(storage, '2026-11-24', true)).toBe(false);
    expect(openDue(storage, '2026-11-25', true)).toBe(true);
  });

  it('makes the phone number once and keeps it', () => {
    const storage = memory();
    const first = deviceNumber(storage, () => '11111111-2222-3333-4444-555555555555');
    expect(deviceNumber(storage, () => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')).toBe(first);
    storage.setItem(STORAGE_KEYS.deviceNumber, 'broken');
    expect(deviceNumber(storage, () => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')).toBe('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  });

  it('uses the phone\'s own date', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });
});

describe('which opens count', () => {
  const phone = { dev: false, native: true, host: 'localhost', automated: false, userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36' };
  const site = { ...phone, native: false, host: 'youdo-app.vercel.app', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36' };

  it('counts the Android app and YouDO’s own website', () => {
    expect(countableVisit(phone)).toBe(true);
    expect(countableVisit(site)).toBe(true);
    expect(countableVisit({ ...site, host: 'tu-do-psi.vercel.app' })).toBe(true);
  });

  it('never counts the development server, test or preview copies', () => {
    expect(countableVisit({ ...phone, dev: true })).toBe(false);
    expect(countableVisit({ ...site, host: 'localhost' })).toBe(false);
    expect(countableVisit({ ...site, host: '127.0.0.1' })).toBe(false);
    expect(countableVisit({ ...site, host: 'youdo-git-fixes-mattedhairr.vercel.app' })).toBe(false);
  });

  it('never counts automated browsers or bots', () => {
    expect(countableVisit({ ...site, automated: true })).toBe(false);
    expect(countableVisit({ ...site, userAgent: 'Mozilla/5.0 HeadlessChrome/131.0' })).toBe(false);
    expect(countableVisit({ ...site, userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' })).toBe(false);
    expect(countableVisit({ ...site, userAgent: 'TelegramBot (like TwitterBot)' })).toBe(false);
  });
});

describe('in-app browsers are people', () => {
  it('counts a visit from Telegram’s built-in browser, not its preview robot', () => {
    const site = { dev: false, native: false, host: 'youdo-app.vercel.app', automated: false, userAgent: '' };
    expect(countableVisit({ ...site, userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36 Telegram-Android/11.5' })).toBe(true);
    expect(countableVisit({ ...site, userAgent: 'WhatsApp/2.24.1 A' })).toBe(false);
  });
});
