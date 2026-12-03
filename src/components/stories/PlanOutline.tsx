import type { PlanNode } from '../../lib/successStories';
import './stories.css';

/** The plan's outline: each part, and under it its items with their steps. */
export default function PlanOutline({ plan }: { plan: PlanNode[] }) {
  const steps = (n: PlanNode) => (n.s?.length ? `${n.s.length} ${n.s.length === 1 ? 'step' : 'steps'}` : '');
  const inside = (n: PlanNode) => [n.c?.length ? `${n.c.length} ${n.c.length === 1 ? 'topic' : 'topics'}` : '', steps(n)].filter(Boolean).join(' · ');
  return (
    <div className="ss-outline">
      {plan.map((part, i) => (
        <div key={i}>
          <div className="ss-o1">{part.t}</div>
          {!part.c?.length && steps(part) && <div className="ss-o2">{steps(part)}</div>}
          {part.c?.map((item, j) => (
            <div key={j} className="ss-o2">{item.t}{inside(item) ? ` · ${inside(item)}` : ''}</div>
          ))}
        </div>
      ))}
    </div>
  );
}
