/**
 * Exam goals: the card Today shows around the exam, the phone notifications,
 * and the numbers behind them. Pure functions; loaded only when an exam goal
 * exists (examDays.ts holds the first-screen part).
 */
import type { GoalExam, GoalNode, Task, TaskSession } from '../types';
import { daysBetweenLocalISO, localISODate, shiftLocalISO } from './dates';
import { examDone } from './examDays';
import { pathNodes, rollupPct } from './goalTree';
import { splitSessionBySlot, TIME_SLOTS, type TimeSlotId } from './periodStats';
import { isCountableSession } from './sessionStats';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isoOf = (s?: string) => (s && ISO.test(s.slice(0, 10)) ? s.slice(0, 10) : null);

/** With no result date, YouDO asks about it every 2 weeks. */
export const ASK_EVERY_DAYS = 14;
/** From this hour on exam day, the card asks how it went. */
export const EVENING_HOUR = 17;

/**
 * eve: the day before; day: exam day; after: exam evening (and the next day)
 * until told how it went; result: result day (or the 2-weekly ask) until told.
 */
export type ExamMoment = 'eve' | 'day' | 'after' | 'result';

/** The day YouDO next asks about the result, or null before the exam / without an exam day. */
export function resultDue(goal: Pick<GoalNode, 'endDate' | 'exam'>): string | null {
  const examDay = isoOf(goal.endDate);
  if (!goal.exam || !examDay) return null;
  return isoOf(goal.exam.askOn) ?? isoOf(goal.exam.resultDate) ?? shiftLocalISO(examDay, ASK_EVERY_DAYS);
}

/** What the Today card should say about this goal now, if anything. */
export function examMoment(goal: Pick<GoalNode, 'endDate' | 'exam'>, today: string, hour: number): ExamMoment | null {
  const examDay = isoOf(goal.endDate);
  if (!goal.exam || !examDay || examDone(goal)) return null;
  const until = daysBetweenLocalISO(today, examDay);
  if (until === 1) return 'eve';
  if (until === 0) return hour < EVENING_HOUR ? 'day' : goal.exam.felt ? null : 'after';
  if (until > 1) return null;
  const due = resultDue(goal);
  if (due && today >= due) return 'result';
  if (until === -1 && !goal.exam.felt) return 'after';
  return null;
}

export interface ExamCardPick { goal: GoalNode; moment: ExamMoment }

const ORDER: Record<ExamMoment, number> = { result: 0, after: 1, day: 2, eve: 3 };

/** The one exam card Today shows: result first, then how it went, exam day, the eve. */
export function pickExamCard(goals: GoalNode[], today: string, hour: number, closed: (key: string) => boolean): ExamCardPick | null {
  let best: ExamCardPick | null = null;
  for (const goal of goals) {
    const moment = examMoment(goal, today, hour);
    if (!moment || closed(cardKey(goal.id, moment, today))) continue;
    if (!best || ORDER[moment] < ORDER[best.moment]) best = { goal, moment };
  }
  return best;
}

/** A closed card stays closed for the rest of that day. */
export const cardKey = (goalId: string, moment: ExamMoment, today: string) => `${goalId}:${moment}:${today}`;

/** Saying "Not out yet": ask again on the new date, or in 2 weeks. */
export function notOutYet(exam: GoalExam, today: string, newDate?: string): GoalExam {
  const date = isoOf(newDate);
  if (date && date > today) return { ...exam, resultDate: date, askOn: undefined };
  return { ...exam, askOn: shiftLocalISO(today, ASK_EVERY_DAYS) };
}

/* ─── Notifications ─────────────────────────────────────────────────────── */

export interface ExamAlarm { key: string; at: Date; title: string; body: string }

const at = (iso: string, hour: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0, 0);
};

/**
 * The phone notifications for every exam goal still in play: the evening
 * before, exam morning, that evening (until told how it went) and result day,
 * or with no result date every 2 weeks (the next three). Only future ones.
 */
export function examAlarms(goals: GoalNode[], now: Date): ExamAlarm[] {
  const out: ExamAlarm[] = [];
  for (const g of goals) {
    const examDay = isoOf(g.endDate);
    if (!g.exam || !examDay || examDone(g)) continue;
    const t = g.title;
    out.push({ key: `${g.id}:eve`, at: at(shiftLocalISO(examDay, -1), 19), title: `${t} is tomorrow`, body: 'Pack your admit card and ID, and sleep early. You\'re ready.' });
    out.push({ key: `${g.id}:day`, at: at(examDay, 7), title: 'All the best today', body: `${t}: breathe, read each question twice, and trust the work.` });
    if (!g.exam.felt) out.push({ key: `${g.id}:after`, at: at(examDay, 19), title: 'You did it. Rest tonight.', body: `When you're ready, tell YouDO how ${t} went.` });
    const result = isoOf(g.exam.resultDate);
    const due = resultDue(g) as string;
    if (result && !g.exam.askOn) {
      out.push({ key: `${g.id}:result`, at: at(result, 10), title: `${t}: result day`, body: 'Whatever it says, your hours are yours. Tell YouDO when you\'re ready.' });
    } else {
      for (let i = 0; i < 3; i++) {
        out.push({ key: `${g.id}:ask${i}`, at: at(shiftLocalISO(due, i * ASK_EVERY_DAYS), 10), title: `Are the ${t} results out?`, body: 'Tell YouDO when you know.' });
      }
    }
  }
  return out.filter((a) => a.at.getTime() > now.getTime()).sort((a, b) => a.at.getTime() - b.at.getTime());
}

