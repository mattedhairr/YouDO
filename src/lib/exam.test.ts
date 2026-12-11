import { describe, expect, it } from 'vitest';
import type { GoalNode, Task, TaskSession } from '../types';
import { examAlarms, examJourney, examMoment, journeyWaiting, examStats, hoursSay, notOutYet, pickExamCard, resultDue, hoursWords } from './exam';
import { examLine, hideFinishedCards, openGoals } from './examDays';
import { normalizeImportedGoal } from './backup';

const node = (id: string, title: string, children: GoalNode[] = [], extra: Partial<GoalNode> = {}): GoalNode =>
  ({ id, kind: children.length ? 'goal' : 'node', title, children, createdAt: 0, ...extra });

const upsc = (exam: GoalNode['exam'] = {}) =>
  node('g', 'UPSC CSE 2027', [node('p1', 'GS Paper I'), node('p3', 'GS Paper III', [], { steps: ['a', 'b'], stepDone: [true, false] })], { kind: 'goal', endDate: '2027-05-23', exam });

describe('examMoment', () => {
  it('follows the days around the exam', () => {
    const g = upsc();
    expect(examMoment(g, '2027-05-21', 10)).toBeNull();
    expect(examMoment(g, '2027-05-22', 10)).toBe('eve');
    expect(examMoment(g, '2027-05-23', 8)).toBe('day');
    expect(examMoment(g, '2027-05-23', 18)).toBe('after');
    expect(examMoment(g, '2027-05-24', 9)).toBe('after');
    expect(examMoment(g, '2027-05-25', 9)).toBeNull();
  });

  it('stops asking how it went once told', () => {
    const g = upsc({ felt: 'okay' });
    expect(examMoment(g, '2027-05-23', 18)).toBeNull();
    expect(examMoment(g, '2027-05-24', 9)).toBeNull();
  });

  it('asks for the result on result day, and keeps asking until told', () => {
    const g = upsc({ felt: 'well', resultDate: '2027-06-14' });
    expect(examMoment(g, '2027-06-13', 9)).toBeNull();
    expect(examMoment(g, '2027-06-14', 9)).toBe('result');
    expect(examMoment(g, '2027-06-20', 9)).toBe('result');
    expect(examMoment(upsc({ resultDate: '2027-06-14', outcome: 'made' }), '2027-06-14', 9)).toBeNull();
  });

  it('with no result date, asks 2 weeks after the exam', () => {
    const g = upsc({ felt: 'tough' });
    expect(resultDue(g)).toBe('2027-06-06');
    expect(examMoment(g, '2027-06-05', 9)).toBeNull();
    expect(examMoment(g, '2027-06-06', 9)).toBe('result');
  });

  it('needs an exam day', () => {
    expect(examMoment({ exam: {} }, '2027-05-22', 9)).toBeNull();
    expect(examMoment({ endDate: '2027-05-23' }, '2027-05-22', 9)).toBeNull();
  });
});

describe('notOutYet', () => {
  it('moves to a new date, or asks again in 2 weeks', () => {
    expect(notOutYet({ resultDate: '2027-06-14' }, '2027-06-14', '2027-06-30')).toEqual({ resultDate: '2027-06-30', askOn: undefined });
    expect(notOutYet({ resultDate: '2027-06-14' }, '2027-06-14')).toEqual({ resultDate: '2027-06-14', askOn: '2027-06-28' });
    // A date that has passed counts as none.
    expect(notOutYet({}, '2027-06-14', '2027-06-01').askOn).toBe('2027-06-28');
    const g = upsc({ resultDate: '2027-06-14', askOn: '2027-06-28' });
    expect(examMoment(g, '2027-06-20', 9)).toBeNull();
    expect(examMoment(g, '2027-06-28', 9)).toBe('result');
  });
});

describe('pickExamCard', () => {
  it('shows the most pressing card and respects a closed one', () => {
    const a = { ...upsc({ resultDate: '2027-05-22' }), id: 'a', endDate: '2027-05-01' };
    const b = { ...upsc(), id: 'b', endDate: '2027-05-23' };
    expect(pickExamCard([b, a], '2027-05-22', 9, () => false)).toMatchObject({ goal: { id: 'a' }, moment: 'result' });
    expect(pickExamCard([b, a], '2027-05-22', 9, (k) => k === 'a:result:2027-05-22')).toMatchObject({ goal: { id: 'b' }, moment: 'eve' });
  });
});

describe('examAlarms', () => {
  it('books the eve, morning, evening and result day', () => {
    const alarms = examAlarms([upsc({ resultDate: '2027-06-14' })], new Date(2027, 4, 1));
    expect(alarms.map((a) => [a.key, a.at.getDate(), a.at.getHours()])).toEqual([
      ['g:eve', 22, 19], ['g:day', 23, 7], ['g:after', 23, 19], ['g:result', 14, 10],
    ]);
    expect(alarms[0].title).toBe('UPSC CSE 2027 is tomorrow');
  });

  it('asks every 2 weeks without a result date; nothing once finished or past', () => {
    const asks = examAlarms([upsc({ felt: 'okay' })], new Date(2027, 4, 24));
    expect(asks.map((a) => a.key)).toEqual(['g:ask0', 'g:ask1', 'g:ask2']);
    expect(asks.map((a) => a.at.getDate())).toEqual([6, 20, 4]);
    expect(examAlarms([upsc({ outcome: 'made' })], new Date(2027, 4, 1))).toEqual([]);
  });
});

