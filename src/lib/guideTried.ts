import { STORAGE_KEYS } from './storageKeys';

/** Features the guide suggests until they have been used on this phone, in this order. */
export const TRY_IDS = ['exam', 'ambient', 'week', 'reminder', 'sound', 'stories'] as const;
export type TryId = (typeof TRY_IDS)[number];

/** Remember that a feature was used (the guide's Not tried yet row drops it). */
export function markTried(id: TryId): void {
  try {
    const seen = readTried();
    if (seen.includes(id)) return;
    localStorage.setItem(STORAGE_KEYS.guideTried, JSON.stringify([...seen, id]));
  } catch {
    /* Private mode: the row just keeps suggesting it. */
  }
}

export function readTried(): TryId[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.guideTried) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id): id is TryId => (TRY_IDS as readonly string[]).includes(id)) : [];
  } catch {
    return [];
  }
}

