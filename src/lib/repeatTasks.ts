/**
 * Repeating study quick tasks, and the one-line "When" summary of the New
 * Quick Task sheet.
 *
 * A study card keeps its own day's record (its tick, its focus, its place in
 * Calendar), so a repeating one is never reset like a reminder: each day gets
 * a fresh card. On a new day the old card is closed: a done one stays done on
 * its day; a missed one is recorded as missed on its day and leaves Backlog
 * (it has no date of its own any more, so it never piles up), and its Resume
 * note moves to the next card, where it is still needed. The next card's
 * id comes from the series and its day, so two devices rolling the same card
 * make the same card and sync keeps one.
 */
import type { ReminderRepeat, Task } from '../types';
import { shiftLocalISO } from './dates';
import { isTaskComplete } from './goalTree';
import { formatRemindAt, isGeneralTask, nextOccurrence, repeatLabel } from './reminders';

/** True for a study card that repeats. */
export const isRepeatingStudy = (task: Task): boolean => !isGeneralTask(task) && Boolean(task.repeat);

/** The id of a series' card for `day`: the first card's id, then "~day". */
export const repeatCardId = (task: Pick<Task, 'id'>, day: string): string => `${task.id.split('~')[0]}~${day}`;

/**
 * Moves repeating study cards on to `today`. `busyId` (a card with a running
 * session) is left until its session ends. Returns the same array when
 * nothing changes, so callers can skip a save.
 */
export function rollStudyRepeats(tasks: Task[], today: string, now: number, busyId?: string | null): Task[] {
  let changed = false;
  const ids = new Set(tasks.map((t) => t.id));
  const out: Task[] = [];
  const added: Task[] = [];
  for (const task of tasks) {
    if (!isRepeatingStudy(task) || !task.targetDate || task.targetDate >= today || task.id === busyId) {
      out.push(task);
      continue;
    }
    changed = true;
    const day = task.targetDate;
    if (isTaskComplete(task)) {
      out.push({ ...task, repeat: undefined });
    } else {
      const missed = task.pastFailedNativeDates ?? [];
      out.push({
        ...task,
        repeat: undefined,
        targetDate: null,
        originalTargetDate: undefined,
        resumeNote: undefined,
        pastFailedNativeDates: missed.includes(day) ? missed : [...missed, day],
      });
    }
    const next = nextOccurrence(task.repeat!, today);
    const id = repeatCardId(task, next);
    if (ids.has(id)) continue;
    ids.add(id);
    // Where an unfinished card stopped is still where the next one starts.
    const carried = isTaskComplete(task) ? undefined : task.resumeNote;
    added.push({
      ...task,
      id,
      targetDate: next,
      progress: 0,
      createdAt: now,
      order: task.order,
      originalTargetDate: undefined,
      pastFailedNativeDates: undefined,
      pastFailedBacklogDates: undefined,
      resumeNote: carried,
    });
  }
  return changed ? [...out, ...added] : tasks;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dayWords(iso: string, today: string): string {
  if (iso === today) return 'today';
  if (iso === shiftLocalISO(today, 1)) return 'tomorrow';
  const d = new Date(iso + 'T12:00:00');
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "Every day from today · 6:30 pm", "Mon Wed Fri from tomorrow", "Today", "Sat 21 Nov · 6:30 pm". */
export function whenSummary(start: string, today: string, repeat?: ReminderRepeat, remindAt?: string): string {
  const from = dayWords(start || today, today);
  const label = repeatLabel(repeat);
  const when = label ? `${label === 'Daily' ? 'Every day' : label} from ${from}` : from[0].toUpperCase() + from.slice(1);
  const at = formatRemindAt(remindAt);
  return at ? `${when} · ${at}` : when;
}
