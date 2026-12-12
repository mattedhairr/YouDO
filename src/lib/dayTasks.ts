/**
 * One task on one day of Calendar, in plain words: what its row says when
 * closed (focus time, "No timer" or "Missed"; "Late"), and how it was done
 * once opened (facts, and its steps).
 */
import type { Task, TaskSession } from '../types';
import { daysBetweenLocalISO, localISODate } from './dates';
import { isOpenBacklogTask, isTaskComplete } from './goalTree';
import { dayMonth } from './periodLabels';
import { focusLabel } from './daySessions';
import { isCountableSession, isManualSession, sessionOverlapsLocalDate } from './sessionStats';
import { taskOccurrenceOnDate } from './taskTimeline';

export type DayTaskState = 'missed' | 'open' | 'done';

export interface DayTaskFact {
  icon: 'day' | 'late' | 'no-timer' | 'focus' | 'missed';
  text: string;
}

export interface DayTaskStep {
  label: string;
  done: boolean;
  /** Ticked by hand while the rest was done in sessions. */
  withoutTimer: boolean;
}

export interface DayTaskInfo {
  state: DayTaskState;
  /** Beside the title: the day's focus, "No timer", "Done early", "Missed", or nothing yet. */
  value: string;
  valueTone: 'focus' | 'quiet' | 'missed';
  /** Under it: "Late", "Done later", "1 of 3 steps". */
  note: string;
  /** How and when it was done, one plain sentence each; never empty. */
  facts: DayTaskFact[];
  steps: DayTaskStep[];
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Focus on this task: on `date`, and on the days before it. */
function focusAround(rows: TaskSession[], date: string) {
  let today = 0;
  let sessions = 0;
  let earlier = 0;
  for (const row of rows) {
    if (isManualSession(row) || !isCountableSession(row)) continue;
    const slice = sessionOverlapsLocalDate(row, date);
    if (slice && slice.netFocusMs > 0) {
      today += slice.netFocusMs;
      sessions++;
    } else if (localISODate(new Date(row.startTime)) < date) {
      earlier += row.netFocusMs;
    }
  }
  return { today, sessions, earlier };
}

/**
 * Which steps were finished in a session by `date`, whether any were ticked
 * outside one, and the last day something was finished.
 */
function finishedBy(rows: TaskSession[], date: string) {
  const inSession = new Set<number>();
  let wholeInSession = false;
  let anyInSession = false;
  let lastDay: string | null = null;
  for (const row of rows) {
    const day = localISODate(new Date(row.startTime));
    if (day > date) continue;
    const manual = isManualSession(row);
    if (!manual && !isCountableSession(row)) continue;
    const steps = row.completedStepIndices ?? [];
    if (row.completed !== true && steps.length === 0) continue;
    const ended = localISODate(new Date(Math.max(row.startTime, row.endTime)));
    if (!lastDay || ended > lastDay) lastDay = ended;
    if (manual) continue;
    anyInSession = true;
    steps.forEach((index) => inSession.add(index));
    if (row.completed === true && steps.length === 0) wholeInSession = true;
  }
  return { inSession, wholeInSession, anyInSession, lastDay };
}

/**
 * `done` holds the task's steps as they stand (a live Goals task can have them
 * out of order); without it they follow the card's progress.
 */
export function dayTaskInfo(
  task: Task,
  date: string,
  today: string,
  rows: TaskSession[],
  done: boolean[] = task.steps.map((_, index) => index < task.progress),
): DayTaskInfo | null {
  const occurrence = taskOccurrenceOnDate(task, date, today);
  if (!occurrence) return null;
  const focus = focusAround(rows, date);
  const steps = (withoutTimer: (index: number) => boolean): DayTaskStep[] =>
    task.steps.map((label, index) => ({ label, done: done[index] === true, withoutTimer: done[index] === true && withoutTimer(index) }));
  const earliestMiss = [...(task.pastFailedNativeDates ?? [])].sort().find((day) => day < date);

  if (occurrence.kind === 'failed') {
    const facts: DayTaskFact[] = [];
    if (focus.today > 0) facts.push({ icon: 'focus', text: `Focused ${focusLabel(focus.today)} that day, but not finished` });
    if (occurrence.resolved) {
      const later = task.targetDate && task.targetDate > date ? task.targetDate : null;
      facts.push({ icon: 'late', text: later ? `Done later, on ${dayMonth(later)}` : 'Done later' });
    } else if (task.targetDate && task.targetDate > date && task.targetDate >= today) {
      facts.push({ icon: 'day', text: task.targetDate === today ? 'Planned again for today' : `Planned again for ${dayMonth(task.targetDate)}` });
    } else if (isOpenBacklogTask(task, today)) {
      facts.push({ icon: 'missed', text: 'Not done yet, waiting in Backlog' });
    } else {
      facts.push({ icon: 'missed', text: 'Not done that day' });
    }
    return {
      state: 'missed',
      value: 'Missed',
      valueTone: 'missed',
      note: occurrence.resolved ? 'Done later' : '',
      facts,
      steps: occurrence.resolved || !done.some(Boolean) ? [] : steps(() => false),
    };
  }

  const facts: DayTaskFact[] = [];
  if (!isTaskComplete(task)) {
    const count = done.filter(Boolean).length;
    facts.push(focus.today > 0
      ? { icon: 'focus', text: `Focused ${focusLabel(focus.today)} so far, in ${plural(focus.sessions, 'session')}` }
      : { icon: 'day', text: date > today ? 'Planned for this day' : 'Not started yet' });
    if (earliestMiss) facts.push({ icon: 'late', text: `First planned for ${dayMonth(earliestMiss)}` });
    return {
      state: 'open',
      value: focus.today > 0 ? focusLabel(focus.today) : '',
      valueTone: 'focus',
      note: count > 0 && task.steps.length > 1 ? `${count} of ${task.steps.length} steps` : '',
      facts,
      steps: steps(() => false),
    };
  }

  const how = finishedBy(rows, date);
  const late = occurrence.kind === 'backlog-completed' && task.originalTargetDate ? daysBetweenLocalISO(task.originalTargetDate, date) : 0;
  const early = !late && how.lastDay && how.lastDay < date && focus.today <= 0 ? how.lastDay : null;
  if (late > 0) facts.push({ icon: 'late', text: `Planned for ${dayMonth(task.originalTargetDate!)}, done ${plural(late, 'day')} late` });
  else if (early) facts.push({ icon: 'day', text: `Done early, on ${dayMonth(early)}` });
  else if (how.lastDay) facts.push({ icon: 'day', text: `Done on the planned day${focus.sessions > 0 ? `, in ${plural(focus.sessions, 'session')}` : ''}` });
  if (!late && earliestMiss) facts.push({ icon: 'late', text: `First planned for ${dayMonth(earliestMiss)}` });
  // Nothing finished in a session: it was ticked by hand, whether or not the timer ran before.
  const byHand = !how.anyInSession;
  if (byHand) facts.push({ icon: 'no-timer', text: focus.today > 0 ? 'Marked done outside a session' : 'Marked done without the timer' });
  if (focus.earlier > 0) facts.push({ icon: 'focus', text: `Focused ${focusLabel(focus.earlier)} on earlier days` });
  return {
    state: 'done',
    value: focus.today > 0 ? focusLabel(focus.today) : early && !byHand ? 'Done early' : 'No timer',
    valueTone: focus.today > 0 ? 'focus' : 'quiet',
    note: late > 0 ? 'Late' : '',
    facts,
    // When every step was ticked by hand the fact above already says so.
    steps: steps((index) => !byHand && !how.wholeInSession && !how.inSession.has(index)),
  };
}
