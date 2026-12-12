/**
 * The v7.8 TaskCard, kept unchanged for Settings → Appearance → Classic look.
 * The redesign lives in components/TaskCard.tsx, which hands over to this one.
 */
import { useState, useEffect, useRef } from 'react';
import { Calendar, Clock, FileText, GripVertical, Link2, Play, Pause, Square, Bookmark, Trash2, CheckCircle2, Pencil, Check, MoonStar, Repeat } from 'lucide-react';
import { repeatLabel } from '../lib/reminders';
import type { Priority, Task, ActiveSession, TaskSession } from '../types';
import { isBacklogTask, isTaskComplete } from '../store';
import { hapticSessionStart, hapticSessionPause, hapticAmbient } from '../lib/haptics';
import { ambientTipSeen, markAmbientTipSeen } from '../lib/ambient';
import Overlay from '../components/Overlay';
import { computeNetFocusMs } from '../lib/sessionStats';
import { sessionClockLabel, sessionClockRange } from '../lib/sessionClock';

interface Props {
  task: Task;
  stepDone?: boolean[];
  activeSession?: ActiveSession | null;
  onAdvance: (id: string) => void;
  onUndo: (id: string) => void;
  /** Edit task: opens the quick task sheet filled in (quick tasks only). */
  onEdit?: (task: Task) => void;
  onDelete: (id: string) => void;
  onDragStart: (id: string) => void;
  onDragEnter: (id: string) => void;
  onDragEnd: () => void;
  isDragging: boolean;
  dragOver: boolean;
  originNodes?: { title: string; kind: string }[];
  softRemove?: boolean;
  dark?: boolean;
  onCardClick?: () => void;
  streakSave?: boolean;
  onJumpToGoal?: () => void;
  onOpenDescription?: (title: string, description: string) => void;
  // Session callbacks
  onStartSession?: (id: string) => void;
  onPauseSession?: () => void;
  onResumeSession?: () => void;
  onStopSession?: () => void;
  onOpenAmbient?: () => void;
  taskSessions?: TaskSession[];
}

const priorityStyles: Record<Priority, { dot: string; bar: string }> = {
  high:   { dot: 'bg-error', bar: 'bg-error' },
  medium: { dot: 'bg-primary', bar: 'bg-primary' },
  low:    { dot: 'bg-secondary', bar: 'bg-secondary' },
};

