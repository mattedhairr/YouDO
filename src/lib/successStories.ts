import type { GoalNode } from '../types';
import { uid } from './ids';

/**
 * Success stories (supabase/success_stories.sql): someone who made it shares
 * their story from a finished exam goal; YouDO's team checks it; approved
 * stories show in the Hub. Pure helpers here; the server calls are in
 * successStoriesApi.ts.
 */

export type StoryStatus = 'waiting' | 'asked' | 'published' | 'declined' | 'expired';

export interface StoryMessage {
  id: number;
  fromStaff: boolean;
  kind: 'ask' | 'reply' | 'decline' | 'note';
  body: string;
  reasons: string[];
  at: string;
  /** Who on the team wrote it (only the team sees this). */
  author?: string;
}

/** A plan shared with a story: titles and steps only, never dates, hours or progress. */
export interface PlanNode {
  t: string;
  c?: PlanNode[];
  s?: string[];
}

export interface PlanCounts {
  parts: number;
  items: number;
  /** Items under each of the first parts (the bars on a plan card). */
  shape?: number[];
}

/** Your own story, as the server keeps it. */
export interface MyStory {
  id: string;
  goalKey: string;
  firstName: string;
  exam: string;
  focusMinutes: number;
  days: number;
  bestStreak: number;
  /** The daily bar (hours) during the best streak, lowest and highest; null: any focus counted. */
  streakMinBar: number | null;
  streakMaxBar: number | null;
  line: string;
  hasPlan: boolean;
  rank?: number;
  rankChecked: boolean;
  resultName?: string;
  proofs: string[];
  status: StoryStatus;
  hidden: boolean;
  planUses: number;
  messages: StoryMessage[];
}

/** A published story, as readers see it. */
export interface PublicStory {
  id: string;
  firstName: string;
  exam: string;
  avatarUrl?: string;
  backer: boolean;
  focusMinutes: number;
  days: number;
  bestStreak: number;
  /** The daily bar (hours) during the best streak, lowest and highest; null: any focus counted. */
  streakMinBar: number | null;
  streakMaxBar: number | null;
  line: string;
  rank?: number;
  rankChecked: boolean;
  plan?: PlanCounts;
  planUses: number;
  tags: string[];
  publishedAt: string;
  mine: boolean;
}

/** A story as the team sees it in the Admin Hub. */
export interface AdminStory extends PublicStory {
  userId: string;
  username?: string;
  displayName?: string;
  resultName?: string;
  proofs: string[];
  status: StoryStatus;
  hidden: boolean;
  fullPlan?: PlanNode[];
  messages: StoryMessage[];
  updatedAt: string;
}

export interface StoryTag {
  id: string;
  label: string;
  onTop: boolean;
  /** How many stories have it (the team's list only). */
  stories?: number;
}

/* ─── Limits (the server checks them too) ───────────────────────────────── */

export const STORY_LIMITS = { name: 40, exam: 60, line: 120, reply: 300, resultName: 80, proofs: 2 } as const;
const PLAN_MAX_CHARS = 38000;
const PLAN_MAX_NODES = 400;
const PLAN_MAX_DEPTH = 6;
const TITLE_MAX = 80;
const STEPS_MAX = 30;

/** Why the team asks for a change (chips on the Ask sheet). */
export const ASK_REASONS = ['Rank not visible', 'Name not visible', 'Screenshot unclear', "Exam doesn't match", 'Other'] as const;

/* ─── Parsing what the server sends ─────────────────────────────────────── */

type Row = Record<string, unknown>;
const rowOf = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {});
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const opt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : 0);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const STATUSES: ReadonlySet<string> = new Set(['waiting', 'asked', 'published', 'declined', 'expired']);
const KINDS: ReadonlySet<string> = new Set(['ask', 'reply', 'decline', 'note']);
const statusOf = (v: unknown): StoryStatus => (typeof v === 'string' && STATUSES.has(v) ? v as StoryStatus : 'waiting');
const rankOf = (v: unknown) => { const n = num(v); return n >= 1 ? Math.round(n) : undefined; };
const barOf = (v: unknown) => (v === null || v === undefined || v === '' ? null : num(v) > 0 ? num(v) : null);

