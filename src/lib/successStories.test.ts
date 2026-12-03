import { describe, expect, it } from 'vitest';
import type { GoalNode } from '../types';
import {
  cleanPlan, firstNameOf, fitSize, goalFromPlan, hoursLabel, parseAdminStory, parseMyStory, parsePublicStory, parseRank,
  parseTags, planCounts, planFromGoal, planGoalTitle, planSize, rankLabel, requestSegment, storyHeadline, storyStep, storyStreak, storyStreakShort, storyStreakStrip, planDeepest, planDeepestOpen, planKey, planShift,
  type MyStory, type PlanNode, type StoryMessage,
} from './successStories';

const node = (title: string, children: GoalNode[] = [], extra: Partial<GoalNode> = {}): GoalNode =>
  ({ id: title, kind: 'node', title, children, createdAt: 1, ...extra });

const goal: GoalNode = {
  id: 'g1', kind: 'goal', title: 'UPSC CSE 2027', createdAt: 1, startDate: '2026-08-01', endDate: '2027-05-23',
  description: 'my private notes',
  children: [
    node('GS Paper I', [node('Modern History', [], { steps: ['Read', 'Notes'], stepDone: [true, false], completed: false, todayTaskId: 't1', pinned: true })]),
    node('Essay practice', [], { steps: ['Write one'], stepDone: [true], completed: true }),
  ],
};

const msg = (fromStaff: boolean, body = '', reasons: string[] = []): StoryMessage =>
  ({ id: 1, fromStaff, kind: fromStaff ? 'ask' : 'reply', body, reasons, at: '2027-07-03T10:00:00Z' });

const mine = (extra: Partial<MyStory> = {}): MyStory => ({
  id: 's1', goalKey: 'g1', firstName: 'Rohan', exam: 'UPSC CSE 2027', focusMinutes: 24720, days: 96, bestStreak: 41, streakMinBar: 4, streakMaxBar: 4, line: '',
  hasPlan: true, rankChecked: false, proofs: [], status: 'waiting', hidden: false, planUses: 0, messages: [], ...extra,
});

describe('the plan', () => {
  it('keeps only titles and steps, never dates, progress or notes', () => {
    const plan = planFromGoal(goal);
    expect(plan).toEqual([
      { t: 'GS Paper I', c: [{ t: 'Modern History', s: ['Read', 'Notes'] }] },
      { t: 'Essay practice', s: ['Write one'] },
    ]);
    const text = JSON.stringify(plan);
    for (const leak of ['2026', 'private', 'stepDone', 'true', 't1', 'pinned']) expect(text).not.toContain(leak);
  });

  it('drops the steps when the plan is too big, and gives up when still too big', () => {
    const many = (n: number, steps: boolean) => Array.from({ length: n }, (_, i) => node(`Chapter ${i} ${'x'.repeat(60)}`, [], steps ? { steps: Array.from({ length: 30 }, (_, j) => `Step ${j} ${'y'.repeat(50)}`) } : {}));
    const big = planFromGoal({ ...goal, children: many(100, true) });
    expect(big).not.toBeNull();
    expect(big?.every((n) => !n.s)).toBe(true);
    expect(planFromGoal({ ...goal, children: [] })).toBeNull();
  });

  it('cleans what the server sends: no empty titles, limited depth, nodes and lengths', () => {
    expect(cleanPlan([{ t: '  ' }, { t: 'A', c: [{ t: '' }], s: ['', 'Read', 5] }])).toEqual([{ t: 'A', s: ['Read'] }]);
    expect(cleanPlan('nope')).toBeNull();
    let deep: unknown = { t: 'leaf' };
    for (let i = 0; i < 10; i++) deep = { t: `L${i}`, c: [deep] };
    const depth = (n: { c?: unknown[] } | undefined): number => (n?.c?.length ? 1 + depth(n.c[0] as { c?: unknown[] }) : 1);
    expect(depth(cleanPlan([deep])?.[0])).toBe(6);
    expect(cleanPlan(Array.from({ length: 500 }, (_, i) => ({ t: `N${i}` })))?.length).toBe(400);
    expect(cleanPlan([{ t: 'x'.repeat(200) }])?.[0].t.length).toBe(80);
  });

  it('becomes a fresh goal of yours with nothing done', () => {
    const copy = goalFromPlan(planFromGoal(goal)!, planGoalTitle({ exam: 'UPSC CSE 2027', firstName: 'Rohan' }), 5);
    expect(copy.title).toBe("UPSC CSE 2027 (Rohan's plan)");
    expect(copy.kind).toBe('goal');
    expect(copy.endDate).toBeUndefined();
    expect(copy.children[0].children[0]).toMatchObject({ title: 'Modern History', steps: ['Read', 'Notes'], stepDone: [false, false], createdAt: 5 });
    expect(copy.children[0].id).not.toBe('GS Paper I');
    expect(copy.children[1].completed).toBeUndefined();
  });

  it('counts and sizes', () => {
    const counts = planCounts(planFromGoal(goal)!);
    expect(counts).toEqual({ parts: 2, items: 1 });
    expect(planSize(counts)).toBe('2 subjects · 1 chapter');
    expect(planSize({ parts: 1, items: 0 })).toBe('1 subject');
  });
});