/* ─── The goal's hours ──────────────────────────────────────────────────── */

export interface ExamStats {
  ms: number;
  /** Days with focus on this goal. */
  days: number;
  /** Longest run of days in a row with focus on it. */
  bestRun: number;
  sittings: number;
  /** The time slot with the most focus, and its share. */
  topSlot: { id: TimeSlotId; label: string; share: number } | null;
  /** The part (top-level branch) that got the least time, with its share and progress. */
  weakest: { title: string; share: number; pct: number } | null;
}

/** The goal's branch (its direct child) a node sits under, the goal itself when it is the node. */
function branchOf(goal: GoalNode, nodeId: string): GoalNode | null | undefined {
  if (goal.id === nodeId) return null;
  const path = pathNodes(goal, nodeId);
  return path.length ? path[1] : undefined;
}

export function examStats(goal: GoalNode, history: Record<string, TaskSession[]>, tasks: Task[]): ExamStats {
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const daySet = new Set<string>();
  const slotMs = new Map<TimeSlotId, number>();
  const branchMs = new Map<string, number>();
  let ms = 0;
  let sittings = 0;
  for (const [taskId, sessions] of Object.entries(history)) {
    const task = taskById.get(taskId);
    for (const s of sessions) {
      if (!isCountableSession(s)) continue;
      const nodeId = s.goalNodeId ?? task?.goalNodeId ?? s.goalId ?? task?.goalId;
      if (!nodeId) continue;
      const branch = branchOf(goal, nodeId);
      if (branch === undefined) continue;
      ms += s.netFocusMs;
      sittings += 1;
      if (branch) branchMs.set(branch.id, (branchMs.get(branch.id) ?? 0) + s.netFocusMs);
      for (const part of splitSessionBySlot(s)) {
        if (part.ms <= 0) continue;
        daySet.add(part.date);
        slotMs.set(part.slot, (slotMs.get(part.slot) ?? 0) + part.ms);
      }
    }
  }
  const days = [...daySet].sort();
  let bestRun = 0;
  let run = 0;
  days.forEach((d, i) => {
    run = i > 0 && shiftLocalISO(days[i - 1], 1) === d ? run + 1 : 1;
    bestRun = Math.max(bestRun, run);
  });
  const slotTotal = [...slotMs.values()].reduce((a, b) => a + b, 0);
  let topSlot: ExamStats['topSlot'] = null;
  for (const slot of TIME_SLOTS) {
    const v = slotMs.get(slot.id) ?? 0;
    if (v > 0 && (!topSlot || v > topSlot.share * slotTotal)) topSlot = { id: slot.id, label: slot.label, share: v / slotTotal };
  }
  let weakest: ExamStats['weakest'] = null;
  if (goal.children.length >= 2 && ms > 0) {
    for (const child of goal.children) {
      const share = (branchMs.get(child.id) ?? 0) / ms;
      if (!weakest || share < weakest.share) weakest = { title: child.title, share, pct: rollupPct(child) };
    }
  }
  return { ms, days: days.length, bestRun, sittings, topSlot, weakest };
}

/** Hours for a card: "412h", "45m" under an hour. */
export function hoursLabel(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `${h}h` : `${Math.round(ms / 60_000)}m`;
}

/** The same in words: "1 hour", "254 hours" (under an hour stays "45m"). */
export function hoursWords(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `${h} ${h === 1 ? 'hour' : 'hours'}` : hoursLabel(ms);
}

/** "Your best time was mornings (46%). GS Paper III got only 14% of your time and ended at 52%." */
export function hoursSay(stats: ExamStats): string | null {
  const parts: string[] = [];
  if (stats.topSlot && stats.topSlot.share < 0.999) parts.push(`Your best time was ${stats.topSlot.label.toLowerCase()}s (${Math.round(stats.topSlot.share * 100)}%).`);
  if (stats.weakest && stats.weakest.share < 0.25) {
    const share = Math.round(stats.weakest.share * 100);
    parts.push(`${stats.weakest.title} got ${share > 0 ? `only ${share}% of your time` : 'no focus time'} and ended at ${stats.weakest.pct}%.`);
  }
  return parts.length ? parts.join(' ') : null;
}

