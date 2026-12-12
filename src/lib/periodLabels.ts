/** How a week or month is named on Calendar's review and the Extra focus page. */
import type { PeriodRange } from './periodStats';

export const weekday = (iso: string, style: 'short' | 'long' = 'short') => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: style });
export const dayMonth = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const monthName = (iso: string, year = false) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, year ? { month: 'long', year: 'numeric' } : { month: 'long' });

export function rangeTitle(range: PeriodRange): string {
  if (range.kind === 'month') return monthName(range.start, true);
  const sameMonth = range.start.slice(0, 7) === range.end.slice(0, 7);
  return sameMonth
    ? /^\d/.test(dayMonth(range.start)) // "8 – 14 Jun" or "Jun 8 – 14", as the phone writes dates
      ? `${Number(range.start.slice(8))} – ${dayMonth(range.end)}`
      : `${dayMonth(range.start)} – ${Number(range.end.slice(8))}`
    : `${dayMonth(range.start)} – ${dayMonth(range.end)}`;
}

/** "This week", "Last month", "3 weeks ago"; an older month is its name. */
export function periodEyebrow(range: PeriodRange, back: number): string {
  const week = range.kind === 'week';
  if (back === 0) return week ? 'This week' : 'This month';
  if (back === 1) return week ? 'Last week' : 'Last month';
  return week ? `${back} weeks ago` : monthName(range.start);
}
