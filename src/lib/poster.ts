/**
 * The journey poster: what it says, worked out from the goal, its hours and
 * the user's choices. Pure; the drawing is in posterDraw.ts. Nothing here or
 * there goes to the server: only the choices are saved, with the goal.
 */
import type { ExamPoster, GoalNode } from '../types';
import type { ExamStats } from './exam';
import { streakWords, type BarStreak } from './barHistory';

export const POSTER_LINE_MAX = 60;
export const POSTER_NAME_MAX = 32;
export const POSTER_EXAM_MAX = 40;
export const POSTER_RANK_MAX = 16;
/** The picture's size: a phone story, 9:16. */
export const POSTER_W = 1080;
export const POSTER_H = 1920;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO = /^\d{4}-\d{2}-\d{2}/;
const monthYear = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export interface PosterView {
  /** Small capitals above the medal. */
  eyebrow: string;
  /** The medal's heart: a label, the big words, a line under them. */
  heart: { label: string; big: string; under: string; isRank: boolean };
  name: string | null;
  /** The line under the name: the dates, with the exam when the medal shows a rank. */
  detail: string;
  facts: { value: string; label: string }[];
  /** "41-day streak: I studied 4h or more every day." under the numbers. */
  streakLine: string | null;
  quote: string | null;
}

const clip = (s: string | undefined, max: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** "AIR 318" → label "All India Rank", "318"; "State rank 12" → "State rank", "12"; "1204" → "Rank", "1,204". */
export function splitRank(raw: string): { label: string; value: string } | null {
  const text = clip(raw, POSTER_RANK_MAX);
  if (!text) return null;
  const m = text.match(/^(.*?)[\s#:-]*([\d][\d,]*)$/);
  if (!m) return { label: 'Rank', value: text };
  const digits = m[2].replace(/,/g, '');
  const value = Number(digits).toLocaleString('en-IN');
  const prefix = m[1].trim();
  const label = !prefix ? 'Rank' : /^air$/i.test(prefix) ? 'All India Rank' : prefix;
  return { label, value };
}

/** "Aug 2026 – May 2027" from the goal's start (or creation) to its exam day. */
export function posterDates(goal: Pick<GoalNode, 'startDate' | 'endDate' | 'createdAt'>): string {
  const end = goal.endDate && ISO.test(goal.endDate) ? goal.endDate : null;
  const start = goal.startDate && ISO.test(goal.startDate)
    ? goal.startDate
    : goal.createdAt > Date.UTC(2020, 0, 1) ? new Date(goal.createdAt).toISOString().slice(0, 10) : null;
  if (start && end) return monthYear(start) === monthYear(end) ? monthYear(end) : `${monthYear(start)} – ${monthYear(end)}`;
  return end ? monthYear(end) : start ? monthYear(start) : '';
}

/** The exam's name on the poster: the user's, or the goal's title. */
export const posterExam = (goal: Pick<GoalNode, 'title'>, poster?: ExamPoster) => clip(poster?.examName, POSTER_EXAM_MAX) || clip(goal.title, POSTER_EXAM_MAX);

/** The name on the poster: the user's, or the account's. */
export const posterName = (poster: ExamPoster | undefined, accountName: string | null) => clip(poster?.name, POSTER_NAME_MAX) || clip(accountName ?? '', POSTER_NAME_MAX);

const hoursText = (ms: number) => {
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `${h.toLocaleString('en-IN')}h` : `${Math.round(ms / 60_000)}m`;
};

export function posterView(
  goal: Pick<GoalNode, 'title' | 'startDate' | 'endDate' | 'createdAt'>,
  stats: Pick<ExamStats, 'ms' | 'days'>,
  poster: ExamPoster | undefined,
  accountName: string | null,
  /** The longest streak over the goal's dates, by each day's bar. */
  streak: BarStreak | null = null,
): PosterView {
  const hasStreak = Boolean(streak && streak.days > 1);
  const exam = posterExam(goal, poster);
  const dates = posterDates(goal);
  const showHours = poster?.showHours !== false && stats.ms > 0;
  const rank = poster?.rankOn ? splitRank(poster.rank ?? '') : null;
  const name = poster?.showName === false ? null : posterName(poster, accountName) || null;
  const heart = rank
    ? { label: rank.label, big: rank.value, under: exam, isRank: true }
    : { label: 'The result', big: 'I made it', under: showHours ? `${Math.floor(stats.ms / 3_600_000).toLocaleString('en-IN')} hours of focus` : exam, isRank: false };
  const facts = [
    ...(showHours ? [{ value: hoursText(stats.ms), label: 'focused' }] : []),
    { value: String(stats.days), label: stats.days === 1 ? 'day' : 'days' },
    ...(hasStreak && streak ? [{ value: String(streak.days), label: 'day streak' }] : []),
  ];
  return {
    eyebrow: rank ? 'I made it' : exam,
    heart,
    name,
    detail: rank ? [exam, dates].filter(Boolean).join(' · ') : dates,
    facts: stats.days > 0 ? facts : [],
    streakLine: hasStreak && streak ? streakWords(streak) : null,
    quote: clip(poster?.line, POSTER_LINE_MAX) || null,
  };
}

/** "YouDO-UPSC-CSE-2027.png": the same name each time, so a new save replaces the old one. */
export function posterFileName(exam: string): string {
  const slug = exam.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 40);
  return `YouDO-${slug || 'poster'}.png`;
}

/** The poster's choices as saved, keeping only what it knows (backups, old apps). */
export function cleanPoster(raw: unknown): ExamPoster | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const p = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : undefined);
  const flag = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
  const out: ExamPoster = {
    showName: flag(p.showName),
    name: text(p.name, POSTER_NAME_MAX),
    examName: text(p.examName, POSTER_EXAM_MAX),
    rankOn: flag(p.rankOn),
    rank: text(p.rank, POSTER_RANK_MAX),
    showHours: flag(p.showHours),
    line: text(p.line, POSTER_LINE_MAX),
    savedAt: typeof p.savedAt === 'number' && Number.isFinite(p.savedAt) ? p.savedAt : undefined,
  };
  for (const key of Object.keys(out) as (keyof ExamPoster)[]) if (out[key] === undefined) delete out[key];
  return out;
}
