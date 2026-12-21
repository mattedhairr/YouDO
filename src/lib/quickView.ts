/**
 * The computer layout's Quick view: up to three cards beside Today, chosen and
 * ordered by the user (Customize). Reminders always sit above them.
 */
export type QuickCard = 'ring' | 'room' | 'week' | 'backlog' | 'tomorrow' | 'goal';

export const QUICK_CARDS: { id: QuickCard; title: string; hint: string }[] = [
  { id: 'ring', title: "Today's ring", hint: 'Your 24-hour ring and streak' },
  { id: 'room', title: 'Your room', hint: 'Who is studying right now' },
  { id: 'week', title: 'This week', hint: 'Each day against your bar' },
  { id: 'backlog', title: 'Backlog', hint: 'Missed tasks to plan again' },
  { id: 'tomorrow', title: 'Tomorrow', hint: 'What is planned next' },
  { id: 'goal', title: 'Goal progress', hint: 'Top goal and its next step' },
];

export const QUICK_MAX = 3;
export const QUICK_DEFAULT: QuickCard[] = ['ring', 'room'];
export const QUICK_KEY = 'youdo-quick-view-v1';

const known = new Set<string>(QUICK_CARDS.map((c) => c.id));

/** The saved choice, cleaned: known cards only, once each, at most three. Unreadable → the default. */
export function parseQuickView(raw: string | null): QuickCard[] {
  if (raw === null) return [...QUICK_DEFAULT];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [...QUICK_DEFAULT];
    const out: QuickCard[] = [];
    for (const id of list) if (typeof id === 'string' && known.has(id) && !out.includes(id as QuickCard)) out.push(id as QuickCard);
    return out.slice(0, QUICK_MAX);
  } catch {
    return [...QUICK_DEFAULT];
  }
}

/** Turns a card on (at the end) or off. A fourth card is refused: the list comes back unchanged. */
export function toggleQuickCard(list: QuickCard[], id: QuickCard): QuickCard[] {
  if (list.includes(id)) return list.filter((c) => c !== id);
  if (list.length >= QUICK_MAX) return list;
  return [...list, id];
}

/** Moves a shown card to another shown card's place (drag to reorder). */
export function moveQuickCard(list: QuickCard[], id: QuickCard, to: QuickCard): QuickCard[] {
  const from = list.indexOf(id);
  const at = list.indexOf(to);
  if (from < 0 || at < 0 || from === at) return list;
  const next = list.filter((c) => c !== id);
  next.splice(at, 0, id);
  return next;
}

/** Every card in Customize's order: the shown ones first, in their order, then the rest. */
export function customizeOrder(list: QuickCard[]): QuickCard[] {
  return [...list, ...QUICK_CARDS.map((c) => c.id).filter((id) => !list.includes(id))];
}