describe('examStats', () => {
  const at = (d: number, h: number) => new Date(2027, 3, d, h).getTime();
  const sitting = (id: string, taskId: string, d: number, h: number, hours: number, goalNodeId?: string): TaskSession => ({
    id, taskId, startTime: at(d, h), endTime: at(d, h) + hours * 3_600_000, pausedDuration: 0, pauses: [], netFocusMs: hours * 3_600_000,
    wallClockStart: '', wallClockEnd: '', completed: true, completedStepIndices: [], goalNodeId,
  });
  const tasks = [{ id: 't1', goalNodeId: 'p1' }, { id: 't3', goalNodeId: 'p3' }, { id: 'tq', goalId: 'g' }, { id: 'tx', goalNodeId: 'other' }] as Task[];
  const history = {
    t1: [sitting('s1', 't1', 1, 7, 3), sitting('s2', 't1', 2, 8, 3), sitting('s3', 't1', 3, 9, 2)],
    t3: [sitting('s4', 't3', 5, 19, 1)],
    tq: [sitting('s5', 'tq', 6, 10, 1)],
    tx: [sitting('s6', 'tx', 6, 10, 5)],
  };

  it('counts the goal\'s hours, days, best run and slots', () => {
    const s = examStats(upsc(), history, tasks);
    expect(s.ms).toBe(10 * 3_600_000);
    expect(s.days).toBe(5);
    expect(s.bestRun).toBe(3);
    expect(s.sittings).toBe(5);
    expect(s.topSlot).toMatchObject({ id: 'morning', share: 0.9 });
    expect(s.weakest).toEqual({ title: 'GS Paper III', share: 0.1, pct: 50 });
    expect(hoursSay(s)).toBe('Your best time was mornings (90%). GS Paper III got only 10% of your time and ended at 50%.');
  });

  it('says nothing with no focus', () => {
    const s = examStats(upsc(), {}, []);
    expect(s).toMatchObject({ ms: 0, days: 0, bestRun: 0, topSlot: null, weakest: null });
    expect(hoursSay(s)).toBeNull();
  });

  it('says "no focus time" for a part never studied', () => {
    const s = examStats(upsc(), { t1: history.t1 }, tasks);
    expect(hoursSay(s)).toBe('GS Paper III got no focus time and ended at 50%.');
  });
});

describe('backup', () => {
  it('keeps an exam goal\'s details and drops anything else', () => {
    const g = normalizeImportedGoal({ id: 'g', title: 'NEET', kind: 'goal', endDate: '2027-05-02', exam: { resultDate: '2027-06-14', felt: 'tough', outcome: 'won', askOn: 'soon', x: 1 } });
    expect(g?.exam).toEqual({ resultDate: '2027-06-14', felt: 'tough' });
    expect(normalizeImportedGoal({ id: 'h', title: 'Python' })?.exam).toBeUndefined();
  });
});

describe('examDays', () => {
  it('writes the goal row line', () => {
    expect(examLine({ endDate: '2027-05-23', exam: { resultDate: '2027-06-14' } })).toBe('Exam 23 May · Result 14 Jun');
    expect(examLine({ endDate: '2027-05-02', exam: {} })).toBe('Exam 2 May · Result not known');
    expect(examLine({ exam: {} })).toBe('Exam date not set · Result not known');
  });

  it('leaves finished exam goals and their open cards out', () => {
    const done = upsc({ outcome: 'missed' });
    const other = node('o', 'Learn Python', [node('o1', 'Basics')], { kind: 'goal' });
    expect(openGoals([done, other]).map((g) => g.id)).toEqual(['o']);
    const tasks = [
      { id: 'a', goalNodeId: 'p1', steps: [], progress: 0 },
      { id: 'b', goalNodeId: 'p1', steps: ['x'], progress: 1 },
      { id: 'c', goalId: 'g', steps: [], progress: 0 },
      { id: 'd', goalNodeId: 'o1', steps: [], progress: 0 },
      { id: 'e', steps: [], progress: 0 },
    ] as unknown as Task[];
    expect(hideFinishedCards(tasks, [done, other]).map((t) => t.id)).toEqual(['b', 'd', 'e']);
    const goals = [other];
    expect(openGoals(goals)).toBe(goals);
    expect(hideFinishedCards(tasks, goals)).toBe(tasks);
  });
});

