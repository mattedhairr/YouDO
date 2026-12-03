import { useState } from 'react';
import { ChevronDown, ChevronRight, Folder, FolderOpen, ListChecks, Target } from 'lucide-react';
import { planDeepestOpen, planKey, planShift, type PlanNode } from '../../lib/successStories';
import './stories.css';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "2 parts · 3 steps". */
const inside = (n: PlanNode) => [n.c?.length ? count(n.c.length, 'part', 'parts') : '', n.s?.length ? count(n.s.length, 'step', 'steps') : ''].filter(Boolean).join(' · ');

interface TreeState {
  open: ReadonlySet<string>;
  shift: number;
  toggle: (key: string) => void;
}

function Steps({ steps }: { steps: string[] }) {
  return <ul className="pt-steps">{steps.map((s, i) => <li key={i}><i aria-hidden />{s}</li>)}</ul>;
}

/** The children of a node: inside an indent with a trunk line, or flat when their parent is slid away. */
function Kids({ nodes, depth, parent, tree, indent }: { nodes: PlanNode[]; depth: number; parent: string; tree: TreeState; indent: boolean }) {
  return (
    <ul className={indent ? 'pt-kids' : 'pt-flat'}>
      {nodes.map((n, i) => <Branch key={i} node={n} depth={depth} k={planKey(parent, i)} tree={tree} />)}
    </ul>
  );
}

function Branch({ node, depth, k, tree }: { node: PlanNode; depth: number; k: string; tree: TreeState }) {
  const open = tree.open.has(k);
  const kids = node.c ?? [];
  const steps = node.s ?? [];
  const canOpen = kids.length > 0 || steps.length > 0;
  const shown = depth >= tree.shift;
  // A level slid out of view: no row, no indent; only what is open inside it.
  if (!shown) {
    if (!open) return null;
    return (
      <li className="pt-node">
        {kids.length > 0 && <Kids nodes={kids} depth={depth + 1} parent={k} tree={tree} indent={false} />}
        {steps.length > 0 && <Steps steps={steps} />}
      </li>
    );
  }
  const Icon = kids.length ? (open ? FolderOpen : Folder) : ListChecks;
  const label = depth === 1 && kids.length ? count(kids.length, 'chapter', 'chapters') : inside(node);
  return (
    <li className="pt-node">
      <button type="button" className="pt-row" onClick={() => canOpen && tree.toggle(k)} aria-expanded={canOpen ? open : undefined} disabled={!canOpen}>
        <span className="pt-chev" aria-hidden>{canOpen ? (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : null}</span>
        <span className={`pt-icon ${kids.length ? 'is-folder' : 'is-leaf'}`} aria-hidden><Icon size={16} /></span>
        <span className="pt-text">
          <b>{node.t}</b>
          {label && <small>{label}</small>}
        </span>
      </button>
      {open && kids.length > 0 && <Kids nodes={kids} depth={depth + 1} parent={k} tree={tree} indent />}
      {open && steps.length > 0 && <Steps steps={steps} />}
    </li>
  );
}

/**
 * A shared plan as a tree, like Blueprint Studio: the exam, its subjects as
 * folders on a trunk line, chapters with their steps one tap away. As in the
 * Studio, at most three levels show at once: opening a fourth slides the
 * outermost away (a rail on the left marks it; a tap brings it back).
 */
export default function PlanTree({ plan, title }: { plan: PlanNode[]; title: string }) {
  // Subjects start open.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(plan.map((_, i) => planKey('', i))));
  const shift = planShift(plan, open);
  const toggle = (key: string) => setOpen((set) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const stepBack = () => setOpen((set) => {
    const next = new Set(set);
    for (const key of planDeepestOpen(plan, set)) next.delete(key);
    return next;
  });
  const tree: TreeState = { open, shift, toggle };
  const chapters = plan.reduce((sum, p) => sum + (p.c?.length ?? 0), 0);
  const stepsIn = (nodes: PlanNode[]): number => nodes.reduce((sum, n) => sum + (n.s?.length ?? 0) + stepsIn(n.c ?? []), 0);
  const steps = stepsIn(plan);
  const summary = [count(plan.length, 'subject', 'subjects'), chapters ? count(chapters, 'chapter', 'chapters') : '', steps ? count(steps, 'step', 'steps') : ''].filter(Boolean).join(' · ');

  return (
    <div className="pt">
      <div className="pt-window">
        {shift > 0 && (
          <div className="pt-rails">
            {Array.from({ length: shift }, (_, level) => (
              <button
                key={level}
                type="button"
                className="pt-rail"
                aria-label={`${shift} outer ${shift === 1 ? 'level is' : 'levels are'} tucked away. Show one more level`}
                title="Show the outer level"
                onClick={stepBack}
              />
            ))}
          </div>
        )}
        <div className="pt-body">
          {shift === 0 && (
            <div className="pt-row is-root">
              <span className="pt-chev" aria-hidden><ChevronDown size={14} /></span>
              <span className="pt-icon is-goal" aria-hidden><Target size={16} /></span>
              <span className="pt-text"><b>{title}</b><small>{summary}</small></span>
            </div>
          )}
          <Kids nodes={plan} depth={1} parent="" tree={tree} indent={shift === 0} />
        </div>
      </div>
    </div>
  );
}