/** Today as YYYY-MM-DD and the hour, from one clock reading. */
export function clockNow(now = new Date()): { today: string; hour: number } {
  return { today: localISODate(now), hour: now.getHours() };
}

/* ─── Exam journey (the timeline inside an exam goal) ───────────────────── */

export type JourneyStepId = 'exam' | 'felt' | 'result' | 'poster' | 'story' | 'plan';

export interface JourneyStep {
  id: JourneyStepId;
  /** done: ticked; now: the first step waiting; later: waiting after it. */
  state: 'done' | 'now' | 'later';
  /** The line under the step when opened. */
  detail: string;
  /** The short line under the dot when folded. */
  short: string;
  /** The step waiting can be done now (the result only once it is out). */
  actionable: boolean;
}

const FELT_LABEL = { well: '😊 Went well', okay: '😐 Okay', tough: '😣 Tough', skipped: 'Skipped' } as const;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${Number(iso.slice(8, 10))} ${SHORT_MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const long = (iso: string) => `${short(iso)} ${iso.slice(0, 4)}`;

/**
 * The steps of an exam goal from its exam day on: the exam, how it went (told
 * or skipped), the result, and after "Not this time" a new plan (ticked once
 * a newer goal exists). Only the first step waiting can be acted on, and the
 * result only once it is out; after I made it, the poster and the success
 * story can each be done in any order. `story` is that story's step (null when
 * it can't be shared: signed out or not loaded). Null before the exam day or
 * for a non-exam goal.
 */
export function examJourney(goal: Pick<GoalNode, 'endDate' | 'exam'>, today: string, newerGoal = false,
  story: { done: boolean; detail: string; short: string; actionable: boolean } | null = null): JourneyStep[] | null {
  const examDay = isoOf(goal.endDate);
  const exam = goal.exam;
  if (!exam || !examDay || (today < examDay && !exam.outcome)) return null;
  type Raw = { id: JourneyStepId; done: boolean; detail: string; short: string; ready?: boolean; free?: boolean };
  const raw: Raw[] = [{ id: 'exam', done: true, detail: long(examDay), short: short(examDay) }];
  const felt = exam.felt ? FELT_LABEL[exam.felt] : exam.outcome ? 'Not told' : null;
  raw.push({ id: 'felt', done: Boolean(felt), detail: felt ?? 'Just for you. It helps YouDO on result day.', short: felt ?? 'waiting', ready: true });
  if (exam.outcome) {
    const when = exam.doneAt ? short(localISODate(new Date(exam.doneAt))) : '';
    const made = exam.outcome === 'made';
    raw.push({ id: 'result', done: true, detail: `${made ? '🎉 You made it' : '🌱 Not this time'}${when ? ` · ${when}` : ''}`, short: `${made ? '🎉' : '🌱'} ${when}`.trim() });
    if (made) {
      const saved = exam.poster?.savedAt;
      const on = saved ? short(localISODate(new Date(saved))) : '';
      raw.push({ id: 'poster', done: Boolean(saved), detail: saved ? `Saved · ${on}` : 'Your hours on one picture, to save or share', short: saved ? 'saved' : 'waiting', ready: true, free: true });
      if (story) raw.push({ id: 'story', done: story.done, detail: story.detail, short: story.short, ready: story.actionable, free: true });
    }
    if (!made) raw.push({ id: 'plan', done: newerGoal, detail: newerGoal ? 'Started' : 'A fresh goal, when you\'re ready', short: newerGoal ? 'started' : 'waiting', ready: true });
  } else {
    const due = resultDue(goal) as string;
    const result = isoOf(exam.resultDate);
    const known = Boolean(result && !exam.askOn);
    const isDue = today >= due;
    const detail = isDue
      ? (known ? `Out since ${short(result as string)}` : 'Are the results out?')
      : known ? `Out on ${short(result as string)} · YouDO will ask that day` : `Not known yet · YouDO asks on ${short(due)}`;
    raw.push({ id: 'result', done: false, detail, short: isDue ? 'waiting' : short(due), ready: isDue });
  }
  let seenNow = false;
  return raw.map(({ id, done, detail, short: line, ready, free }): JourneyStep => {
    if (done) return { id, state: 'done', detail, short: line, actionable: false };
    if (free) {
      const state = seenNow ? 'later' : 'now';
      seenNow = true;
      return { id, state, detail, short: line, actionable: Boolean(ready) };
    }
    const state = seenNow ? 'later' : 'now';
    const actionable = !seenNow && Boolean(ready);
    seenNow = true;
    return { id, state, detail, short: line, actionable };
  });
}

/** How many steps can be done now: the folded line's "1 step waiting". */
export const journeyWaiting = (steps: JourneyStep[]) => steps.filter((s) => s.actionable).length;
