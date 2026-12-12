export type Priority = 'high' | 'medium' | 'low';

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  targetDate: string | null; // ISO date (yyyy-mm-dd)
  deadline: string | null; // ISO datetime, hard deadline
  steps: string[]; // sub-step labels shown on the daily card
  progress: number; // 0..steps.length completed (within this card's slice)
  createdAt: number;
  order: number;
  /** id of the Goal Blueprint node this daily task mirrors, if any */
  goalNodeId?: string;
  /** indices into the master goal node's steps array that this card targets */
  stepSlice?: number[];
  /** date before it was moved to today from the backlog */
  originalTargetDate?: string | null;
  /** dates this task was natively scheduled for but failed on */
  pastFailedNativeDates?: string[];
  /** dates this task was a backlog task but failed on */
  pastFailedBacklogDates?: string[];
  /** Short-lived handoff note for resuming an unfinished task. Cleared on completion. */
  resumeNote?: string;
  /**
   * 'general': a reminder or life task (not study). It never starts a focus
   * session, never counts in study stats, and may repeat (reminders.ts).
   * Absent: an ordinary study card.
   */
  kind?: 'general';
  /** A study quick task's goal (a top-level goal id): its focus shows as that goal's Extra focus. */
  goalId?: string;
  /** How a general task repeats; absent means once. */
  repeat?: ReminderRepeat;
  /** A general task's reminder time, "HH:MM" (local). */
  remindAt?: string;
}

/** Daily, or on chosen weekdays (0 = Sunday … 6 = Saturday; "weekly" is one day). */
export type ReminderRepeat =
  | { every: 'daily' }
  | { every: 'days'; days: number[] };

export interface SessionStopOutcome {
  completed: boolean | 'partial';
  completedStepIndices: number[];
  /** Saved on the unfinished task only; never copied into session history. */
  resumeNote?: string;
}

/**
 * `goal` and `node` are the universal v7 model. The remaining values are
 * retained so older backups keep loading without rewriting users' trees.
 */
export type GoalKind = 'goal' | 'node' | 'phase' | 'section' | 'task' | 'sub' | 'leaf';

export interface GoalNode {
  id: string;
  kind: GoalKind;
  title: string;
  description?: string;
  startDate?: string; // ISO date
  endDate?: string; // ISO date
  /** ordered children for unlimited nesting */
  children: GoalNode[];
  /** optional checklist labels for an endpoint task */
  steps?: string[];
  /** per-step completion state (parallel to steps); source of truth for end-item progress */
  stepDone?: boolean[];
  /** true when every step is done (or for stepless leaves, manually toggled) */
  completed?: boolean;
  /** id of the linked daily task, if currently pushed to Today */
  todayTaskId?: string | null;
  /** pinned/favorited for quick access */
  pinned?: boolean;
  /** A top-level goal that is an exam: its end date is the exam day. */
  exam?: GoalExam;
  createdAt: number;
}

export interface GoalExam {
  /** Result day (YYYY-MM-DD); absent while not known yet. */
  resultDate?: string;
  /** How it went, told after the exam. */
  felt?: 'well' | 'okay' | 'tough' | 'skipped';
  /** The result. Once set, the goal is finished. */
  outcome?: 'made' | 'missed';
  /** When the result was told (ms). */
  doneAt?: number;
  /** With no result date: the day to ask about the result again. */
  askOn?: string;
  /** The journey poster's choices (the picture itself is never stored). */
  poster?: ExamPoster;
}

/** What the user chose for their journey poster; the image is drawn again from these. */
export interface ExamPoster {
  /** Show a name (default on). */
  showName?: boolean;
  /** The name on the poster; empty means the account's name. */
  name?: string;
  /** The exam's name on the poster; empty means the goal's title. */
  examName?: string;
  rankOn?: boolean;
  /** As typed, e.g. "AIR 318". Never checked. */
  rank?: string;
  /** Show the hours (default on). */
  showHours?: boolean;
  /** A line in their own words, up to 60 letters. */
  line?: string;
  /** Last saved or shared (ticks the journey's Poster step). */
  savedAt?: number;
}

export type View = 'tasks' | 'goals' | 'calendar' | 'board';

/* ─── Session Timer Types ─────────────────────────────────────────────────── */

export interface SessionPause {
  start: number;            // Date.now() when paused
  end?: number;             // Date.now() when resumed; undefined if still paused
  wallClockStart?: string;  // e.g. "6:30 PM"
  wallClockEnd?: string;    // e.g. "7:10 PM"
  durationMs?: number;      // pause duration in ms
}

/** A completed session record saved to history */
export interface TaskSession {
  id: string;
  taskId: string;
  startTime: number;             // Date.now() when session was started
  endTime: number;               // Date.now() when session was stopped
  pausedDuration: number;        // total milliseconds paused
  pauses: SessionPause[];
  netFocusMs: number;            // (endTime - startTime) - pausedDuration
  wallClockStart: string;        // e.g. "8:12 AM"
  wallClockEnd: string;          // e.g. "9:04 AM"
  completed: boolean | 'partial';
  completedStepIndices: number[]; // indices into task.steps[] marked done at stop
  goalNodeId?: string;           // link to Goal Blueprint node
  /** A study quick task's goal at the time of the sitting (Extra focus). */
  goalId?: string;
  /** That quick task's name, so its Extra focus keeps it once the card is deleted. */
  title?: string;
  /** true when step/task was marked done outside a focus session */
  manual?: boolean;
}

/** The single currently active (live) session */
export interface ActiveSession {
  taskId: string;
  startTime: number;             // Date.now() when started
  pausedDuration: number;        // accumulated ms paused so far
  isPaused: boolean;
  pauseStart?: number;           // Date.now() when last paused (if currently paused)
  lastHeartbeat: number;         // updated every 30s; used for crash recovery
  pauses: SessionPause[];
  wallClockStart: string;        // "8:12 AM"
  /** Set when user resumes an interrupted session; 4h auto-pause is measured from this, not phone-off time */
  returnedAt?: number;
  /** Android notification actions advance this so an older WebView snapshot cannot undo them. */
  nativeActionRevision?: number;
}
