import { Check, CheckCircle2, Pencil, Play, Square, Bookmark, Trash2 } from 'lucide-react';
import type { Task, TaskSession } from '../types';
import { isTaskComplete } from '../store';
import { hapticSessionStart } from '../lib/haptics';
import { sessionClockRange } from '../lib/sessionClock';
import Overlay from './Overlay';

interface Props {
  open: boolean;
  onClose: () => void;
  task: Task;
  stepDone?: boolean[];
  taskSessions?: TaskSession[];
  originBadgeNodes: { title: string }[];
  originContextNodes: { title: string }[];
  isSessionTask: boolean;
  softRemove?: boolean;
  onStopSession?: () => void;
  onStartSession?: (id: string) => void;
  onJumpToGoal?: () => void;
  onAdvance: (id: string) => void;
  onUndo: (id: string) => void;
  onEdit?: (task: Task) => void;
  onDelete: (id: string) => void;
}

/** A task card's sheet (the default look): steps, Start focus session, Edit or Jump, Delete. Loaded on the first tap. */
export default function TaskSheet({
  open, onClose, task, stepDone, taskSessions, originBadgeNodes, originContextNodes, isSessionTask, softRemove,
  onStopSession, onStartSession, onJumpToGoal, onAdvance, onUndo, onEdit, onDelete,
}: Props) {
  const setExpanded = (value: false) => { if (!value) onClose(); };
  const complete = isTaskComplete(task);
  const hasSteps = task.steps.length > 0;
  // A quick task's steps tick and untick in its sheet: the next one ticks, the last ticked one unticks.
  const canTick = !task.goalNodeId && !isSessionTask;
  const tapStep = (i: number) => {
    if (!canTick) return;
    if (i === task.progress) onAdvance(task.id);
    else if (i === task.progress - 1) onUndo(task.id);
  };

  return (
    <Overlay open={open} onClose={onClose} align="bottom">
      <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] min-h-0 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        {/* Grab Handle */}
        <div className="w-10 h-1 bg-border-subtle rounded-full mx-auto -mt-1 mb-1 opacity-70 shrink-0" />

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col [&>*]:shrink-0 gap-4">
          
          {/* Header / Info Section */}
          <div className="px-1 space-y-1.5">
            {originBadgeNodes.length > 0 && (
              <p className="text-[13px] font-semibold text-primary">
                {originBadgeNodes.map((n) => n.title).join(' · ')}
              </p>
            )}
            <h3 className={`text-[22px] font-bold leading-tight ${complete ? 'line-through text-content-muted' : 'text-content-primary'}`}>
              {task.title}
            </h3>
            {originContextNodes.length > 0 && (
              <p className="text-[13px] font-medium text-content-muted leading-snug">
                {originContextNodes.map((n) => n.title).join(' / ')}
              </p>
            )}
          </div>

          {/* Resume Note Card */}
          {!complete && task.resumeNote && (
            <div className="bg-primary-soft rounded-2xl p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                <Bookmark size={14} strokeWidth={2.5} fill="currentColor" /> Left off at
              </p>
              <p className="mt-2 whitespace-pre-wrap text-[14px] font-medium leading-relaxed text-content-primary">
                {task.resumeNote}
              </p>
            </div>
          )}

          {/* Steps Card */}
          {hasSteps && (
            <div className="bg-surface rounded-2xl overflow-hidden shadow-card flex flex-col">
              <div className="flex items-center justify-between px-4 h-11 border-b border-[var(--separator)]">
                <span className="text-[13px] font-semibold text-content-secondary">Steps</span>
                <span className={`text-[12px] font-bold tabular-nums ${task.progress === task.steps.length ? 'text-secondary' : 'text-content-secondary'}`}>
                  {stepDone ? stepDone.filter(Boolean).length : task.progress} of {task.steps.length}
                </span>
              </div>
              <ul className="divide-y divide-subtle">
                {task.steps.map((s, i) => {
                  const done = stepDone?.[i] ?? i < task.progress;
                  let stamp: string | null = null;
                  if (done && taskSessions) {
                    const sess = taskSessions.find((item) => item.completedStepIndices?.includes(i));
                    if (sess?.manual) stamp = 'Manual';
                    else if (sess) stamp = sessionClockRange(sess.startTime, sess.endTime, sess.wallClockStart, sess.wallClockEnd);
                  }
                  return (
                    <li key={i} onClick={canTick ? () => tapStep(i) : undefined} role={canTick && (i === task.progress || i === task.progress - 1) ? 'button' : undefined} className="flex items-center gap-3 px-4 h-12 transition-colors bg-surface">
                      <div className="shrink-0">
                        {done ? (
                          <div className="w-[22px] h-[22px] rounded-full bg-primary text-on-primary flex items-center justify-center">
                            <Check size={14} strokeWidth={3} />
                          </div>
                        ) : (
                          <div className="w-[22px] h-[22px] rounded-full border-[1.5px] border-[var(--text-muted)]" style={canTick && i === task.progress ? { borderColor: 'var(--primary)', borderWidth: 2 } : undefined} />
                        )}
                      </div>
                      <span className={`flex-1 min-w-0 text-[17px] truncate ${done ? 'line-through text-content-muted' : 'text-content-primary'}`}>
                        {s}
                      </span>
                      {stamp && (
                        <span className="text-[11px] font-medium tabular-nums text-content-muted shrink-0 bg-elevated px-2 py-0.5 rounded-md">
                          {stamp}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {canTick && <p className="px-4 pb-3 pt-1 text-[12px] font-medium text-content-muted">Tap a circle to tick the next step. Tap ✓ to undo it.</p>}
            </div>
          )}

          {!hasSteps && canTick && (
            <div className="bg-surface border border-subtle rounded-2xl overflow-hidden shadow-sm">
              <button type="button" onClick={() => (complete ? onUndo(task.id) : onAdvance(task.id))} aria-pressed={complete}
                className="w-full flex items-center gap-3 px-4 h-12 text-left">
                {complete ? (
                  <span className="w-[22px] h-[22px] rounded-full bg-primary text-on-primary flex items-center justify-center shrink-0"><Check size={14} strokeWidth={3} /></span>
                ) : (
                  <span className="w-[22px] h-[22px] rounded-full shrink-0" style={{ border: '2px solid var(--primary)' }} />
                )}
                <span className={`flex-1 min-w-0 text-[16px] font-medium ${complete ? 'line-through text-content-muted' : 'text-content-primary'}`}>Mark done</span>
              </button>
              <p className="px-4 pb-3 pt-1 text-[12px] font-medium text-content-muted">Tap the circle when it is done. Tap ✓ to undo.</p>
            </div>
          )}
        </div>

        {/* Fixed Footer Actions */}
        <div className="flex flex-col gap-2 mt-2 shrink-0">
          {isSessionTask ? (
            <button
              onClick={() => { setExpanded(false); onStopSession?.(); }}
              className="w-full h-[50px] rounded-full bg-error text-white font-semibold text-[17px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Square size={16} strokeWidth={2.5} className="fill-current" />
              Stop session
            </button>
          ) : !complete ? (
            <button
              onClick={() => { setExpanded(false); hapticSessionStart(); onStartSession?.(task.id); }}
              className="btn-primary w-full h-[50px] text-[17px] flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Play size={16} strokeWidth={2.5} className="fill-current" />
              Start focus session
            </button>
          ) : null}

          <div className="flex gap-2">
            <button
              onClick={() => {
                setExpanded(false);
                if (task.goalNodeId && onJumpToGoal) onJumpToGoal();
                else if (isSessionTask) onStopSession?.();
                else if (!task.goalNodeId && onEdit) onEdit(task);
                else onAdvance(task.id);
              }}
              className="flex-1 h-[50px] rounded-full bg-surface text-primary text-[15px] font-semibold flex items-center justify-center gap-2 shadow-card active:opacity-70 transition-opacity"
            >
              {canTick ? <Pencil size={18} /> : <CheckCircle2 size={18} />}
              {task.goalNodeId ? 'Jump' : isSessionTask ? 'Finish sitting' : 'Edit'}
            </button>

            {!isSessionTask && (
              <button
                onClick={() => { setExpanded(false); onDelete(task.id); }}
                className="flex-1 h-[50px] rounded-full bg-surface text-error text-[15px] font-semibold flex items-center justify-center gap-2 shadow-card active:opacity-70 transition-opacity"
              >
                <Trash2 size={18} />
                {softRemove ? 'Remove' : 'Delete task'}
              </button>
            )}
          </div>
        </div>
      </div>
    </Overlay>
  );
}