export function parseMessages(raw: unknown): StoryMessage[] {
  return (Array.isArray(raw) ? raw : []).map((item) => {
    const m = rowOf(item);
    return {
      id: num(m.id),
      fromStaff: m.from_staff === true,
      kind: typeof m.kind === 'string' && KINDS.has(m.kind) ? m.kind as StoryMessage['kind'] : 'note',
      body: str(m.body),
      reasons: strings(m.reasons),
      at: str(m.at),
      author: opt(m.author),
    };
  });
}

function parseCounts(raw: unknown): PlanCounts | undefined {
  const r = rowOf(raw);
  if (typeof r.parts !== 'number') return undefined;
  const shape = Array.isArray(r.shape) ? r.shape.map(num).slice(0, 6) : undefined;
  return { parts: num(r.parts), items: num(r.items), ...(shape ? { shape } : {}) };
}

export function parseMyStory(raw: unknown): MyStory | null {
  const s = rowOf(raw);
  const id = opt(s.id);
  if (!id) return null;
  return {
    id,
    goalKey: str(s.goal_key),
    firstName: str(s.first_name),
    exam: str(s.exam),
    focusMinutes: num(s.focus_minutes),
    days: num(s.days),
    bestStreak: num(s.best_streak),
    streakMinBar: barOf(s.streak_min_bar),
    streakMaxBar: barOf(s.streak_max_bar),
    line: str(s.line),
    hasPlan: s.has_plan === true,
    rank: rankOf(s.rank),
    rankChecked: s.rank_checked === true,
    resultName: opt(s.result_name),
    proofs: strings(s.proofs),
    status: statusOf(s.status),
    hidden: s.hidden === true,
    planUses: num(s.plan_uses),
    messages: parseMessages(s.messages),
  };
}

export function parsePublicStory(raw: unknown): PublicStory | null {
  const s = rowOf(raw);
  const id = opt(s.id);
  if (!id) return null;
  return {
    id,
    firstName: str(s.first_name),
    exam: str(s.exam),
    avatarUrl: opt(s.avatar_url),
    backer: s.is_backer === true,
    focusMinutes: num(s.focus_minutes),
    days: num(s.days),
    bestStreak: num(s.best_streak),
    streakMinBar: barOf(s.streak_min_bar),
    streakMaxBar: barOf(s.streak_max_bar),
    line: str(s.line),
    rank: s.rank_checked === true ? rankOf(s.rank) : undefined,
    rankChecked: s.rank_checked === true && rankOf(s.rank) !== undefined,
    plan: parseCounts(s.plan),
    planUses: num(s.plan_uses),
    tags: strings(s.tags),
    publishedAt: str(s.published_at),
    mine: s.mine === true,
  };
}

export function parseAdminStory(raw: unknown): AdminStory | null {
  const s = rowOf(raw);
  const base = parsePublicStory({ ...s, plan: s.plan_counts });
  const userId = opt(s.user_id);
  if (!base || !userId) return null;
  return {
    ...base,
    rank: rankOf(s.rank),
    userId,
    username: opt(s.username),
    displayName: opt(s.display_name),
    resultName: opt(s.result_name),
    proofs: strings(s.proofs),
    status: statusOf(s.status),
    hidden: s.hidden === true,
    fullPlan: Array.isArray(s.plan) ? cleanPlan(s.plan) ?? undefined : undefined,
    messages: parseMessages(s.messages),
    updatedAt: str(s.updated_at),
  };
}

export function parseTags(raw: unknown): StoryTag[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item): StoryTag[] => {
    const t = rowOf(item);
    const id = opt(t.id);
    const label = opt(t.label);
    if (!id || !label) return [];
    return [{ id, label, onTop: t.on_top === true, stories: t.stories === undefined ? undefined : num(t.stories) }];
  });
}

