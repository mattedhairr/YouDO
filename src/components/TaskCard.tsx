import { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { Calendar, Clock, FileText, Play, Pause, Bookmark, Check, MoonStar, Repeat } from 'lucide-react';
import { repeatLabel } from '../lib/reminders';
import { useUiPrefs } from '../hooks/useUiPrefs';
import type { Priority, Task, ActiveSession, TaskSession } from '../types';
import { isBacklogTask, isTaskComplete } from '../store';
import { hapticSessionStart, hapticSessionPause, hapticAmbient } from '../lib/haptics';
import Overlay from './Overlay';
import { computeNetFocusMs } from '../lib/sessionStats';
import { sessionClockLabel } from '../lib/sessionClock';
import ActivityRing from './ActivityRing';
import OriginChip from './OriginChip';
import { ambientTipSeen, markAmbientTipSeen } from '../lib/ambient';

// The v7 TaskCard is only fetched when Classic Look is on, to keep it out of the initial bundle.
const LegacyTaskCard = lazy(() => import('../legacy/LegacyTaskCard'));
const TaskSheet = lazy(() => import('./TaskSheet'));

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

const priorityStyles: Record<Priority, { dot: string; bar: string; tone: string; label: string }> = {
  high:   { dot: 'bg-error', bar: 'bg-error', tone: 'var(--error)', label: 'High priority' },
  medium: { dot: 'bg-primary', bar: 'bg-primary', tone: 'var(--primary)', label: 'Medium priority' },
  low:    { dot: 'bg-secondary', bar: 'bg-secondary', tone: 'var(--secondary)', label: 'Low priority' },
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

function ModernTaskCard({
  task, stepDone, activeSession, onAdvance, onUndo, onEdit, onDelete,
  onDragStart, onDragEnter, onDragEnd, isDragging, dragOver, originNodes, softRemove,
  onCardClick, onJumpToGoal, onOpenDescription,
  onStartSession, onPauseSession, onResumeSession, onStopSession, onOpenAmbient, taskSessions,
  streakSave,
}: Props) {
  const [expanded, setExpandedState] = useState(false);
  // The sheet loads on the first tap and stays mounted, so it can animate closed.
  const [sheetUsed, setSheetUsed] = useState(false);
  const setExpanded = (open: boolean) => { if (open) setSheetUsed(true); setExpandedState(open); };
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
          overflow-hidden relative rounded-[20px]
          bg-surface shadow-card transition-all duration-300 ease-spring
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
          <div className="bg-primary-soft px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className={`h-2 w-2 rounded-full ${isPaused ? 'bg-content-muted' : 'bg-primary animate-session-pulse'}`} />
              <span className="text-[13px] font-semibold tabular-nums text-primary">
                {isPaused ? 'Paused' : 'Focus'} · {tickerText}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              {activeSession && (
                <div className="text-[13px] text-content-secondary tabular-nums" title="Session in progress">
                  {sessionClockLabel(activeSession.startTime, activeSession.wallClockStart)}
                  {' – '}
                  <span className="text-primary">∞</span>
                </div>
              )}
              {onOpenAmbient && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    hapticAmbient();
                    markAmbientTipSeen();
                    setAmbientTip(false);
                    onOpenAmbient();
                  }}
                  aria-label="Open the ambient clock"
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-surface px-2.5 text-[12px] font-semibold text-primary transition-transform active:scale-95"
                >
                  <MoonStar size={13} className="shrink-0" />
                  Ambient
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── Main Card Body ── */}
        <div className="flex items-start gap-3 px-4 pt-3.5 pb-3.5">
          {/* Progress ring — Reminders-style leading control, tinted by priority;
              a finished task's tick takes the accent (a red one read as an error). */}
          <div
            className="mt-0.5 shrink-0 cursor-grab active:cursor-grabbing relative grid place-items-center"
            onClick={(e) => e.stopPropagation()}
            title={ps.label}
            aria-hidden="true"
          >
            {complete ? (
              <span className="w-[26px] h-[26px] rounded-full grid place-items-center bg-primary text-on-primary">
                <Check size={16} strokeWidth={3} />
              </span>
            ) : (
              <ActivityRing progress={hasSteps ? fillPct : 0} size={26} stroke={3} color={ps.tone} />
            )}
          </div>

          {/* Content Column */}
          <div className="flex-1 min-w-0">
            {/* Chip, title and path stack tightly; the play ring sits centred beside
                them instead of stretching the title row. */}
            <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
            {/* EYEBROW: where the task lives (first two path items); the rest of
                the path follows under the title. */}
            {originBadgeNodes.length > 0 ? (
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                <OriginChip names={task.goalNodeId ? originBadgeNodes.map((n) => n.title) : ['⚡ Quick', ...originBadgeNodes.map((n) => n.title)]} onClick={onJumpToGoal} />
                {task.repeat && (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-elevated px-2 py-0.5 text-[10px] font-extrabold leading-normal text-content-secondary shadow-xs">
                    <Repeat size={10} className="shrink-0 text-primary" />
                    {repeatLabel(task.repeat)}
                  </span>
                )}
              </div>
            ) : !task.goalNodeId ? (
              <div className="mb-0.5 text-[12px] font-semibold text-content-secondary">
                Quick task
              </div>
            ) : null}

            {/* Title Row */}
            <div className="flex items-start justify-between gap-3 pr-1">
              <div className="flex items-start gap-2 flex-1 min-w-0">
                <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                  <h3 className={`text-[17px] font-semibold leading-[22px] transition-colors duration-200 ${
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
                      className="inline-flex items-center gap-1 font-medium text-[13px] text-primary transition-colors shrink-0"
                      title="View full description"
                    >
                      <FileText size={13} className="shrink-0" />
                      <span>Description</span>
                    </button>
                  )}
                </div>
              </div>
              

            </div>

            {/* SUBTITLE: remaining path context. */}
            {originNodes && originNodes.length > 0 && (() => {
              const ctxNodes = originContextNodes;
              if (ctxNodes.length === 0) return null;
              return (
                <div className="mt-1 flex min-w-0 items-center gap-1 whitespace-nowrap text-[13px] text-content-secondary font-normal">
                  {ctxNodes.map((n, i) => (
                    <span key={i} className="inline-flex min-w-0 items-center gap-1">
                      <span className="truncate">{n.title}</span>
                      {i < ctxNodes.length - 1 && <span className="shrink-0 text-content-muted/60">/</span>}
                    </span>
                  ))}
                </div>
              );
            })()}
            </div>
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

            {!complete && task.resumeNote && (
              <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-content-secondary">
                <Bookmark size={13} fill="currentColor" className="shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 truncate">Left off at <span className="font-semibold text-content-primary">{task.resumeNote}</span></span>
              </div>
            )}

            {/* Date / Deadline / Description Row */}
            <div className="mt-1.5 flex items-center gap-3 text-[13px] text-content-secondary flex-wrap">
              <span className="inline-flex items-center gap-1">
                <Calendar size={13} className="text-content-muted" /> {fmtDate(task.targetDate)}
              </span>
              {isBacklogTask(task) && (
                <span className="inline-flex items-center font-semibold text-[12px] text-error bg-error-soft px-2 py-0.5 rounded-full">
                  Backlog
                </span>
              )}
              {streakSave && (
                <span className="inline-flex items-center font-semibold text-[12px] text-primary bg-primary-soft px-2 py-0.5 rounded-full">
                  Save streak
                </span>
              )}
              {task.deadline && (
                <span className={`inline-flex items-center gap-1 font-semibold ${
                  new Date(task.deadline).getTime() < Date.now() ? 'text-error' : ''
                }`}>
                  <Clock size={13} className={new Date(task.deadline).getTime() < Date.now() ? "text-error" : "text-content-muted"} /> {fmtCountdown(task.deadline)}
                </span>
              )}
            </div>
          </div>
        </div>
        
      </div>

      {isSessionTask && onOpenAmbient && ambientTip && (
        <Overlay open onClose={() => { markAmbientTipSeen(); setAmbientTip(false); }} align="center">
          <div className="panel sheet-up w-[min(20rem,calc(100vw-2rem))] p-5 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
              <MoonStar size={24} />
            </div>
            <h3 className="text-[17px] font-semibold text-content-primary">Meet the ambient clock</h3>
            <p className="mt-1.5 text-[13.5px] leading-snug text-content-secondary">
              Turn your phone sideways during a session, or tap <span className="font-semibold text-primary">Ambient</span> at the top of the card, for a big, calm full-screen timer.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { markAmbientTipSeen(); setAmbientTip(false); }}
                className="h-11 rounded-xl bg-fill text-[14px] font-semibold text-content-primary"
              >
                Got it
              </button>
              <button
                type="button"
                onClick={() => { markAmbientTipSeen(); setAmbientTip(false); hapticAmbient(); onOpenAmbient(); }}
                className="h-11 rounded-xl bg-primary text-[14px] font-semibold text-on-primary"
              >
                Try it
              </button>
            </div>
          </div>
        </Overlay>
      )}

      {sheetUsed && (
        <Suspense fallback={null}>
          <TaskSheet
            open={expanded} onClose={() => setExpanded(false)} task={task} stepDone={stepDone} taskSessions={taskSessions}
            originBadgeNodes={originBadgeNodes} originContextNodes={originContextNodes} isSessionTask={isSessionTask} softRemove={softRemove}
            onStopSession={onStopSession} onStartSession={onStartSession} onJumpToGoal={onJumpToGoal}
            onAdvance={onAdvance} onUndo={onUndo} onEdit={onEdit} onDelete={onDelete}
          />
        </Suspense>
      )}
    </>
  );
}


/** The redesign, or the v7 TaskCard under Settings → Appearance → Classic look. */
export default function TaskCard(props: Props) {
  const [{ legacyStyle }] = useUiPrefs();
  return legacyStyle ? (
    <Suspense fallback={null}>
      <LegacyTaskCard {...props} />
    </Suspense>
  ) : (
    <ModernTaskCard {...props} />
  );
}