describe('words', () => {
  it('ranks, hours, headlines, names', () => {
    expect(rankLabel(318)).toBe('AIR 318');
    expect(rankLabel(1204)).toBe('AIR 1,204');
    expect(hoursLabel(24720)).toBe('412h');
    expect(hoursLabel(45)).toBe('45m');
    expect(storyHeadline({ exam: 'UPSC CSE 2027', rank: 318, rankChecked: true })).toBe('Cleared UPSC CSE 2027 · AIR 318');
    expect(storyHeadline({ exam: 'NEET 2027' })).toBe('Cleared NEET 2027');
    expect(storyHeadline({ exam: 'GATE', rank: 5, rankChecked: false })).toBe('Cleared GATE');
    expect(firstNameOf('  Rohan Verma ')).toBe('Rohan');
  });

  it('reads a typed rank', () => {
    expect(parseRank('AIR 318')).toBe(318);
    expect(parseRank('1,204')).toBe(1204);
    expect(parseRank('0')).toBeNull();
    expect(parseRank('')).toBeNull();
    expect(parseRank('99999999')).toBeNull();
  });
});

describe('parsing', () => {
  it('your story', () => {
    const s = parseMyStory({ id: 's1', goal_key: 'g1', first_name: 'Rohan', exam: 'UPSC', focus_minutes: '600', rank: 318, rank_checked: false, proofs: ['u/a.webp', 3], status: 'asked', messages: [{ id: 2, from_staff: true, kind: 'ask', body: 'Hi', reasons: ['Name not visible'] }] });
    expect(s).toMatchObject({ id: 's1', focusMinutes: 600, rank: 318, proofs: ['u/a.webp'], status: 'asked' });
    expect(s?.messages[0]).toMatchObject({ fromStaff: true, kind: 'ask', reasons: ['Name not visible'] });
    expect(parseMyStory({})).toBeNull();
    expect(parseMyStory({ id: 'x', status: 'weird' })?.status).toBe('waiting');
  });

  it('a public story shows a rank only once checked', () => {
    expect(parsePublicStory({ id: 'a', rank: 318, rank_checked: false })?.rank).toBeUndefined();
    expect(parsePublicStory({ id: 'a', rank: 318, rank_checked: true })).toMatchObject({ rank: 318, rankChecked: true });
    expect(parsePublicStory({ id: 'a', plan: { parts: 4, items: 18 } })?.plan).toEqual({ parts: 4, items: 18 });
  });

  it('the team sees the claimed rank before it is checked', () => {
    const s = parseAdminStory({ id: 'a', user_id: 'u', rank: 1204, rank_checked: false, plan_counts: { parts: 3, items: 9 }, plan: [{ t: 'Maths' }], status: 'waiting' });
    expect(s).toMatchObject({ rank: 1204, plan: { parts: 3, items: 9 }, fullPlan: [{ t: 'Maths' }] });
    expect(parseAdminStory({ id: 'a' })).toBeNull();
  });

  it('tags', () => {
    expect(parseTags([{ id: 't', label: 'UPSC', on_top: true, stories: 5 }, { id: 'x' }])).toEqual([{ id: 't', label: 'UPSC', onTop: true, stories: 5 }]);
  });
});

describe('the Story step', () => {
  it('follows the story', () => {
    expect(storyStep(null)).toMatchObject({ done: false, actionable: true });
    expect(storyStep(mine({ rank: 318 })).detail).toBe('Sent with your rank · YouDO is checking it');
    expect(storyStep(mine()).actionable).toBe(false);
    const asked = storyStep(mine({ status: 'asked', messages: [msg(true, "The screenshot doesn't show your name.")] }));
    expect(asked).toMatchObject({ actionable: true, detail: 'YouDO asked for a small change: “The screenshot doesn\'t show your name.”' });
    expect(storyStep(mine({ status: 'asked', messages: [msg(true, '', ['Rank not visible'])] })).detail).toBe('YouDO asked for a small change: Rank not visible');
    expect(storyStep(mine({ status: 'published', rankChecked: true, planUses: 3 })).detail).toBe('Published · ✓ Rank checked · 3 people used your plan');
    expect(storyStep(mine({ status: 'published', hidden: true })).detail).toContain('hidden');
    expect(storyStep(mine({ status: 'declined', messages: [msg(true, 'Not a YouDO goal.')] }))).toMatchObject({ done: true, detail: 'Not published: “Not a YouDO goal.”' });
    expect(storyStep(mine({ status: 'expired' }))).toMatchObject({ done: false, actionable: true });
  });
});

