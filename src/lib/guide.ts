import type { GoalNode } from '../types';
import { examDone } from './examDays';
import { upcomingDeadlines } from './headerSky';
import { SKY_STARS, skyProgress } from './focusSky';
import { shiftLocalISO } from './dates';
import { TRY_IDS, type TryId } from './guideTried';

export { markTried, readTried, TRY_IDS, type TryId } from './guideTried';

/**
 * The guide speaks about the person's own plan: these are the numbers it uses,
 * worked out on the phone from what is already there (nothing is sent anywhere).
 */
export interface GuideFacts {
  /** The header's countdown: the nearest top-level goal with a date. */
  countdown: { title: string; days: number; end: string } | null;
  /** The goal the guide talks about, with its plan's shape. */
  goal: { id: string; title: string; subjects: number; chapters: number } | null;
  /** The nearest open exam goal with a date. */
  exam: { id: string; title: string; end: string; resultDate?: string } | null;
  todayMs: number;
  /** Monday to today. */
  weekMs: number;
  streak: number;
  barHours: number;
  /** Stars lit by today's focus. */
  stars: number;
  /** Minutes of focus for one star, at this bar. */
  minutesPerStar: number;
  /** Focus still needed today to reach the bar (0 once reached). */
  barLeftMs: number;
  backlog: number;
  reminders: number;
  /** Focus sittings kept, and the first day with one. */
  sittings: number;
  firstDay: string | null;
}

export interface GuideFactsInput {
  goals: GoalNode[];
  today: string;
  /** Net focus per local date (ms). */
  byDate: ReadonlyMap<string, number>;
  streak: number;
  barHours: number;
  backlog: number;
  reminders: number;
  sittings: number;
}

/** Monday of the week that holds `iso` (weeks run Monday to Sunday, as in Calendar). */
export function mondayOfISO(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const weekday = new Date(y, m - 1, d).getDay();
  return shiftLocalISO(iso, -((weekday + 6) % 7));
}

export function guideFacts(input: GuideFactsInput): GuideFacts {
  const { goals, today, byDate } = input;
  const open = goals.filter((g) => !examDone(g) && !g.completed);
  const deadlines = upcomingDeadlines(open, today);
  const countdown = deadlines[0] ? { title: deadlines[0].title, days: deadlines[0].days, end: deadlines[0].end } : null;

  const main = (countdown && open.find((g) => g.id === deadlines[0].id)) || open[0] || null;
  const goal = main
    ? {
      id: main.id,
      title: main.title,
      subjects: main.children.length,
      chapters: main.children.reduce((sum, child) => sum + child.children.length, 0),
    }
    : null;

  const exams = open
    .filter((g) => g.exam && g.endDate && g.endDate.slice(0, 10) >= today)
    .sort((a, b) => (a.endDate as string).localeCompare(b.endDate as string));
  const examGoal = exams[0];
  const exam = examGoal
    ? { id: examGoal.id, title: examGoal.title, end: (examGoal.endDate as string).slice(0, 10), resultDate: examGoal.exam?.resultDate }
    : null;

  const todayMs = byDate.get(today) ?? 0;
  const monday = mondayOfISO(today);
  let weekMs = 0;
  let firstDay: string | null = null;
  for (const [day, ms] of byDate) {
    if (ms <= 0) continue;
    if (day >= monday && day <= today) weekMs += ms;
    if (!firstDay || day < firstDay) firstDay = day;
  }

  const barHours = Number.isFinite(input.barHours) && input.barHours > 0 ? input.barHours : 4;
  const sky = skyProgress(todayMs, barHours);
  return {
    countdown,
    goal,
    exam,
    todayMs,
    weekMs,
    streak: Math.max(0, input.streak),
    barHours,
    stars: sky.lit,
    minutesPerStar: Math.round((barHours * 60) / SKY_STARS * 10) / 10,
    barLeftMs: Math.max(0, barHours * 3_600_000 - todayMs),
    backlog: input.backlog,
    reminders: input.reminders,
    sittings: input.sittings,
    firstDay,
  };
}

/** "2h 16m", "45m", "0m". */
export function hoursLabel(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

/** A bar of 4.5 hours reads "4½h". */
export function barLabel(hours: number): string {
  const whole = Math.floor(hours);
  const half = hours - whole >= 0.5;
  return `${whole || (half ? '' : '0')}${half ? '½' : ''}h`;
}

// ── Not tried yet ──

/**
 * What the person has not tried yet: what this phone remembers (`tried`) plus
 * what their data already shows (an exam goal, a reminder, a focus sound).
 */
export function notTriedYet(tried: readonly TryId[], has: { exam: boolean; reminder: boolean; sound: boolean }): TryId[] {
  const done = new Set<TryId>(tried);
  if (has.exam) done.add('exam');
  if (has.reminder) done.add('reminder');
  if (has.sound) done.add('sound');
  return TRY_IDS.filter((id) => !done.has(id));
}

// ── Search ──

export interface GuideEntry {
  /** Topic id and step index, so a result opens at that step. */
  topic: string;
  step: number;
  title: string;
  text: string;
}

/** Entries that hold every word typed (start of a word), titles first. */
export function searchGuide(query: string, entries: readonly GuideEntry[]): GuideEntry[] {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return [];
  const hit = (text: string, word: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu').test(text);
  return entries
    .map((entry) => {
      const all = `${entry.title} ${entry.text}`;
      if (!words.every((word) => hit(all, word))) return null;
      return { entry, score: words.filter((word) => hit(entry.title, word)).length };
    })
    .filter((row): row is { entry: GuideEntry; score: number } => row !== null)
    .sort((a, b) => b.score - a.score)
    .map((row) => row.entry);
}
