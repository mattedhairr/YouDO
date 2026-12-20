import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import type { GoalNode } from '../types';
import { rollupPct, useStore } from '../store';
import { nextOpenItem } from '../lib/goalTree';
import { goalTimingLabel, todayISO } from '../lib/dates';
import { hm, periodRange, periodStats } from '../lib/periodStats';
import { MiniRing } from './DesktopGoalColumn';
import './desktop.css';

interface Props {
  goals: GoalNode[];
  onOpen: (goal: GoalNode) => void;
}

/** The path to the first open chapter, without the goal itself. */
function nextPath(goal: GoalNode): string[] {
  const out: string[] = [];
  let node: GoalNode | null = goal;
  while (node && node.children.length > 0) {
    node = nextOpenItem(node);
    if (node) out.push(node.title);
  }
  return out;
}

/** On a computer, the top of Goals: each goal as a large card with its parts. */
export default function DesktopGoalCards({ goals, onOpen }: Props) {
  const { tasks, goals: allGoals, sessionHistory } = useStore();
  const week = useMemo(() => {
    const today = todayISO();
    const stats = periodStats(sessionHistory, tasks, allGoals, periodRange('thisWeek', today), 4, today);
    return new Map(stats.goals.map((g) => [g.id, g.ms]));
  }, [sessionHistory, tasks, allGoals]);

  return (
    <div className="gv-cards">
      {goals.map((goal) => {
        const pct = rollupPct(goal);
        const timing = goalTimingLabel(goal.startDate, goal.endDate);
        const path = nextPath(goal);
        const ms = week.get(goal.id) ?? 0;
        return (
          <button key={goal.id} type="button" className="gv-card" onClick={() => onOpen(goal)} id={`goal-node-${goal.id}`}>
            <span className="gv-card-top">
              <span className="gv-card-ring"><MiniRing pct={pct} size={92} stroke={9} /><b>{pct}%</b></span>
              <span className="gv-card-head">
                <span className="gv-card-title">{goal.title}</span>
                <span className="gv-card-line">
                  {timing && <em data-tone={timing.status}>{timing.label}</em>}
                  {timing && ' · '}
                  {ms > 0 ? `${hm(ms)} this week` : 'No focus this week yet'}
                </span>
                {path.length > 0 && <span className="gv-card-line">Next <b>{path.join(' › ')}</b></span>}
              </span>
              <ChevronRight size={22} className="gv-card-go" aria-hidden />
            </span>
            {goal.children.length > 0 && (
              <span className="gv-card-parts">
                {goal.children.map((part) => {
                  const p = rollupPct(part);
                  return (
                    <span key={part.id} className="gv-card-part">
                      <span>{part.title}</span>
                      <b>{p}%</b>
                      <i><u style={{ width: `${p}%` }} /></i>
                    </span>
                  );
                })}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