function fmtDate(iso: string | null): string {
  if (!iso) return 'No date';
  const parts = iso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const [y, m, d] = parts;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function fmtCountdown(deadline: string | null): string {
  if (!deadline) return '';
  const diff = new Date(deadline).getTime() - Date.now();
  if (diff <= 0) return 'Overdue';
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  if (days > 0) return `${days}d ${hours}h`;
  return `${hours}h left`;
}

export default function LegacyTaskCard({
  task, stepDone, activeSession, onAdvance, onUndo, onEdit, onDelete,
  onDragStart, onDragEnter, onDragEnd, isDragging, dragOver, originNodes, softRemove,
  onCardClick, onJumpToGoal, onOpenDescription,
  onStartSession, onPauseSession, onResumeSession, onStopSession, onOpenAmbient, taskSessions,
  streakSave,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const longPressTimer = useRef<number | null>(null);
  const skipClickAfterAmbient = useRef(false);

  const isSessionTask = activeSession?.taskId === task.id;
  /** One-time pointer to the ambient clock, shown on the first running session. */
  const [ambientTip, setAmbientTip] = useState(() => !ambientTipSeen());
  const isPaused = isSessionTask && activeSession?.isPaused;

  // Live timer for active session
  useEffect(() => {
    if (!isSessionTask || !activeSession) return;

    const calc = () => {
      return Math.floor(computeNetFocusMs(activeSession, Date.now()) / 1000);
    };

    setElapsed(calc());
    if (activeSession.isPaused) return;

    const interval = setInterval(() => {
      setElapsed(calc());
    }, 1000);

    return () => {
      clearInterval(interval);
      clearLongPress();
    };
  }, [activeSession, isSessionTask]);

  const ps = priorityStyles[task.priority];
  const total = task.steps.length || 1;
  const fillPct = (task.progress / total) * 100;
  const complete = isTaskComplete(task);
  const hasSteps = task.steps.length > 0;
  // A quick task's steps tick and untick in its sheet: the next one ticks, the last ticked one unticks.
  const canTick = !task.goalNodeId && !isSessionTask;
  const tapStep = (i: number) => {
    if (!canTick) return;
    if (i === task.progress) onAdvance(task.id);
    else if (i === task.progress - 1) onUndo(task.id);
  };
  const originBadgeNodes = originNodes?.slice(0, Math.min(2, originNodes.length)) ?? [];
  const originContextNodes = originNodes?.slice(originBadgeNodes.length) ?? [];

  const hours = Math.floor(elapsed / 3600);
  const minutes = Math.floor((elapsed % 3600) / 60);
  const seconds = elapsed % 60;
  const tickerText = hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const clearLongPress = () => {
    if (longPressTimer.current != null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const openAmbient = () => {
    skipClickAfterAmbient.current = true;
    clearLongPress();
    onOpenAmbient?.();
  };
  
  const handleCardClick = () => {
    if (expanded) {
      setExpanded(false);
      return;
    }
    if (onCardClick) {
      onCardClick();
    } else {
      setExpanded(true);
    }
  };

  return (
    <>
      <div
        ref={cardRef}
        data-task-id={task.id}
        className={`
          overflow-hidden relative rounded-[12px] border
          bg-surface shadow-card border-subtle transition-all duration-200
          active:scale-[0.98]
          ${isDragging ? 'dragging-card' : ''}
          ${dragOver  ? 'drag-over-card ring-2 ring-primary' : ''}
          ${isSessionTask ? 'card-session-active' : ''}
          ${complete && !(activeSession && !isSessionTask) ? 'opacity-[0.68] saturate-[0.82]' : ''}
        `}
        onClick={handleCardClick}
        draggable
        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', task.id); onDragStart(task.id); }}
        onDragEnter={(e) => { e.preventDefault(); onDragEnter(task.id); }}
        onDragOver={(e) => e.preventDefault()}
        onDragEnd={onDragEnd}
        onDrop={(e) => e.preventDefault()}
      >
        {/* ── Active Session Pulsing Header Banner (if active) ── */}
        {isSessionTask && (
          <div className="bg-primary-soft border-b border-subtle px-3.5 py-2 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className={`h-2 w-2 rounded-full ${isPaused ? 'bg-content-muted' : 'bg-primary animate-session-pulse'}`} />
              <span className="text-[11px] font-mono font-semibold text-primary">
                {isPaused ? 'Paused' : 'Focus'} · {tickerText}
              </span>
            </div>
            {activeSession && (
              <div className="text-[11px] font-mono text-content-muted tabular-nums" title="Session in progress">
                {sessionClockLabel(activeSession.startTime, activeSession.wallClockStart)}
                {' – '}
                <span className="text-primary">∞</span>
              </div>
            )}
          </div>
        )}

        {/* ── Main Card Body ── */}
        <div className="flex items-start gap-2.5 px-3.5 pt-3.5 pb-3">
          {/* Drag Handle */}
          <div
            className="mt-1 cursor-grab active:cursor-grabbing shrink-0 text-content-muted hover:text-content-secondary transition"
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical size={16} />
          </div>

          {/* Content Column */}
          <div className="flex-1 min-w-0">
            {/* EYEBROW: first two path items, followed by any remaining context. */}
            {originNodes && originNodes.length > 0 ? (
              (() => {
                // A study quick task: its goal, marked as quick.
                const badgeNodes = task.goalNodeId ? originBadgeNodes : [{ title: '⚡ Quick', kind: 'quick' }, ...originBadgeNodes];
                if (badgeNodes.length === 0) return null;
                return (
                  <div className="mb-1.5 flex flex-wrap gap-1.5">
                    <div
                      onClick={(e) => {
                        if (onJumpToGoal) {
                          e.stopPropagation();
                          onJumpToGoal();
                        }
                      }}
                      className={`inline-flex max-w-full items-center gap-1.5 text-[10px] font-semibold bg-base border border-subtle rounded-lg px-2 py-0.5 ${
                        onJumpToGoal ? 'cursor-pointer hover:border-primary' : ''
                      }`}
                      title={onJumpToGoal ? 'Jump to this task in Goal Blueprint' : undefined}
                    >
                      <Link2 size={10} className="shrink-0 text-primary mr-0.5 group-hover/path:text-primary-glow transition-colors" />
                      {badgeNodes.map((n, i) => (
                        <span key={i} className="inline-flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-primary group-hover/path:text-primary-glow transition-colors">
                            {n.title}
                          </span>
                          {i < badgeNodes.length - 1 && (
                            <span className="shrink-0 text-content-muted">•</span>
                          )}
                        </span>
                      ))}
                    </div>
                    {task.repeat && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-base border border-subtle rounded-lg px-2 py-0.5 text-content-secondary">
                        <Repeat size={10} className="shrink-0 text-primary" />
                        {repeatLabel(task.repeat)}
                      </span>
                    )}
                  </div>
                );
              })()
            ) : !task.goalNodeId ? (
              <div className="mb-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-primary bg-primary-soft px-2 py-0.5 rounded-lg">
                Quick task
              </div>
            ) : null}

            {/* Title Row */}
            <div className="flex items-start justify-between gap-3 pr-1">
              <div className="flex items-start gap-2 flex-1 min-w-0">
                <span className={`mt-[6px] w-1.5 h-1.5 rounded-full shrink-0 ${ps.dot}`} />
                <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                  <h3 className={`text-[15px] font-semibold leading-snug transition-colors duration-200 ${
                    complete
                      ? 'line-through decoration-[1px] animate-strike text-content-muted'
                      : 'text-content-primary'
                  }`}>
                    {task.title}
                  </h3>
                  {task.description && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenDescription) {
                          onOpenDescription(task.title, task.description);
                        }
                      }}
                      className="inline-flex items-center gap-1 font-medium text-[11px] text-content-secondary hover:text-primary-glow transition-colors shrink-0"
                      title="View full description"
                    >
                      <FileText size={11} className="text-primary shrink-0" />
                      <span>Description</span>
                    </button>
                  )}
                </div>
              </div>
              
              {/* Ambient clock: a visible way in (holding the play chip still works). */}
              {isSessionTask && onOpenAmbient && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    hapticAmbient();
                    markAmbientTipSeen();
                    setAmbientTip(false);
                    onOpenAmbient();
                  }}
                  title="Ambient clock"
                  aria-label="Open the ambient clock"
                  className="shrink-0 grid place-items-center w-[34px] h-[34px] rounded-full border border-subtle text-content-secondary transition-transform active:scale-95"
                >
                  <MoonStar className="w-4 h-4" />
                </button>
              )}
              {/* Circular Play/Pause "Music Player" Chip (Right Aligned) */}
              {isSessionTask && (
                <button
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    skipClickAfterAmbient.current = false;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    clearLongPress();
                    longPressTimer.current = window.setTimeout(openAmbient, 450);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    clearLongPress();
                    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                  }}
                  onPointerCancel={clearLongPress}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (skipClickAfterAmbient.current) {
                      skipClickAfterAmbient.current = false;
                      return;
                    }
                    if (isPaused) {
                      hapticSessionStart();
                      onResumeSession?.();
                    } else {
                      hapticSessionPause();
                      onPauseSession?.();
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    hapticAmbient();
                    openAmbient();
                  }}
                  title="Hold for Ambient Mode"
                  className="relative shrink-0 flex items-center justify-center w-[38px] h-[38px] rounded-full group transition-transform active:scale-95"
                >
                  {/* Spinning ring when playing */}
                  {!isPaused && (
                    <div className="absolute inset-0 rounded-full border-[1.5px] border-primary/20 border-t-primary animate-spin" style={{ animationDuration: '3s' }}></div>
                  )}
                  <div className={`relative z-10 flex items-center justify-center w-7 h-7 rounded-full ${
                    isPaused
                      ? 'bg-primary text-on-primary'
                      : 'bg-primary-soft text-primary'
                  }`}>
                    {isPaused ? <Play className="w-3.5 h-3.5 fill-current ml-[1.5px]" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
                  </div>
                </button>
              )}
            </div>

            {isSessionTask && onOpenAmbient && ambientTip && (
              <div className="mt-2 flex items-center gap-2 rounded-xl bg-primary-soft px-3 py-2 text-[12.5px] leading-snug text-content-secondary">
                <MoonStar size={13} className="shrink-0 text-primary" />
                <span className="flex-1">Tap the moon for the ambient clock, or turn your phone sideways.</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    markAmbientTipSeen();
                    setAmbientTip(false);
                  }}
                  className="shrink-0 font-semibold text-primary"
                >
                  Got it
                </button>
              </div>
            )}

            {/* SUBTITLE: remaining path context. */}
            {originNodes && originNodes.length > 0 && (() => {
              const ctxNodes = originContextNodes;
              if (ctxNodes.length === 0) return null;
              return (
                <div className="mt-1 flex min-w-0 items-center gap-1 whitespace-nowrap text-[11px] text-content-muted font-normal ml-3.5">
                  {ctxNodes.map((n, i) => (
                    <span key={i} className="inline-flex min-w-0 items-center gap-1">
                      <span className="truncate">{n.title}</span>
                      {i < ctxNodes.length - 1 && <span className="shrink-0 text-content-muted/60">/</span>}
                    </span>
                  ))}
                </div>
              );
            })()}

            {!complete && task.resumeNote && (
              <div className="mt-1.5 ml-3.5 flex min-w-0 items-center gap-1.5 text-[11px] leading-4 text-content-secondary">
                <Bookmark size={11} fill="currentColor" className="shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 truncate">Left off at <span className="font-semibold text-content-primary">{task.resumeNote}</span></span>
              </div>
            )}

            {/* Date / Deadline / Description Row */}
            <div className="mt-2.5 flex items-center gap-3 text-[11px] text-content-secondary font-medium flex-wrap ml-3.5">
              <span className="inline-flex items-center gap-1">
                <Calendar size={11} className="text-content-muted" /> {fmtDate(task.targetDate)}
              </span>
              {isBacklogTask(task) && (
                <span className="inline-flex items-center font-semibold text-[10px] text-error bg-error-soft px-2 py-0.5 rounded-lg">
                  Backlog
                </span>
              )}
              {streakSave && (
                <span className="inline-flex items-center font-semibold text-[10px] text-primary bg-primary-soft px-2 py-0.5 rounded-lg">
                  Save streak
                </span>
              )}
              {task.deadline && (
                <span className={`inline-flex items-center gap-1 font-semibold ${
                  new Date(task.deadline).getTime() < Date.now() ? 'text-error' : ''
                }`}>
                  <Clock size={11} className={new Date(task.deadline).getTime() < Date.now() ? "text-error" : "text-content-muted"} /> {fmtCountdown(task.deadline)}
                </span>
              )}
            </div>
          </div>
        </div>
        
        {hasSteps && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-transparent">
            <div
              className={`h-full ${ps.bar} opacity-80`}
              style={{ width: `${fillPct}%` }}
            />
          </div>
        )}
      </div>

      <Overlay open={expanded} onClose={() => setExpanded(false)} align="bottom">
        <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] min-h-0 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
          {/* Grab Handle */}
          <div className="w-10 h-1 bg-border-subtle rounded-full mx-auto -mt-1 mb-1 opacity-70 shrink-0" />

          {/* Scrollable Content */}
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col [&>*]:shrink-0 gap-4">
            
            {/* Header / Info Section */}
            <div className="px-1 space-y-1.5">
              {originBadgeNodes.length > 0 && (
                <p className="text-[11px] font-bold text-primary uppercase tracking-wide">
                  {originBadgeNodes.map((n) => n.title).join(' · ')}
                </p>
              )}
              <h3 className={`text-[20px] font-bold leading-tight ${complete ? 'line-through text-content-muted' : 'text-content-primary'}`}>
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
              <div className="bg-primary-soft/40 border border-primary/20 rounded-2xl p-4 shadow-sm">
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
              <div className="bg-surface border border-subtle rounded-2xl overflow-hidden shadow-sm flex flex-col">
                <div className="flex items-center justify-between px-4 h-11 bg-elevated/40 border-b border-subtle">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-content-muted">Steps</span>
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
                      <li key={i} onClick={canTick ? () => tapStep(i) : undefined} role={canTick && (i === task.progress || i === task.progress - 1) ? 'button' : undefined} className={`flex items-center gap-3 px-4 h-12 transition-colors ${done ? 'bg-elevated/20' : 'bg-surface'}`}>
                        <div className="shrink-0">
                          {done ? (
                            <div className="w-5 h-5 rounded-full bg-secondary text-on-primary flex items-center justify-center">
                              <Check size={14} strokeWidth={3} />
                            </div>
                          ) : (
                            <div className="w-5 h-5 rounded-full border-[2px] border-content-muted" style={canTick && i === task.progress ? { borderColor: 'var(--primary)', borderWidth: 2 } : undefined} />
                          )}
                        </div>
                        <span className={`flex-1 min-w-0 text-[14px] font-semibold truncate ${done ? 'line-through text-content-muted' : 'text-content-primary'}`}>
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
                className="w-full h-12 rounded-2xl bg-error text-white font-bold text-[14px] flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-transform"
              >
                <Square size={16} strokeWidth={2.5} className="fill-current" />
                Stop session
              </button>
            ) : !complete ? (
              <button
                onClick={() => { setExpanded(false); hapticSessionStart(); onStartSession?.(task.id); }}
                className="w-full h-12 rounded-2xl bg-primary text-on-primary font-bold text-[14px] flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-transform"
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
                className="flex-1 h-12 rounded-2xl bg-surface border border-subtle text-content-primary text-[13px] font-bold flex items-center justify-center gap-2 shadow-sm active:bg-elevated transition-colors"
              >
                {canTick ? <Pencil size={16} className="text-secondary" /> : <CheckCircle2 size={16} className="text-secondary" />}
                {task.goalNodeId ? 'Jump' : isSessionTask ? 'Finish sitting' : 'Edit'}
              </button>

              {!isSessionTask && (
                <button
                  onClick={() => { setExpanded(false); onDelete(task.id); }}
                  className="flex-1 h-12 rounded-2xl bg-error-soft text-error border border-error/20 text-[13px] font-bold flex items-center justify-center gap-2 shadow-sm active:bg-error/20 transition-colors"
                >
                  <Trash2 size={16} className="text-error" />
                  {softRemove ? 'Remove' : 'Delete task'}
                </button>
              )}
            </div>
          </div>
        </div>
      </Overlay>
    </>
  );
}

