import { STORAGE_KEYS } from './storageKeys';
import { APP_VERSION } from './version';

/**
 * Once a day, when YouDO opens online, it tells the server "this phone opened
 * YouDO today" (supabase/admin_hub.sql, record_app_open): a random number for
 * the phone and the app version, nothing else. The server adds who is signed
 * in. It lets the owner count people who use YouDO without an account.
 * Settings → About and updates → Count my visits turns it off.
 */

// Read storage inside try: some runtimes (and tests) have no localStorage at all.
export function usageCountOn(storage?: Pick<Storage, 'getItem'>): boolean {
  try { return (storage ?? localStorage).getItem(STORAGE_KEYS.usageCount) !== 'false'; } catch { return true; }
}

export function setUsageCountOn(on: boolean, storage?: Pick<Storage, 'setItem'>): void {
  try { (storage ?? localStorage).setItem(STORAGE_KEYS.usageCount, on ? 'true' : 'false'); } catch { /* the default stays on */ }
}

export function localDay(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** The phone's random number, made once. It is not linked to anything on the phone. */
export function deviceNumber(storage: Pick<Storage, 'getItem' | 'setItem'>, make: () => string): string {
  const known = storage.getItem(STORAGE_KEYS.deviceNumber);
  if (known && /^[0-9a-f-]{36}$/i.test(known)) return known;
  const fresh = make();
  storage.setItem(STORAGE_KEYS.deviceNumber, fresh);
  return fresh;
}

/** Whether today's note is still to be sent. */
export function openDue(storage: Pick<Storage, 'getItem'>, today: string, online: boolean): boolean {
  if (!online || !usageCountOn(storage)) return false;
  return storage.getItem(STORAGE_KEYS.lastOpenNote) !== today;
}

/** The websites whose visits count (YouDO's own address and its older one). */
const COUNTED_SITES = new Set(['youdo-app.vercel.app', 'tu-do-psi.vercel.app']);
// Link-preview robots (TelegramBot, WhatsApp/2.x, Discordbot) are not people; in-app browsers (Telegram, Instagram) are.
const NOT_A_PERSON = /bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|^whatsapp\/|embedly|preview/i;

export interface VisitContext {
  /** The development server (npm run dev): never counted. */
  dev: boolean;
  /** The Android app (Capacitor). */
  native: boolean;
  /** The website's host name. */
  host: string;
  /** An automated browser (navigator.webdriver). */
  automated: boolean;
  userAgent: string;
}

/**
 * Whether this open is a real person's, so Growth stays clean: the Android app
 * or YouDO's own website, never the development server, a preview or test copy,
 * an automated browser or a bot (search engines, link previews).
 */
export function countableVisit(context: VisitContext): boolean {
  if (context.dev || context.automated || NOT_A_PERSON.test(context.userAgent)) return false;
  return context.native || COUNTED_SITES.has(context.host);
}

function visitContext(): VisitContext {
  const capacitor = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return {
    dev: Boolean(import.meta.env?.DEV),
    native: Boolean(capacitor?.isNativePlatform?.()),
    host: location.hostname,
    automated: Boolean(navigator.webdriver),
    userAgent: navigator.userAgent || '',
  };
}

let sending = false;

export async function noteAppOpen(): Promise<void> {
  if (sending) return;
  try {
    const today = localDay();
    if (!openDue(localStorage, today, navigator.onLine) || !countableVisit(visitContext())) return;
    sending = true;
    const device = deviceNumber(localStorage, () => crypto.randomUUID());
    const { supabase } = await import('./supabase');
    const { error } = await supabase.rpc('record_app_open', { opened_device: device, opened_version: APP_VERSION });
    if (!error) localStorage.setItem(STORAGE_KEYS.lastOpenNote, today);
  } catch {
    // Offline, storage blocked or an older server: try again next time.
  } finally {
    sending = false;
  }
}