describe('requests', () => {
  it('sorts into To check, Replied and Waiting on them', () => {
    expect(requestSegment({ status: 'waiting', messages: [] })).toBe('check');
    expect(requestSegment({ status: 'waiting', messages: [msg(true, 'x'), msg(false, 'y')] })).toBe('replied');
    expect(requestSegment({ status: 'waiting', messages: [msg(false, 'sent again')] })).toBe('check');
    expect(requestSegment({ status: 'asked', messages: [msg(true, 'x')] })).toBe('asked');
    expect(requestSegment({ status: 'published', messages: [] })).toBeNull();
  });
});

describe('screenshots', () => {
  it('fit within 1600 px, never larger than they are', () => {
    expect(fitSize(1080, 2400)).toEqual({ width: 720, height: 1600 });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitSize(3000, 3000, 1000)).toEqual({ width: 1000, height: 1000 });
  });
});

describe('the streak in words', () => {
  it('says the daily bar during the best streak, as the poster does', () => {
    expect(storyStreak({ bestStreak: 41, streakMinBar: 4, streakMaxBar: 4 })).toEqual({ title: '41-day streak', body: '4h or more every day' });
    expect(storyStreak({ bestStreak: 41, streakMinBar: 4, streakMaxBar: 6 })?.body).toBe('4h or more every day, rising to 6h');
    expect(storyStreak({ bestStreak: 41, streakMinBar: null, streakMaxBar: 2.5 })?.body).toBe('Studied every day, rising to 2.5h or more');
    expect(storyStreak({ bestStreak: 41, streakMinBar: null, streakMaxBar: null })?.body).toBe('Studied every day');
    expect(storyStreak({ bestStreak: 1, streakMinBar: 4, streakMaxBar: 4 })).toBeNull();
    expect(storyStreakShort({ bestStreak: 41, streakMinBar: 4 })).toBe('41 days at 4h+');
    expect(storyStreakShort({ bestStreak: 41, streakMinBar: null })).toBe('41-day streak');
  });
  it('reads the bar from the server', () => {
    expect(parsePublicStory({ id: 'a', best_streak: 41, streak_min_bar: '4', streak_max_bar: 6 })).toMatchObject({ streakMinBar: 4, streakMaxBar: 6 });
    expect(parsePublicStory({ id: 'a', streak_min_bar: null })?.streakMinBar).toBeNull();
  });
});

describe('the plan tree window', () => {
  // Exam (0) › subject (1) › chapter (2) › topic (3) › steps (4).
  const deep: PlanNode[] = [
    { t: 'Physics', c: [{ t: 'Mechanics', c: [{ t: 'Kinematics', s: ['Read', 'Notes'] }] }, { t: 'Optics', s: ['Read'] }] },
    { t: 'Maths', c: [{ t: 'Algebra' }] },
  ];
  it('shows three levels: nothing slides away until a fourth opens', () => {
    expect(planDeepest(deep, new Set())).toBe(1);
    expect(planShift(deep, new Set(['0']))).toBe(0);
    expect(planDeepest(deep, new Set(['0']))).toBe(2);
  });
  it('opening deeper slides the outer levels away, one per level', () => {
    expect(planShift(deep, new Set(['0', '0.0']))).toBe(1);
    expect(planShift(deep, new Set(['0', '0.0', '0.0.0']))).toBe(2);
    expect(planShift(deep, new Set(['0', '0.1']))).toBe(1);
  });
  it('a closed parent hides what is open inside it', () => {
    expect(planShift(deep, new Set(['0.0', '0.0.0']))).toBe(0);
  });
  it('the rail closes the nodes showing the deepest level', () => {
    expect(planDeepestOpen(deep, new Set(['0', '0.0', '0.0.0']))).toEqual(['0.0.0']);
    expect(planDeepestOpen(deep, new Set(['0', '0.1', '1']))).toEqual(['0.1']);
    expect(planKey('', 2)).toBe('2');
    expect(planKey('0.1', 3)).toBe('0.1.3');
  });
});

describe('the streak in a number strip', () => {
  it('fits in a column', () => {
    expect(storyStreakStrip({ bestStreak: 41, streakMinBar: 4, streakMaxBar: 4 })).toEqual({ value: '41 days', label: '4h+ every day' });
    expect(storyStreakStrip({ bestStreak: 41, streakMinBar: 4, streakMaxBar: 6 })?.label).toBe('4h+, up to 6h');
    expect(storyStreakStrip({ bestStreak: 19, streakMinBar: null, streakMaxBar: null })?.label).toBe('streak, every day');
    expect(storyStreakStrip({ bestStreak: 19, streakMinBar: null, streakMaxBar: 2.5 })?.label).toBe('every day, up to 2.5h');
    expect(storyStreakStrip({ bestStreak: 1, streakMinBar: 4, streakMaxBar: 4 })).toBeNull();
  });
});
