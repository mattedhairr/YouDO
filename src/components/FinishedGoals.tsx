import { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { GoalNode } from '../types';
import { useStore } from '../store';
import { examStats, hoursLabel } from '../lib/exam';
import { examDone } from '../lib/examDays';
import Overlay from './Overlay';
import './finishedGoals.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const longDay = (iso?: string) =>
  iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : null;

/**
 * Finished goals (exam goals whose result was told): their own page, opened
 * from the row at the bottom of Goals. Totals, then the goals grouped by how
 * they ended, newest first. Tapping one opens it in Goals.
 */
export default function FinishedGoals({ onClose, onOpenGoal }: { onClose: () => void; onOpenGoal: (id: string) => void }) {
  const { goals, tasks, sessionHistory } = useStore();
  const rows = useMemo(() => goals
    .filter(examDone)
    .map((goal) => ({ goal, stats: examStats(goal, sessionHistory, tasks) }))
    .sort((a, b) => (b.goal.exam?.doneAt ?? 0) - (a.goal.exam?.doneAt ?? 0)), [goals, sessionHistory, tasks]);
  const made = rows.filter((r) => r.goal.exam?.outcome === 'made');
  const missed = rows.filter((r) => r.goal.exam?.outcome !== 'made');
  const totalMs = rows.reduce((sum, r) => sum + r.stats.ms, 0);

  const group = (title: string, list: typeof rows) => list.length > 0 && (
    <section>
      <h3 className="fg-section">{title}</h3>
      <div className="fg-list">
        {list.map(({ goal, stats }) => <Row key={goal.id} goal={goal} ms={stats.ms} days={stats.days} onOpen={() => onOpenGoal(goal.id)} />)}
      </div>
    </section>
  );

  return (
    <Overlay open onClose={onClose} align="full">
      <div className="fg-page">
        <button type="button" className="fg-back" onClick={onClose}><ChevronLeft size={18} />Goals</button>
        <h2 className="fg-title">Finished goals</h2>
        <p className="fg-sub">Exams you've closed. Their hours stay in every stat.</p>
        <div className="fg-strip">
          <div><b>{rows.length}</b><span>finished</span></div>
          <div><b>{made.length}</b><span>made it</span></div>
          <div><b>{totalMs > 0 ? hoursLabel(totalMs) : '0h'}</b><span>focused</span></div>
        </div>
        {group('You made it', made)}
        {group('Not this time', missed)}
      </div>
    </Overlay>
  );
}

function Row({ goal, ms, days, onOpen }: { goal: GoalNode; ms: number; days: number; onOpen: () => void }) {
  const made = goal.exam?.outcome === 'made';
  const examDay = longDay(goal.endDate);
  const meta = [examDay ? `Exam ${examDay}` : null, days > 0 ? `${days} ${days === 1 ? 'day' : 'days'}` : null].filter(Boolean).join(' · ');
  return (
    <button type="button" className="fg-row" onClick={onOpen}>
      <span className={`fg-badge ${made ? 'is-made' : 'is-missed'}`} aria-hidden>{made ? '🎓' : '🌱'}</span>
      <span className="fg-text">
        <b>{goal.title}</b>
        {meta && <small>{meta}</small>}
      </span>
      <span className="fg-hours"><b>{ms > 0 ? hoursLabel(ms) : '0h'}</b><small>focused</small></span>
      <ChevronRight size={16} className="fg-chev" aria-hidden />
    </button>
  );
}
