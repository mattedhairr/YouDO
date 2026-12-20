import { ChevronRight } from 'lucide-react';
import type { GoalNode } from '../types';
import { rollupPct } from '../store';
import { nextOpenItem } from '../lib/goalTree';
import './desktop.css';

interface Props {
  /** The level shown: the open node and the nodes beside it. */
  siblings: GoalNode[];
  currentId: string;
  /** The node they sit in, or null for top-level goals. */
  parent: GoalNode | null;
  onPick: (node: GoalNode) => void;
}

/** A small progress ring with the percentage inside. */
export function MiniRing({ pct, size = 38, stroke = 3.5 }: { pct: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-fill)" strokeWidth={stroke} />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--primary)" strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={`${(c * Math.min(100, Math.max(0, pct))) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

function endpointPct(node: GoalNode): number {
  const steps = node.steps ?? [];
  if (node.completed) return 100;
  if (steps.length === 0) return 0;
  return Math.round(((node.stepDone ?? []).filter(Boolean).length / steps.length) * 100);
}

/** On a computer, the left column inside a goal: the open part and the parts beside it. */
export default function DesktopGoalColumn({ siblings, currentId, parent, onPick }: Props) {
  return (
    <nav className="gv-colnav" aria-label={parent ? `Inside ${parent.title}` : 'Your goals'}>
      <div className="gv-colnav-head">
        <div className="min-w-0">
          <small>{parent ? 'Inside' : 'Your goals'}</small>
          <b>{parent ? parent.title : 'All goals'}</b>
        </div>
        {parent && <em>{rollupPct(parent)}%</em>}
      </div>
      {siblings.map((node) => {
        const endpoint = node.children.length === 0;
        const pct = endpoint ? endpointPct(node) : rollupPct(node);
        const next = endpoint ? null : nextOpenItem(node);
        const steps = node.steps ?? [];
        const sub = endpoint
          ? steps.length ? `${(node.stepDone ?? []).filter(Boolean).length} of ${steps.length} steps` : node.completed ? 'Done' : 'Task'
          : next ? `Next ${next.title}` : 'All done';
        const on = node.id === currentId;
        return (
          <button
            key={node.id}
            type="button"
            className={`gv-colnav-item${on ? ' is-on' : ''}`}
            aria-current={on ? 'page' : undefined}
            onClick={() => onPick(node)}
            title={node.title}
          >
            <span className="gv-mini"><MiniRing pct={pct} /><span>{pct}%</span></span>
            <span className="gv-colnav-txt"><b>{node.title}</b><span>{sub}</span></span>
            <ChevronRight size={16} aria-hidden />
          </button>
        );
      })}
    </nav>
  );
}