/* ─── Words ─────────────────────────────────────────────────────────────── */

/** "AIR 318", "AIR 1,204" (Indian grouping for big ranks). */
export const rankLabel = (rank: number) => `AIR ${Math.round(rank).toLocaleString('en-IN')}`;

/** "412h", or minutes under an hour. */
export function hoursLabel(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return m >= 60 ? `${Math.round(m / 60).toLocaleString('en-IN')}h` : `${m}m`;
}

/** "Cleared UPSC CSE 2027 · AIR 318". */
export function storyHeadline(story: { exam: string; rank?: number; rankChecked?: boolean }, withRank = Boolean(story.rankChecked)): string {
  return `Cleared ${story.exam}${withRank && story.rank ? ` · ${rankLabel(story.rank)}` : ''}`;
}

/** "4h", "2.5h". */
const barHours = (hours: number) => `${Math.round(hours * 10) / 10}h`;

/**
 * The best streak in words, as on the poster but about them: "41-day streak"
 * and "4h or more every day" ("…, rising to 6h" when the bar went up;
 * "Studied every day" when no bar was set). Null with no streak.
 */
export function storyStreak(s: { bestStreak: number; streakMinBar: number | null; streakMaxBar: number | null }): { title: string; body: string } | null {
  if (s.bestStreak < 2) return null;
  const title = `${s.bestStreak}-day streak`;
  const lo = s.streakMinBar;
  const hi = s.streakMaxBar;
  if (hi === null) return { title, body: 'Studied every day' };
  if (lo === null) return { title, body: `Studied every day, rising to ${barHours(hi)} or more` };
  if (lo === hi) return { title, body: `${barHours(lo)} or more every day` };
  return { title, body: `${barHours(lo)} or more every day, rising to ${barHours(hi)}` };
}

/** The streak for a number strip: "41 days" over "4h+ every day" (or "…, up to 6h"; "streak, every day" without a bar). */
export function storyStreakStrip(s: { bestStreak: number; streakMinBar: number | null; streakMaxBar: number | null }): { value: string; label: string } | null {
  if (s.bestStreak < 2) return null;
  const value = `${s.bestStreak} days`;
  const lo = s.streakMinBar;
  const hi = s.streakMaxBar;
  if (hi === null) return { value, label: 'streak, every day' };
  if (lo === null) return { value, label: `every day, up to ${barHours(hi)}` };
  if (lo === hi) return { value, label: `${barHours(lo)}+ every day` };
  return { value, label: `${barHours(lo)}+, up to ${barHours(hi)}` };
}

/** "41 days at 4h+", or "41-day streak" without a bar. */
export function storyStreakShort(s: { bestStreak: number; streakMinBar: number | null }): string {
  if (s.bestStreak < 2) return '';
  return s.streakMinBar !== null ? `${s.bestStreak} days at ${barHours(s.streakMinBar)}+` : `${s.bestStreak}-day streak`;
}

/** "4 subjects · 18 chapters". */
export function planSize(counts: PlanCounts): string {
  const parts = `${counts.parts} ${counts.parts === 1 ? 'subject' : 'subjects'}`;
  return counts.items > 0 ? `${parts} · ${counts.items} ${counts.items === 1 ? 'chapter' : 'chapters'}` : parts;
}

/** The first word of a name, for "Rohan" from "Rohan Verma". */
export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, STORY_LIMITS.name) ?? '';

