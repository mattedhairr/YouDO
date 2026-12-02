import { lazy, Suspense, useState } from 'react';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import type { GoalExam, GoalNode } from '../types';
import { useStore } from '../store';
import { clockNow, examJourney, journeyWaiting, notOutYet, type JourneyStepId } from '../lib/exam';
import { ExamFlow } from './ExamToday';
import BarHistoryList from './BarHistoryList';
import { useGoalStreak } from '../hooks/useGoalStreak';
import { streakBody } from '../lib/barHistory';
import './examToday.css';

const PosterSheet = lazy(() => import('./PosterSheet'));

const TITLE: Record<JourneyStepId, string> = { exam: 'Exam', felt: 'How it went', result: 'Result', poster: 'Journey poster', plan: 'A new plan' };
/** Shorter names under the dots of the folded line. */
const SHORT_TITLE: Partial<Record<JourneyStepId, string>> = { poster: 'Poster', plan: 'New plan' };
const OPEN_KEY = 'youdo-exam-journey-open-v1';

/**
 * The Exam journey inside an exam goal, from its exam day on. Folded: the
 * steps on one line and a hint when one waits. Opened: each step's answer,
 * and buttons only on the step that can be done now, so nothing is skipped
 * ahead and the result is told only once it is out. Opens the same sheets as
 * the Today card.
 */
export default function ExamJourney({ goal, onNewGoal }: { goal: GoalNode; onNewGoal: () => void }) {
  const { goals, updateGoalNode } = useStore();
  const [sheet, setSheet] = useState<'felt' | 'result' | null>(null);
  const [posterOpen, setPosterOpen] = useState(false);
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === '1');
  const { today } = clockNow();
  const { streak, periods } = useGoalStreak(goal, today);
  const doneAt = goal.exam?.doneAt ?? Infinity;
  const steps = examJourney(goal, today, goals.some((g) => g.id !== goal.id && g.createdAt > doneAt));
  if (!steps) return null;
  const doneCount = steps.filter((s) => s.state === 'done').length;
  const waiting = journeyWaiting(steps);
  const toggle = () => {
    localStorage.setItem(OPEN_KEY, open ? '0' : '1');
    setOpen(!open);
  };
  const patch = (fn: (e: GoalExam) => GoalExam) =>
    updateGoalNode(goal.id, (n) => ({ ...n, exam: fn(n.exam ?? {}) }));
  // The filled line runs up to the step waiting (all the way once all are done).
  const fillPct = steps.length > 1 ? Math.min(1, doneCount / (steps.length - 1)) * 100 : 100;

  return (
    <section className="exam-journey" aria-label="Exam journey">
      <button type="button" className="exam-journey-head" onClick={toggle} aria-expanded={open}>
        <span>Exam journey</span>
        <em>{doneCount} of {steps.length}{open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</em>
      </button>

      {!open ? (
        <button type="button" className="exam-track-wrap" onClick={toggle} aria-label={`Open the exam journey${waiting ? ', 1 step waiting' : ''}`}>
          <span className="exam-track">
            <span className="exam-track-fill" style={{ width: `calc((100% - 64px) * ${fillPct / 100})` }} />
            {steps.map((step) => (
              <span key={step.id} className={`exam-node is-${step.state}`}>
                <span className="exam-step-dot" aria-hidden>{step.state === 'done' ? <Check size={12} strokeWidth={3} /> : null}</span>
                <b>{SHORT_TITLE[step.id] ?? TITLE[step.id]}</b>
                <small>{step.short}</small>
              </span>
            ))}
          </span>
          {waiting > 0 && <span className="exam-track-hint">1 step waiting · Tap to open</span>}
        </button>
      ) : (
        <ol className="exam-steps">
          {steps.map((step) => (
            <li key={step.id} className={`exam-step is-${step.state}`}>
              <span className="exam-step-dot" aria-hidden>{step.state === 'done' ? <Check size={12} strokeWidth={3} /> : null}</span>
              <div className="exam-step-text">
                <b>{TITLE[step.id]}</b>
                <span>{step.detail}</span>
                {step.actionable && step.id === 'felt' && (
                  <div className="exam-step-actions">
                    <button type="button" className="exam-btn is-primary" onClick={() => setSheet('felt')}>Tell YouDO</button>
                    <button type="button" className="exam-btn" onClick={() => patch((e) => ({ ...e, felt: 'skipped' }))}>Skip</button>
                  </div>
                )}
                {step.actionable && step.id === 'result' && (
                  <div className="exam-step-actions">
                    <button type="button" className="exam-btn is-primary" onClick={() => setSheet('result')}>Tell YouDO</button>
                    <button type="button" className="exam-btn" onClick={() => patch((e) => notOutYet(e, today))}>Not out yet</button>
                  </div>
                )}
                {step.id === 'poster' && (step.actionable || step.state === 'done') && (
                  <div className="exam-step-actions">
                    <button type="button" className={`exam-btn ${step.state === 'done' ? '' : 'is-primary'}`} onClick={() => setPosterOpen(true)}>{step.state === 'done' ? 'Open it' : 'Make it'}</button>
                  </div>
                )}
                {step.actionable && step.id === 'plan' && (
                  <div className="exam-step-actions">
                    <button type="button" className="exam-btn is-primary" onClick={onNewGoal}>Make a new plan</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {sheet && <ExamFlow goal={goal} start={sheet} onEnd={() => setSheet(null)} onNewGoal={onNewGoal} />}
      {posterOpen && <Suspense fallback={null}><PosterSheet goal={goal} onClose={() => setPosterOpen(false)} /></Suspense>}
      {periods.length > 0 && (
        <div className="exam-bar">
          <p className="exam-journey-head">
            <span>Daily bar</span>
            {periods.some((p) => p.hours !== null) && <em>Highest {Math.max(...periods.map((p) => p.hours ?? 0))}h</em>}
          </p>
          <p className="exam-bar-note">Your daily bar is the least you aim to study each day. A day counts toward your streak when you reach it.</p>
          <BarHistoryList periods={periods} />
          {streak && streak.days > 1 && <p className="exam-bar-streak">Best streak: <b>{streak.days} days</b>, {streakBody(streak)}</p>}
        </div>
      )}
    </section>
  );
}
