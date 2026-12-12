import { lazy, Suspense, useMemo, useState } from 'react';
import { ChevronRight, Zap } from 'lucide-react';
import { useStore } from '../store';
import { todayISO } from '../lib/dates';
import { extraFocusLine } from '../lib/extraFocus';
import { hapticTick } from '../lib/haptics';

const ExtraFocusSheet = lazy(() => import('./ExtraFocusSheet'));

/** "3h 20m", "48m". */
const hm = (ms: number) => {
  const mins = Math.round(ms / 60000);
  const h = Math.floor(mins / 60);
  return h ? `${h}h${mins % 60 ? ` ${String(mins % 60).padStart(2, '0')}m` : ''}` : `${mins}m`;
};

/**
 * One quiet line on a goal: this week's focus on its study quick tasks. Time
 * only; the goal's % never changes. Tap for its page, by week and month. It
 * stays in a week without any, so the history is always in reach.
 */
export default function ExtraFocusLine({ goalId }: { goalId: string }) {
  const { sessionHistory, tasks, goals } = useStore();
  const [open, setOpen] = useState(false);
  const today = todayISO();
  const extra = useMemo(() => extraFocusLine(goalId, sessionHistory, tasks, goals, today), [goalId, sessionHistory, tasks, goals, today]);
  if (!extra.ever) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => { hapticTick(); setOpen(true); }}
        className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl bg-primary-soft px-3 py-2 text-left"
      >
        <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-primary">
          <Zap size={13} className="shrink-0" />
          <span className="truncate">Extra focus · {extra.weekMs > 0 ? <><b className="font-bold text-content-primary">{hm(extra.weekMs)}</b> this week</> : 'none this week'}</span>
        </span>
        <ChevronRight size={14} className="shrink-0 text-content-muted" />
      </button>
      {open && (
        <Suspense fallback={null}>
          <ExtraFocusSheet goalId={goalId} sessionHistory={sessionHistory} tasks={tasks} goals={goals} today={today} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
