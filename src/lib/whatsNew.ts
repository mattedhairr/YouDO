import { STORAGE_KEYS } from './storageKeys';

/**
 * What's new (WhatsNew.tsx): a few cards about the newest features, shown
 * once to people who update. A fresh install gets the start tour instead,
 * which already covers them, so it is marked seen when the tour or the guide
 * closes. Change the id when a later release brings its own cards.
 */
export const WHATS_NEW_ID = 'exam-days';

/** Due only for someone who used YouDO before (they saw the guide or the tour) and hasn't seen these cards. */
export function whatsNewDue(seenHelp: boolean, seenId: string | null, id = WHATS_NEW_ID): boolean {
  return seenHelp && seenId !== id;
}

export function readWhatsNewSeen(): string | null {
  try { return localStorage.getItem(STORAGE_KEYS.whatsNewSeen); } catch { return null; }
}

export function markWhatsNewSeen(id = WHATS_NEW_ID): void {
  try { localStorage.setItem(STORAGE_KEYS.whatsNewSeen, id); } catch { /* private mode: it may show again */ }
}
