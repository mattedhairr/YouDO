import { useMemo } from 'react';
import type { GoalNode } from '../types';
import { useStore } from '../store';
import { barNotesOf, netFocusByLocalDateOverlapping } from '../lib/focusTrends';
import { barPeriods, longestBarStreak, type BarPeriod, type BarStreak } from '../lib/barHistory';
import { localISODate } from '../lib/dates';

const ISO = /^\d{4}-\d{2}-\d{2}/;

/** The span of an exam goal: its start (or the day it was made) to its exam day, or today if sooner. */
export function goalSpan(goal: Pick<GoalNode, 'startDate' | 'endDate' | 'createdAt'>, today: string): { start: string; end: string } {
  const start = goal.startDate && ISO.test(goal.startDate)
    ? goal.startDate.slice(0, 10)
    : localISODate(new Date(goal.createdAt > Date.UTC(2020, 0, 1) ? goal.createdAt : Date.now()));
  const examDay = goal.endDate && ISO.test(goal.endDate) ? goal.endDate.slice(0, 10) : today;
  return { start, end: examDay < today ? examDay : today };
}

/** The longest streak (by the daily bar of each day) and the bar's periods over a goal's span. */
export function useGoalStreak(goal: Pick<GoalNode, 'startDate' | 'endDate' | 'createdAt'>, today: string): { streak: BarStreak | null; periods: BarPeriod[] } {
  const { sessionHistory, streakMeta } = useStore();
  return useMemo(() => {
    const { start, end } = goalSpan(goal, today);
    const notes = barNotesOf(streakMeta);
    const focus = netFocusByLocalDateOverlapping(Object.values(sessionHistory).flat());
    return { streak: longestBarStreak(focus, notes, start, end), periods: barPeriods(notes, start, end) };
  }, [goal, today, sessionHistory, streakMeta]);
}
