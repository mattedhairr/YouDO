/**
 * Whose stars a night sky shows. Stars are earned by the day's focus, but a
 * night runs past midnight: from midnight until sunrise it still belongs to
 * the evening it began in, so its stars stay (the same pattern, from that
 * evening's date) and focus done after midnight adds to them. From sunrise
 * the day is the calendar's again. The streak and the daily bar are not
 * touched: they still count by the calendar day.
 */
import { shiftLocalISO } from './dates';

export interface NightStars {
  /** The date whose star pattern the sky shows. */
  dateKey: string;
  /** The focus the stars are earned by. */
  focusMs: number;
}

/**
 * `today` is the local date, `hour` the local time in hours, `sunrise` today's
 * sunrise in hours; `todayMs` and `yesterdayMs` the focus counted on each date.
 */
export function nightStars(today: string, hour: number, sunrise: number, todayMs: number, yesterdayMs: number): NightStars {
  if (Number.isFinite(sunrise) && hour < sunrise) {
    return { dateKey: shiftLocalISO(today, -1), focusMs: Math.max(0, yesterdayMs) + Math.max(0, todayMs) };
  }
  return { dateKey: today, focusMs: Math.max(0, todayMs) };
}