describe('examJourney', () => {
  const states = (steps: ReturnType<typeof examJourney>) => steps?.map((s) => `${s.id}:${s.state}${s.actionable ? '!' : ''}`);

  it('starts on exam day; only "How it went" can be done first', () => {
    expect(examJourney(upsc({ resultDate: '2027-06-14' }), '2027-05-22')).toBeNull();
    expect(examJourney({ endDate: '2027-05-23' }, '2027-06-01')).toBeNull();
    const steps = examJourney(upsc({ resultDate: '2027-06-14' }), '2027-05-25');
    expect(states(steps)).toEqual(['exam:done', 'felt:now!', 'result:later']);
    expect(steps?.map((s) => s.short)).toEqual(['23 May', 'waiting', '14 Jun']);
    expect(steps?.[0].detail).toBe('23 May 2027');
    expect(steps?.[2].detail).toBe('Out on 14 Jun · YouDO will ask that day');
    expect(journeyWaiting(steps!)).toBe(1);
  });

  it('never lets the result be told before it is out', () => {
    const early = examJourney(upsc({ resultDate: '2027-06-14', felt: 'skipped' }), '2027-06-01');
    expect(states(early)).toEqual(['exam:done', 'felt:done', 'result:now']);
    expect(early?.[1].detail).toBe('Skipped');
    expect(journeyWaiting(early!)).toBe(0);
    // Out, but "How it went" still waits: it comes first.
    expect(states(examJourney(upsc({ resultDate: '2027-06-14' }), '2027-06-20'))).toEqual(['exam:done', 'felt:now!', 'result:later']);
  });

  it('makes the result the step to do once it is out', () => {
    const steps = examJourney(upsc({ resultDate: '2027-06-14', felt: 'okay' }), '2027-06-20');
    expect(states(steps)).toEqual(['exam:done', 'felt:done', 'result:now!']);
    expect(steps?.[1].short).toBe('😐 Okay');
    expect(steps?.[2].detail).toBe('Out since 14 Jun');
    expect(examJourney(upsc({ felt: 'okay' }), '2027-05-30')?.[2].detail).toBe('Not known yet · YouDO asks on 6 Jun');
  });

  it('closes with the result; after "Not this time" a new plan waits', () => {
    const doneAt = new Date(2027, 5, 30, 10).getTime();
    const made = examJourney(upsc({ outcome: 'made', felt: 'skipped', doneAt }), '2027-07-01');
    expect(states(made)).toEqual(['exam:done', 'felt:done', 'result:done', 'poster:now!']);
    const saved = examJourney(upsc({ outcome: 'made', felt: 'okay', doneAt, poster: { savedAt: new Date(2027, 6, 1, 9).getTime() } }), '2027-07-02');
    expect(states(saved)).toEqual(['exam:done', 'felt:done', 'result:done', 'poster:done']);
    expect(saved?.[3]).toMatchObject({ detail: 'Saved · 1 Jul', short: 'saved' });
    expect(made?.[2]).toMatchObject({ detail: '🎉 You made it · 30 Jun', short: '🎉 30 Jun' });
    expect(journeyWaiting(made!)).toBe(1);
    expect(states(examJourney(upsc({ outcome: 'missed', felt: 'tough', doneAt }), '2027-07-01'))).toEqual(['exam:done', 'felt:done', 'result:done', 'plan:now!']);
    expect(states(examJourney(upsc({ outcome: 'missed', doneAt }), '2027-07-01', true))).toEqual(['exam:done', 'felt:done', 'result:done', 'plan:done']);
  });

  it('after I made it, the poster and the success story can each be done in any order', () => {
    const doneAt = new Date(2027, 5, 30, 10).getTime();
    const share = { done: false, detail: 'Share how you did it', short: 'waiting', actionable: true };
    const both = examJourney(upsc({ outcome: 'made', felt: 'okay', doneAt }), '2027-07-01', false, share);
    expect(states(both)).toEqual(['exam:done', 'felt:done', 'result:done', 'poster:now!', 'story:later!']);
    expect(journeyWaiting(both!)).toBe(2);
    const checking = { done: false, detail: 'Sent · YouDO is checking it', short: 'sent', actionable: false };
    expect(states(examJourney(upsc({ outcome: 'made', felt: 'okay', doneAt }), '2027-07-01', false, checking))).toEqual(['exam:done', 'felt:done', 'result:done', 'poster:now!', 'story:later']);
    const live = { done: true, detail: 'Published', short: 'live', actionable: false };
    const posterSaved = { outcome: 'made' as const, felt: 'okay' as const, doneAt, poster: { savedAt: doneAt } };
    expect(states(examJourney(upsc(posterSaved), '2027-07-02', false, live))).toEqual(['exam:done', 'felt:done', 'result:done', 'poster:done', 'story:done']);
    // Signed out (no story step) and after "Not this time": no story step.
    expect(states(examJourney(upsc(posterSaved), '2027-07-02', false, null))).toEqual(['exam:done', 'felt:done', 'result:done', 'poster:done']);
    expect(examJourney(upsc({ outcome: 'missed', doneAt }), '2027-07-01', false, share)?.some((s) => s.id === 'story')).toBe(false);
  });
});

describe('hoursWords', () => {
  it('says hour for one and hours for more', () => {
    expect(hoursWords(3_600_000)).toBe('1 hour');
    expect(hoursWords(90 * 60_000)).toBe('1 hour');
    expect(hoursWords(254 * 3_600_000)).toBe('254 hours');
    expect(hoursWords(45 * 60_000)).toBe('45m');
  });
});
