import './periodStats.css';
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Zap } from 'lucide-react';
import Overlay from './Overlay';
import type { GoalNode, Task, TaskSession } from '../types';
import { findGoal } from '../lib/goalTree';
import { hapticTick } from '../lib/haptics';
import { extraFocusPeriod, firstExtraDate, type ExtraBucket } from '../lib/extraFocusPeriod';
import { periodEyebrow, rangeTitle, weekday } from '../lib/periodLabels';
import { backTo, hm, periodRange } from '../lib/periodStats';

interface Props {
  goalId: string;
  sessionHistory: Record<string, TaskSession[]>;
  tasks: Task[];
  goals: GoalNode[];
  today: string;
  /** The week or month to open on (Calendar's review); this week by default. */
  start?: { kind: 'week' | 'month'; start: string };
  onClose: () => void;
}

const dayNumber = (iso: string) => Number(iso.slice(8));
const bucketLabel = (b: ExtraBucket, week: boolean) => (week ? weekday(b.start).slice(0, 1) : b.start === b.end ? `${dayNumber(b.start)}` : `${dayNumber(b.start)}–${dayNumber(b.end)}`);

/** A goal's Extra focus (its study quick tasks) by week or month: the one place its history lives. */
export default function ExtraFocusSheet({ goalId, sessionHistory, tasks, goals, today, start, onClose }: Props) {
  const [kind, setKind] = useState<'week' | 'month'>(start?.kind ?? 'week');
  const [back, setBack] = useState(() => (start ? backTo(start.kind, start.start, today) : 0));
  const first = useMemo(() => firstExtraDate(goalId, sessionHistory, tasks, goals), [goalId, sessionHistory, tasks, goals]);
  const oldest = first ? backTo(kind, first, today) : 0;
  const range = useMemo(() => periodRange(kind === 'week' ? 'thisWeek' : 'thisMonth', today, back), [kind, today, back]);
  const stats = useMemo(() => extraFocusPeriod(goalId, sessionHistory, tasks, goals, range, today), [goalId, sessionHistory, tasks, goals, range, today]);
  const week = kind === 'week';
  const max = Math.max(...stats.buckets.map((b) => b.ms), 1);
  const best = stats.buckets.findIndex((b) => b.ms === max);
  // The other view opens on the same time: the week or month holding this one's last day so far.
  const show = (next: 'week' | 'month') => {
    if (next === kind) return;
    hapticTick();
    setBack(backTo(next, range.counted[range.counted.length - 1] ?? today, today));
    setKind(next);
  };
  const step = (delta: number) => { hapticTick(); setBack((b) => Math.min(Math.max(oldest, b), Math.max(0, b + delta))); };
  const goal = findGoal(goals, goalId)?.title ?? '';
  return (
    <Overlay open onClose={onClose} align="bottom">
      <div className="ios-sheet sheet-up ps-sheet w-full max-w-md mx-auto" role="dialog" aria-label={`Extra focus: ${goal}`}>
        <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mx-auto mt-2" />
        <div className="ps-xtitle">
          <h2><Zap size={17} /> Extra focus</h2>
          <p>{goal} · quick tasks outside your plan</p>
        </div>
        <div className="ps-seg is-two" role="tablist" aria-label="Period">
          {(['week', 'month'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={k === kind} className={k === kind ? 'is-on' : ''} onClick={() => show(k)}>{k === 'week' ? 'Week' : 'Month'}</button>
          ))}
        </div>
        <header className="ps-top">
          <button type="button" className="ps-nav" aria-label={week ? 'The week before' : 'The month before'} disabled={back >= oldest} onClick={() => step(1)}><ChevronLeft size={18} /></button>
          <div className="ps-title" aria-live="polite"><small>{periodEyebrow(range, back)}</small><b>{rangeTitle(range)}</b></div>
          <button type="button" className="ps-nav" aria-label={week ? 'The week after' : 'The month after'} disabled={back === 0} onClick={() => step(-1)}><ChevronRight size={18} /></button>
        </header>
        <div className="ps-body">
          <div className="ps-hero">
            <b>{hm(stats.totalMs)}</b>
            {stats.totalMs > 0 && <span>{Math.max(1, Math.round((stats.totalMs / stats.goalMs) * 100))}% of your {hm(stats.goalMs)} on this goal</span>}
          </div>
          {stats.totalMs <= 0 ? (
            <p className="ps-empty">No extra focus {week ? 'this week' : 'this month'}{range.running ? ' yet' : ''}.{oldest > back ? ' Tap ‹ for earlier ones.' : ''}</p>
          ) : (
            <>
              <section className="ps-sec">
                <h3>{week ? 'Day by day' : 'Week by week'}</h3>
                <div className="ps-cols is-extra">
                  {stats.buckets.map((b, i) => (
                    <div key={b.start} className={`ps-col ${i === best ? 'is-best' : ''} ${b.future ? 'is-future' : ''} ${b.ms > 0 ? '' : 'is-zero'}`}>
                      <u>{b.future ? '' : b.ms > 0 ? hm(b.ms) : '–'}</u>
                      <i style={{ height: `${Math.round((b.ms / max) * 74)}px` }} />
                      <em>{bucketLabel(b, week)}</em>
                    </div>
                  ))}
                </div>
              </section>
              <section className="ps-sec">
                <h3>What you did <em>{stats.tasks.length} {stats.tasks.length === 1 ? 'task' : 'tasks'}</em></h3>
                {stats.tasks.map((t) => {
                  const top = Math.max(...t.parts, 1);
                  return (
                    <div key={t.title ?? ''} className="ps-xrow">
                      <div className="ps-xname"><b>{t.title ?? 'Deleted tasks'}</b><small>{t.days} {t.days === 1 ? 'day' : 'days'}</small></div>
                      <div className="ps-xbars" aria-hidden>
                        {t.parts.map((ms, i) => <i key={i} className={ms > 0 ? '' : 'is-zero'} style={{ height: `${Math.round((ms / top) * 22)}px` }} />)}
                      </div>
                      <b>{hm(t.ms)}</b>
                    </div>
                  );
                })}
              </section>
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}
