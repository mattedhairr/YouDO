import type { GoalExam, GoalKind, GoalNode, Task } from '../types';
import { sanitizeRemindAt, sanitizeRepeat } from './reminders';
import { uid } from './ids';
import { isDeletionLedger } from './deletionLedger';

const VALID_KINDS = new Set(['goal', 'node', 'phase', 'section', 'task', 'sub', 'leaf']);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseCreatedAt(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return new Date(value).getTime() || Date.now();
  return Date.now();
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** An exam goal's details, keeping only fields it knows. */
export function normalizeExam(raw: unknown): GoalExam | undefined {
  const e = asRecord(raw);
  if (!e) return undefined;
  const day = (v: unknown) => (typeof v === 'string' && ISO_DAY.test(v) ? v : undefined);
  const exam: GoalExam = {
    resultDate: day(e.resultDate),
    felt: e.felt === 'well' || e.felt === 'okay' || e.felt === 'tough' || e.felt === 'skipped' ? e.felt : undefined,
    outcome: e.outcome === 'made' || e.outcome === 'missed' ? e.outcome : undefined,
    doneAt: typeof e.doneAt === 'number' && Number.isFinite(e.doneAt) ? e.doneAt : undefined,
    askOn: day(e.askOn),
    // Kept as an object here (first screen); the poster page cleans it when it opens.
    poster: asRecord(e.poster) ? (e.poster as GoalExam['poster']) : undefined,
  };
  for (const key of Object.keys(exam) as (keyof GoalExam)[]) if (exam[key] === undefined) delete exam[key];
  return exam;
}

export function normalizeImportedTask(raw: unknown): Task | null {
  const t = asRecord(raw);
  if (!t) return null;
  const title = asString(t.title || t.t).trim();
  if (!title) return null;

  const priority = t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium';
  const steps = Array.isArray(t.steps) ? t.steps.map(String) : Array.isArray(t.s) ? t.s.map(String) : [];

  return {
    id: asString(t.id || t.i, uid('task')),
    title,
    description: asString(t.description),
    priority,
    targetDate: t.targetDate ? String(t.targetDate) : t.d ? String(t.d) : null,
    deadline: t.deadline ? String(t.deadline) : null,
    steps,
    progress: asNumber(t.progress, asNumber(t.p, 0)),
    createdAt: parseCreatedAt(t.createdAt),
    order: asNumber(t.order, Date.now()),
    goalNodeId: t.goalNodeId ? String(t.goalNodeId) : t.g ? String(t.g) : undefined,
    stepSlice: Array.isArray(t.stepSlice) ? t.stepSlice.map(Number) : undefined,
    originalTargetDate: t.originalTargetDate ? String(t.originalTargetDate) : undefined,
    // Validate date arrays so malformed backup data cannot corrupt backlog detection
    pastFailedNativeDates: Array.isArray(t.pastFailedNativeDates)
      ? t.pastFailedNativeDates.filter((d): d is string => typeof d === 'string')
      : undefined,
    pastFailedBacklogDates: Array.isArray(t.pastFailedBacklogDates)
      ? t.pastFailedBacklogDates.filter((d): d is string => typeof d === 'string')
      : undefined,
    resumeNote: asString(t.resumeNote).trim() || undefined,
    kind: t.kind === 'general' ? 'general' : undefined,
    goalId: t.goalId ? String(t.goalId) : undefined,
    repeat: t.kind === 'general' ? sanitizeRepeat(t.repeat) : undefined,
    remindAt: t.kind === 'general' ? sanitizeRemindAt(t.remindAt) : undefined,
  };
}

export function normalizeImportedGoal(raw: unknown): GoalNode | null {
  const g = asRecord(raw);
  if (!g) return null;
  const title = asString(g.title || g.t).trim();
  if (!title) return null;

  const kindRaw = asString(g.kind || g.k, 'goal');
  const kind: GoalKind = VALID_KINDS.has(kindRaw) ? (kindRaw as GoalKind) : 'goal';
  const children: GoalNode[] = [];
  if (('children' in g && !Array.isArray(g.children)) || ('c' in g && !Array.isArray(g.c))) return null;
  const rawChildren = Array.isArray(g.children) ? g.children : Array.isArray(g.c) ? g.c : [];
  for (const child of rawChildren) {
    const norm = normalizeImportedGoal(child);
    if (!norm) return null;
    children.push(norm);
  }

  return {
    id: asString(g.id || g.i, uid('n')),
    title,
    kind,
    description: g.description ? String(g.description) : undefined,
    startDate: g.startDate ? String(g.startDate) : undefined,
    endDate: g.endDate ? String(g.endDate) : undefined,
    children,
    steps: Array.isArray(g.steps) ? g.steps.map(String) : Array.isArray(g.s) ? g.s.map(String) : undefined,
    stepDone: Array.isArray(g.stepDone) ? g.stepDone.map(Boolean) : undefined,
    completed: Boolean(g.completed),
    todayTaskId: g.todayTaskId ? String(g.todayTaskId) : undefined,
    pinned: Boolean(g.pinned),
    exam: normalizeExam(g.exam),
    createdAt: parseCreatedAt(g.createdAt),
  };
}

export function parseBackupPayload(jsonData: string): {
  tasks: Task[];
  goals: GoalNode[];
  sessionHistory?: unknown;
  recentlyDeletedGoals?: unknown;
  deletionLedger?: unknown;
  streakMeta?: unknown;
  pacePrefs?: unknown;
  updatedAt?: number;
} | null {
  try {
    const parsed = JSON.parse(jsonData) as unknown;
    const obj = asRecord(parsed);
    if (!obj) return null;
    // A damaged document must not become an apparently valid empty workspace.
    const collections = ['tasks', 't', 'goals', 'g'];
    if (!collections.some(key => key in obj)) return null;
    if (collections.some(key => key in obj && !Array.isArray(obj[key]))) return null;
    if (obj.sessionHistory != null) {
      const history = asRecord(obj.sessionHistory);
      if (!history || Object.values(history).some(rows => !Array.isArray(rows))) return null;
    }
    if (obj.recentlyDeletedGoals != null && !Array.isArray(obj.recentlyDeletedGoals)) return null;
    if (obj.deletionLedger != null && !isDeletionLedger(obj.deletionLedger)) return null;

    const rawTasks = Array.isArray(obj.tasks) ? obj.tasks : Array.isArray(obj.t) ? obj.t : [];
    const importedTasks: Task[] = [];
    for (const t of rawTasks) {
      const norm = normalizeImportedTask(t);
      if (!norm) return null;
      importedTasks.push(norm);
    }

    const rawGoals = Array.isArray(obj.goals) ? obj.goals : Array.isArray(obj.g) ? obj.g : [];
    const importedGoals: GoalNode[] = [];
    for (const g of rawGoals) {
      const norm = normalizeImportedGoal(g);
      if (!norm) return null;
      importedGoals.push(norm);
    }

    const updatedAt = asNumber(obj.updatedAt, 0);

    return {
      tasks: importedTasks,
      goals: importedGoals,
      sessionHistory: obj.sessionHistory,
      recentlyDeletedGoals: obj.recentlyDeletedGoals,
      deletionLedger: obj.deletionLedger,
      streakMeta: obj.streakMeta,
      pacePrefs: obj.pacePrefs,
      updatedAt: updatedAt > 0 ? updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

export type BackupSummary = {
  roots: number;
  nodes: number;
  leaves: number;
  tasks: number;
  sessions: number;
  rootNames: string[];
};

function countGoalNodes(nodes: GoalNode[]): { nodes: number; leaves: number } {
  let total = 0;
  let leaves = 0;
  const visit = (items: GoalNode[]) => {
    for (const node of items) {
      total += 1;
      if ((node.children ?? []).length === 0) leaves += 1;
      visit(node.children ?? []);
    }
  };
  visit(nodes);
  return { nodes: total, leaves };
}

/** Safe, read-only metadata for choosing among cloud restore points. */
export function summarizeBackupPayload(jsonData: string): BackupSummary | null {
  const parsed = parseBackupPayload(jsonData);
  if (!parsed) return null;
  const tree = countGoalNodes(parsed.goals);
  const history = asRecord(parsed.sessionHistory);
  const sessions = history
    ? Object.values(history).reduce<number>((total, rows) => total + (Array.isArray(rows) ? rows.length : 0), 0)
    : 0;
  return {
    roots: parsed.goals.length,
    nodes: tree.nodes,
    leaves: tree.leaves,
    tasks: parsed.tasks.length,
    sessions,
    rootNames: parsed.goals.map((goal) => goal.title).filter(Boolean).slice(0, 2),
  };
}

/** Ignores volatile export/version timestamps while comparing the actual workspace payload. */
export function backupContentFingerprint(jsonData: string): string | null {
  try {
    const parsed = JSON.parse(jsonData) as unknown;
    const obj = asRecord(parsed);
    if (!obj) return null;
    const content = JSON.stringify({
      tasks: obj.tasks ?? obj.t ?? [],
      goals: obj.goals ?? obj.g ?? [],
      sessionHistory: obj.sessionHistory ?? {},
      recentlyDeletedGoals: obj.recentlyDeletedGoals ?? [],
      ...(Array.isArray(obj.deletionLedger) && obj.deletionLedger.length ? { deletionLedger: obj.deletionLedger } : {}),
      streakMeta: obj.streakMeta ?? null,
      pacePrefs: obj.pacePrefs ?? null,
    });
    let hash = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n;
    for (let index = 0; index < content.length; index += 1) {
      hash ^= BigInt(content.charCodeAt(index));
      hash = BigInt.asUintN(64, hash * prime);
    }
    return `${content.length}:${hash.toString(16).padStart(16, '0')}`;
  } catch {
    return null;
  }
}