/** Parses what was typed as a rank: "318", "AIR 318", "1,204". */
export function parseRank(typed: string): number | null {
  const digits = typed.replace(/[^0-9]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n >= 1 && n <= 9_999_999 ? n : null;
}

/* ─── The plan ──────────────────────────────────────────────────────────── */

const cut = (text: unknown, max: number) => (typeof text === 'string' ? text.trim().replace(/\s+/g, ' ').slice(0, max) : '');

/** Keeps a plan's shape safe and small: titles and steps only, limited depth and size. Null when nothing is left. */
export function cleanPlan(raw: unknown): PlanNode[] | null {
  let count = 0;
  const walk = (list: unknown, depth: number): PlanNode[] => {
    if (!Array.isArray(list) || depth > PLAN_MAX_DEPTH) return [];
    const out: PlanNode[] = [];
    for (const item of list) {
      if (count >= PLAN_MAX_NODES) break;
      const r = rowOf(item);
      const t = cut(r.t, TITLE_MAX);
      if (!t) continue;
      count += 1;
      const node: PlanNode = { t };
      const c = walk(r.c, depth + 1);
      if (c.length) node.c = c;
      const s = (Array.isArray(r.s) ? r.s : []).map((x) => cut(x, TITLE_MAX)).filter(Boolean).slice(0, STEPS_MAX);
      if (s.length) node.s = s;
      out.push(node);
    }
    return out;
  };
  const plan = walk(raw, 1);
  return plan.length ? plan : null;
}

/** A goal's outline as a plan to share: the branches under it, their titles and steps. Steps go first if it is too big. */
export function planFromGoal(goal: GoalNode): PlanNode[] | null {
  const walk = (nodes: GoalNode[], steps: boolean): PlanNode[] => nodes.map((n) => {
    const node: PlanNode = { t: n.title };
    if (n.children.length) node.c = walk(n.children, steps);
    if (steps && n.steps?.length) node.s = [...n.steps];
    return node;
  });
  for (const steps of [true, false]) {
    const plan = cleanPlan(walk(goal.children, steps));
    if (plan && JSON.stringify(plan).length <= PLAN_MAX_CHARS) return plan;
  }
  return null;
}

/** Counts like the server's: top-level parts and the items right under them. */
export function planCounts(plan: PlanNode[]): PlanCounts {
  return { parts: plan.length, items: plan.reduce((sum, n) => sum + (n.c?.length ?? 0), 0) };
}

/** A shared plan as a new goal of yours: no dates, nothing done. */
export function goalFromPlan(plan: PlanNode[], title: string, now = Date.now()): GoalNode {
  const walk = (nodes: PlanNode[]): GoalNode[] => nodes.map((n) => {
    const node: GoalNode = { id: uid('n'), kind: 'node', title: n.t, children: n.c ? walk(n.c) : [], createdAt: now };
    if (n.s?.length) { node.steps = [...n.s]; node.stepDone = n.s.map(() => false); }
    return node;
  });
  return { id: uid('g'), kind: 'goal', title: title.slice(0, 120), children: walk(plan), createdAt: now };
}

/** "UPSC CSE 2027 (Rohan's plan)". */
export const planGoalTitle = (story: { exam: string; firstName: string }) => `${story.exam} (${story.firstName}'s plan)`;

/** Your published story as readers see it (for "See it"). */
export function toPublicStory(story: MyStory, avatarUrl?: string): PublicStory {
  return {
    id: story.id, firstName: story.firstName, exam: story.exam, avatarUrl, backer: false,
    focusMinutes: story.focusMinutes, days: story.days, bestStreak: story.bestStreak, streakMinBar: story.streakMinBar, streakMaxBar: story.streakMaxBar, line: story.line,
    rank: story.rankChecked ? story.rank : undefined, rankChecked: story.rankChecked && Boolean(story.rank),
    plan: undefined, planUses: story.planUses, tags: [], publishedAt: '', mine: true,
  };
}

/* ─── The Story step in the Exam journey ────────────────────────────────── */

export interface StoryStep {
  done: boolean;
  detail: string;
  short: string;
  /** Something to do now (share, reply, send again). */
  actionable: boolean;
}

/** The last thing the team wrote, if any. */
export const lastTeamNote = (story: MyStory) => [...story.messages].reverse().find((m) => m.fromStaff);

/** What the Story step says for your story (or none yet). */
export function storyStep(story: MyStory | null): StoryStep {
  if (!story) return { done: false, detail: 'Share how you did it, so others can learn from it', short: 'waiting', actionable: true };
  const note = lastTeamNote(story);
  const said = note?.body ? `: “${note.body}”` : note?.reasons.length ? `: ${note.reasons.join(', ')}` : '';
  switch (story.status) {
    case 'waiting':
      return { done: false, detail: `Sent${story.rank ? ' with your rank' : ''} · YouDO is checking it`, short: 'sent', actionable: false };
    case 'asked':
      return { done: false, detail: `YouDO asked for a small change${said}`, short: 'asked', actionable: true };
    case 'expired':
      return { done: false, detail: 'Closed after 14 days without a reply. You can send it again.', short: 'closed', actionable: true };
    case 'declined':
      return { done: true, detail: `Not published${said}`, short: 'not published', actionable: false };
    case 'published': {
      if (story.hidden) return { done: true, detail: 'Published · hidden from the page by YouDO for now', short: 'hidden', actionable: false };
      const uses = story.planUses > 0 ? ` · ${story.planUses} ${story.planUses === 1 ? 'person' : 'people'} used your plan` : '';
      return { done: true, detail: `Published${story.rankChecked ? ' · ✓ Rank checked' : ''}${uses}`, short: 'live', actionable: false };
    }
  }
}

/* ─── The team's Requests ───────────────────────────────────────────────── */

export type RequestSegment = 'check' | 'replied' | 'asked';

/** To check (new), Replied (they answered the team), or Waiting on them (asked). Null for published stories. */
export function requestSegment(story: Pick<AdminStory, 'status' | 'messages'>): RequestSegment | null {
  if (story.status === 'asked') return 'asked';
  if (story.status !== 'waiting') return null;
  const last = story.messages[story.messages.length - 1];
  return story.messages.some((m) => m.fromStaff) && last && !last.fromStaff ? 'replied' : 'check';
}

/* ─── Screenshots ───────────────────────────────────────────────────────── */

export const PROOF_MAX_SIDE = 1600;
export const PROOF_MAX_BYTES = 500 * 1024;

/** The size to draw a picture at: its longest side at most `max`. */
export function fitSize(width: number, height: number, max = PROOF_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(1, width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/* ─── The plan tree's three-level window (as in Blueprint Studio) ───────── */

/** At most this many levels show at once; opening a deeper one slides the outermost away. */
export const PLAN_VISIBLE_LEVELS = 3;

/** A node's place in the plan: its indexes joined, "0", "0.2", "0.2.1". */
export const planKey = (parent: string, index: number) => (parent ? `${parent}.${index}` : String(index));

/**
 * The deepest level on screen: the exam is 0, subjects 1, chapters 2…; an
 * open node shows its children one level down, and its steps one level down too.
 */
export function planDeepest(plan: PlanNode[], open: ReadonlySet<string>): number {
  let deepest = 0;
  const walk = (nodes: PlanNode[], depth: number, parent: string) => {
    nodes.forEach((node, i) => {
      const key = planKey(parent, i);
      deepest = Math.max(deepest, depth);
      if (!open.has(key)) return;
      if (node.s?.length) deepest = Math.max(deepest, depth + 1);
      if (node.c?.length) walk(node.c, depth + 1, key);
    });
  };
  walk(plan, 1, '');
  return deepest;
}

/** How many outer levels are slid out of view. */
export function planShift(plan: PlanNode[], open: ReadonlySet<string>, levels = PLAN_VISIBLE_LEVELS): number {
  return Math.max(0, planDeepest(plan, open) - (levels - 1));
}

/** The open nodes that show the deepest level: closing them brings one outer level back. */
export function planDeepestOpen(plan: PlanNode[], open: ReadonlySet<string>): string[] {
  const deepest = planDeepest(plan, open);
  const keys: string[] = [];
  const walk = (nodes: PlanNode[], depth: number, parent: string) => {
    nodes.forEach((node, i) => {
      const key = planKey(parent, i);
      if (!open.has(key)) return;
      if (depth + 1 === deepest && (node.s?.length || node.c?.length)) keys.push(key);
      if (node.c?.length) walk(node.c, depth + 1, key);
    });
  };
  walk(plan, 1, '');
  return keys;
}
