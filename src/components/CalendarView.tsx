import './calendar.css';
import { useMemo, useState, useEffect, useRef } from 'react';
import Overlay from './Overlay';
import { useLocalDay } from '../hooks/useLocalDay';
import CalendarDateDial from './CalendarDateDial';
import { calendarFocusSummary } from '../lib/calendarSummary';
import { hapticTick } from '../lib/haptics';
import { markTried } from '../lib/guideTried';
import { ChevronLeft, ChevronRight, Plus, BarChart2, X, Info } from 'lucide-react';
import DayRing from './DayRing';
import DaySessions from './DaySessions';
import DayTaskList from './DayTaskList';
import { PeriodReview } from './PeriodStats';
import type { Task } from '../types';
import { localISODate, useStore, isOpenBacklogTask } from '../store';
import { formatDuration } from '../lib/format';
import { focusLabel } from '../lib/daySessions';
import { hm } from '../lib/periodStats';
import { dayMonth } from '../lib/periodLabels';
import { isCountableSession, sessionOverlapsLocalDate } from '../lib/sessionStats';
import { taskOccurrenceOnDate, taskTimelineDates } from '../lib/taskTimeline';

interface Props {
  tasks: Task[];
  onAddTask: (date: string) => void;
  onJumpToGoal: (goalNodeId: string | null | undefined) => void;
}

type Mode = 'day' | 'week' | 'month';
const MODES: { id: Mode; label: string }[] = [{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function CalendarView({ tasks, onAddTask, onJumpToGoal }: Props) {
  const { goals, sessionHistory, streakMeta } = useStore();
  const barHours = streakMeta.barHours;
  const [cursor, setCursor] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const todayStr = useLocalDay();
  const [selectedDate, setSelectedDate] = useState<string | null>(todayStr);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('day');
  /** A day in the week or month being looked at. */
  const [anchor, setAnchor] = useState(todayStr);
  const previousToday = useRef(todayStr);
  useEffect(() => {
    if (todayStr !== previousToday.current && selectedDate === previousToday.current) {
      setSelectedDate(todayStr);
      const date = new Date(todayStr + 'T12:00:00');
      setCursor(new Date(date.getFullYear(), date.getMonth(), 1));
    }
    previousToday.current = todayStr;
  }, [todayStr, selectedDate]);
  const [dayStatsModalDate, setDayStatsModalDate] = useState<string | null>(null);
  const [showDayStatsHelp, setShowDayStatsHelp] = useState(false);
  /** Full stats is two pages in one sheet: the overview, and every session of the day. */
  const [dayStatsPage, setDayStatsPage] = useState<'overview' | 'sessions'>('overview');
  const dayStatsScrollRef = useRef<HTMLDivElement>(null);
  const closeDayStats = () => {
    setDayStatsModalDate(null);
    setDayStatsPage('overview');
  };
  const showDayStatsPage = (page: 'overview' | 'sessions') => {
    setDayStatsPage(page);
    if (dayStatsScrollRef.current) dayStatsScrollRef.current.scrollTop = 0;
  };

  const tasksByDate = useMemo(() => {
    const map: Record<string, Task[]> = {};
    const add = (d: string, t: Task) => {
      if (!map[d]) map[d] = [];
      if (!map[d].some(x => x.id === t.id)) map[d].push(t);
    };
    for (const t of tasks) {
      for (const date of taskTimelineDates(t)) {
        if (taskOccurrenceOnDate(t, date)) add(date, t);
      }
    }
    return map;
  }, [tasks]);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const monthName = cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const prevMonth = () => setCursor(new Date(year, month - 1, 1));
  const nextMonth = () => setCursor(new Date(year, month + 1, 1));

  const selectedTasks = selectedDate ? (tasksByDate[selectedDate] ?? []) : [];
  const selectedDone = selectedDate
    ? selectedTasks.filter((task) => taskOccurrenceOnDate(task, selectedDate)?.completedOnDate).length
    : 0;

  const shownDate = selectedDate ?? todayStr;
  const summary = useMemo(() => calendarFocusSummary(Object.values(sessionHistory).flat(), shownDate), [sessionHistory, shownDate]);
  const daySessions = useMemo(() => Object.values(sessionHistory).flat().filter((s) => isCountableSession(s) && sessionOverlapsLocalDate(s, shownDate)), [sessionHistory, shownDate]);
  const dayTotal = summary.netFocusMs > 0 ? focusLabel(summary.netFocusMs) : '0m';
  const dayCount = summary.count === 0 ? 'No sessions' : `${summary.count} ${summary.count === 1 ? 'session' : 'sessions'}`;
  const dayBar = `${hm(barHours * 3_600_000)} ${summary.netFocusMs >= barHours * 3_600_000 ? 'daily bar reached' : 'is your daily bar'}`;
  const selectDay = (date: string) => {
    if (date !== selectedDate) hapticTick();
    setSelectedDate(date);
    const parsed = new Date(date + 'T12:00:00');
    setCursor(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
  };
  // Week and Month open on the time you were looking at.
  const showMode = (next: Mode) => {
    if (next === mode) return;
    hapticTick();
    if (mode === 'day') setAnchor(shownDate);
    if (next !== 'day') markTried('week');
    setMode(next);
  };
  const openDay = (date: string) => { selectDay(date); setMode('day'); };

  // Gather sessions for modal date
  const modalDateSessions = useMemo(() => {
    if (!dayStatsModalDate) return [];
    const allSessions = Object.values(sessionHistory).flat();
    return allSessions.flatMap((s) => {
      const slice = sessionOverlapsLocalDate(s, dayStatsModalDate);
      if (!slice || (slice.durationMs <= 0 && slice.netFocusMs <= 0)) return [];
      return [{ session: s, slice }];
    });
  }, [dayStatsModalDate, sessionHistory]);

  const modalDateTasks = useMemo(() => {
    return dayStatsModalDate ? (tasksByDate[dayStatsModalDate] ?? []) : [];
  }, [dayStatsModalDate, tasksByDate]);

  const hasSessionProcess = (tId: string, date: string) => {
    return sessionHistory[tId]?.some((s) => {
      if (!isCountableSession(s)) return false;
      const slice = sessionOverlapsLocalDate(s, date);
      return !!slice && slice.netFocusMs > 0;
    }) ?? false;
  };

  // Group 1: Task Execution (Native)
  const nativeTasks = modalDateTasks.filter((task) => {
    const kind = taskOccurrenceOnDate(task, dayStatsModalDate!)?.kind;
    return kind === 'scheduled' || kind === 'failed';
  });
  
  // Filter out manual completions from stats calculation
  const processNativeTasks = nativeTasks.filter((task) => {
    const occurrence = taskOccurrenceOnDate(task, dayStatsModalDate!);
    return occurrence?.kind === 'failed' || !occurrence?.completedOnDate || hasSessionProcess(task.id, dayStatsModalDate!);
  });
  
  const nativeScheduledCount = processNativeTasks.length;
  const nativeCompletedCount = processNativeTasks.filter(
    (task) => taskOccurrenceOnDate(task, dayStatsModalDate!)?.completedOnDate,
  ).length;
  const nativeFailedCount = processNativeTasks.filter(
    (task) => taskOccurrenceOnDate(task, dayStatsModalDate!)?.kind === 'failed',
  ).length;
  
  const taskEfficiency = nativeScheduledCount > 0 ? Math.round((nativeCompletedCount / nativeScheduledCount) * 100) : 0;

  // Group 2: Focus Quality
  const dayTotalNFT = useMemo(
    () => modalDateSessions.filter(({ session }) => isCountableSession(session)).reduce((acc, { slice }) => acc + slice.netFocusMs, 0),
    [modalDateSessions],
  );
  const dayTotalWCD = useMemo(
    () => modalDateSessions.filter(({ session }) => isCountableSession(session)).reduce((acc, { slice }) => acc + slice.durationMs, 0),
    [modalDateSessions],
  );
  const focusEfficiency = dayTotalWCD > 0 ? Math.min(100, Math.round((dayTotalNFT / dayTotalWCD) * 100)) : 0;

  // Group 3: Momentum
  const globalBacklogsCount = tasks.filter((t) => isOpenBacklogTask(t)).length;
  const backlogsCleared = modalDateTasks.filter(
    (task) => taskOccurrenceOnDate(task, dayStatsModalDate!)?.kind === 'backlog-completed' && hasSessionProcess(task.id, dayStatsModalDate!),
  ).length;
  const totalRelevantBacklogs = globalBacklogsCount + backlogsCleared;

  let momentumStr = "";
  if (globalBacklogsCount === 0 && backlogsCleared === 0) {
    momentumStr = "Keeping the slate clean.";
  } else if (globalBacklogsCount === 0 && backlogsCleared > 0) {
    momentumStr = "Incredible. All backlogs crushed.";
  } else if (backlogsCleared > 0) {
    momentumStr = "Solid work catching up.";
  } else {
    momentumStr = "Backlogs are piling up. Time to focus.";
  }

  return (
    <div className={`calendar-workspace ${mode === 'day' ? 'is-day' : ''}`}>
      <div className="cal-modes" role="tablist" aria-label="Calendar">
        {MODES.map((m) => (
          <button key={m.id} type="button" role="tab" aria-selected={m.id === mode} className={m.id === mode ? 'is-on' : ''} onClick={() => showMode(m.id)}>{m.label}</button>
        ))}
      </div>
      {mode !== 'day' && (
        <PeriodReview kind={mode} anchor={anchor} onAnchor={setAnchor} onOpenDay={openDay} sessionHistory={sessionHistory} tasks={tasks} goals={goals} barHours={barHours} today={todayStr} />
      )}
      {mode === 'day' && <>
      {/* Two columns on a computer (desktop.css): the date and the day on the left, its tasks on the right. Phones ignore these wrappers. */}
      <div className="cal-col cal-col-left">
      <CalendarDateDial value={shownDate} today={todayStr} onChange={selectDay} monthOpen={calendarOpen} onToggleMonth={() => { hapticTick(); setCalendarOpen((open) => !open); }} />
      {calendarOpen && <div id="calendar-month-grid" className="calendar-month-panel">
      {/* Month navigation */}
      <div className="flex items-center justify-between mb-2">
        <button type="button" aria-label="Previous month" onClick={prevMonth} className="p-2 rounded-lg text-content-secondary hover:text-content-primary hover:bg-surface transition-colors">
          <ChevronLeft size={18} />
        </button>
        <h2 className="text-base font-bold text-content-primary">{monthName}</h2>
        <button type="button" aria-label="Next month" onClick={nextMonth} className="p-2 rounded-lg text-content-secondary hover:text-content-primary hover:bg-surface transition-colors">
          <ChevronRight size={18} />
        </button>
      </div>

      {/* Calendar grid */}
      <div className="bg-surface border border-subtle rounded-2xl shadow-card p-3.5">
        <div className="grid grid-cols-7 mb-2">
          {WEEKDAYS.map((d) => (
            <div key={d} className="text-center text-[10px] font-bold uppercase tracking-wider text-content-secondary py-1">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((day, i) => {
            if (day === null) return <div key={i} />;
            const dateStr = localISODate(new Date(year, month, day));
            const dayTasks = tasksByDate[dateStr] ?? [];
            const isToday = dateStr === todayStr;
            const isSelected = dateStr === selectedDate;
            const hasTasks = dayTasks.length > 0;
            const allDone = hasTasks && dayTasks.every((task) => taskOccurrenceOnDate(task, dateStr)?.completedOnDate);

            return (
              <button
                key={i}
                type="button"
                aria-pressed={isSelected}
                aria-label={new Date(dateStr + 'T12:00:00').toLocaleDateString(undefined, {dateStyle:'full'})}
                onClick={() => selectDay(dateStr)}
                className={`relative aspect-square rounded-xl flex items-center justify-center transition-all text-[13px] font-medium ${
                  isSelected
                    ? 'bg-primary text-on-primary font-semibold'
                    : isToday
                      ? 'bg-primary-soft text-primary-glow font-bold border border-primary/20'
                      : 'text-content-primary hover:bg-surface'
                }`}
              >
                {/* Math Superscript Notation x^n */}
                <span className="inline-flex items-baseline">
                  <span>{day}</span>
                  {hasTasks && (
                    <sup className={`task-sup font-bold ${
                      isSelected
                        ? 'text-warning'
                        : allDone
                          ? 'text-secondary'
                          : 'text-warning'
                    }`}>
                      {dayTasks.length}
                    </sup>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      </div>}
      {shownDate <= todayStr && (
        <section className="cal-card" aria-label="Selected day summary">
          {daySessions.length === 0 && <div className="cal-total"><strong>{dayTotal}</strong><small>{dayCount} · {dayBar}</small></div>}
          <button type="button" className="cal-full" aria-haspopup="dialog" onClick={() => setDayStatsModalDate(shownDate)}>Full stats <ChevronRight size={14} /></button>
          {daySessions.length > 0 && <DayRing key={shownDate} sessions={daySessions} date={shownDate} tasks={tasks} goals={goals} total={dayTotal} count={dayCount} bar={dayBar} />}
        </section>
      )}
      </div>
      <div className="cal-col cal-col-right">
      <div className="cal-heading">
        <h3>Tasks</h3>
        {selectedTasks.length > 0 && <span>{selectedDone} of {selectedTasks.length} done</span>}
      </div>
      <DayTaskList key={shownDate} tasks={selectedTasks} date={shownDate} today={todayStr} goals={goals} sessionHistory={sessionHistory} onJumpToGoal={onJumpToGoal} />
      <button type="button" className="cal-add" onClick={() => onAddTask(shownDate)}><Plus size={15} /> Add a task for {shownDate === todayStr ? 'today' : dayMonth(shownDate)}</button>
      </div>
      {/* Only on a computer, where there is room beside the tasks: the day's sessions, as in Full stats. */}
      {daySessions.length > 0 && (
        <section className="cal-card cal-desk-only cal-col-sessions" aria-label="Sessions">
          <div className="cal-heading cal-desk-sessions-h"><h3>Sessions</h3><span>{daySessions.length}</span></div>
          <DaySessions sessions={daySessions} date={shownDate} tasks={tasks} goals={goals} onJumpToGoal={onJumpToGoal} />
        </section>
      )}
      </>}

      {/* ── Daily Focus Stats & Efficiency Modal ── */}
      {dayStatsModalDate && (
        <Overlay open onClose={() => { if (dayStatsPage === 'sessions') showDayStatsPage('overview'); else closeDayStats(); }} align="center">
          <div className="panel sheet-up p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-subtle">
              <div className="flex items-center gap-2">
                {dayStatsPage === 'sessions' ? (
                  <button
                    type="button"
                    onClick={() => showDayStatsPage('overview')}
                    aria-label="Back to daily stats"
                    className="w-8 h-8 rounded-xl bg-elevated border border-subtle flex items-center justify-center text-content-primary"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                ) : (
                <div className="w-8 h-8 rounded-xl bg-primary-soft border border-primary/20 flex items-center justify-center text-primary dark:text-primary">
                  <BarChart2 className="w-4 h-4" />
                </div>
                )}
                <div>
                  <h3 className="text-sm font-bold text-content-primary">{dayStatsPage === 'sessions' ? `Sessions (${modalDateSessions.length})` : 'Daily Focus Stats'}</h3>
                  <p className="text-xs text-content-secondary">
                    {new Date(dayStatsModalDate + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {dayStatsPage === 'overview' && (
                <button
                  onClick={() => setShowDayStatsHelp((v) => !v)}
                  className={`p-1.5 rounded-lg ${showDayStatsHelp ? 'bg-primary-soft text-primary' : 'text-content-secondary hover:text-content-primary hover:bg-elevated'}`}
                  title="How stats work"
                >
                  <Info className="w-4 h-4" />
                </button>
                )}
                <button
                  onClick={closeDayStats}
                  aria-label="Close daily statistics"
                  className="p-1.5 rounded-lg text-content-secondary hover:text-content-primary hover:bg-elevated transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div ref={dayStatsScrollRef} className="space-y-4 max-h-[70vh] overflow-y-auto no-scrollbar pb-2">
              {dayStatsPage === 'overview' && (<>
              {showDayStatsHelp && (
                <div className="bg-elevated border border-subtle rounded-[12px] p-3.5 space-y-2 text-[12px] text-content-secondary leading-relaxed">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-content-muted">How stats work</p>
                  <p><span className="font-semibold text-content-primary">Task execution</span> counts scheduled work for this date. Completed and missed are from that set. Manual completions (no focus session) are left out so they do not inflate efficiency.</p>
                  <p><span className="font-semibold text-content-primary">Task efficiency</span> is completed ÷ scheduled for this date.</p>
                  <p><span className="font-semibold text-content-primary">Net focus</span> is time sessions were running and not paused. Overnight sessions are split at midnight so each day only gets its share.</p>
                  <p><span className="font-semibold text-content-primary">Total duration</span> is start-to-stop time on this date, including pauses.</p>
                  <p><span className="font-semibold text-content-primary">Focus efficiency</span> is net focus ÷ total duration for this date.</p>
                  <p><span className="font-semibold text-content-primary">Momentum</span> is backlogs you cleared today versus how many are still open.</p>
                  <p>Sessions under 15 seconds of focus are ignored in the totals.</p>
                </div>
              )}
              {/* Group 1: Task Execution */}
              <div className="bg-surface p-3 rounded-[12px] border border-subtle space-y-2.5">
                <h4 className="text-[10px] font-semibold text-content-muted uppercase tracking-wider">Task execution</h4>
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-elevated p-2 rounded-xl text-center min-w-0 px-1">
                    <p className="text-[9px] font-bold uppercase text-content-secondary leading-tight">Scheduled</p>
                    <p className="text-sm font-semibold text-content-primary tabular-nums">{nativeScheduledCount}</p>
                  </div>
                  <div className="bg-secondary/10 p-2 rounded-xl text-center min-w-0 px-1">
                    <p className="text-[9px] font-bold uppercase text-secondary leading-tight">Completed</p>
                    <p className="text-sm font-semibold text-secondary tabular-nums">{nativeCompletedCount}</p>
                  </div>
                  <div className="bg-error-soft p-2 rounded-xl text-center min-w-0 px-1">
                    <p className="text-[9px] font-bold uppercase text-error leading-tight">Missed</p>
                    <p className="text-sm font-semibold text-error tabular-nums">{nativeFailedCount}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] font-bold text-content-muted shrink-0 w-24">Task Efficiency</span>
                  <div className="flex-1 min-w-0 h-1.5 rounded-full bg-border-subtle overflow-hidden">
                    <div className="h-full bg-primary rounded-full" style={{ width: `${taskEfficiency}%` }} />
                  </div>
                  <span className="text-[10px] font-bold text-primary w-8 shrink-0 text-right tabular-nums">{taskEfficiency}%</span>
                </div>
              </div>

              {/* Group 2: Focus Quality */}
              <div className="bg-surface p-3 rounded-[12px] border border-subtle space-y-2.5">
                <h4 className="text-[10px] font-semibold text-content-muted uppercase tracking-wider">Focus quality</h4>
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-primary-soft p-2 rounded-xl text-center min-w-0 px-1">
                    <p className="text-[9px] font-semibold uppercase text-primary leading-tight">Net Focus</p>
                    <p className="text-sm font-semibold text-primary tabular-nums">{formatDuration(dayTotalNFT)}</p>
                  </div>
                  <div className="bg-elevated p-2 rounded-xl text-center min-w-0 px-1">
                    <p className="text-[9px] font-bold uppercase text-content-secondary leading-tight">Total Duration</p>
                    <p className="text-sm font-semibold text-content-muted tabular-nums">{formatDuration(dayTotalWCD)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] font-bold text-content-muted shrink-0 w-24">Focus Efficiency</span>
                  <div className="flex-1 min-w-0 h-1.5 rounded-full bg-border-subtle overflow-hidden">
                    <div className="h-full bg-primary rounded-full" style={{ width: `${focusEfficiency}%` }} />
                  </div>
                  <span className="text-[10px] font-semibold text-primary w-8 shrink-0 text-right tabular-nums">{focusEfficiency}%</span>
                </div>
              </div>

              {/* Group 3: Momentum */}
              <div className="bg-surface p-3 rounded-[12px] border border-subtle space-y-2">
                <h4 className="text-[10px] font-semibold text-content-muted uppercase tracking-wider">Momentum</h4>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-content-muted">Backlogs Cleared</span>
                  <span className="text-xs font-semibold text-error">
                    {totalRelevantBacklogs === 0 ? 'No Backlogs Remaining' : `${backlogsCleared} out of ${totalRelevantBacklogs}`}
                  </span>
                </div>
                <p className="text-[10.5px] font-semibold text-content-secondary italic">
                  {momentumStr}
                </p>
              </div>

              {/* Sessions: one row here, the full list on its own page. */}
              {modalDateSessions.length === 0 ? (
                <p className="text-xs text-content-secondary italic py-3 text-center bg-elevated  rounded-xl border border-subtle dark:border-subtle">
                  No focus sessions logged on this date.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => showDayStatsPage('sessions')}
                  className="w-full flex items-center justify-between gap-2 bg-surface p-3 rounded-[12px] border border-subtle text-left"
                >
                  <span className="text-xs font-bold text-content-primary">Sessions run</span>
                  <span className="flex items-center gap-1.5 text-xs text-content-secondary tabular-nums">
                    {modalDateSessions.length} · {formatDuration(dayTotalNFT)}
                    <ChevronRight className="w-4 h-4 text-content-muted" />
                  </span>
                </button>
              )}
              </>)}

              {dayStatsPage === 'sessions' && (
                <DaySessions
                  sessions={modalDateSessions.map(({ session }) => session)}
                  date={dayStatsModalDate}
                  tasks={tasks}
                  goals={goals}
                  onJumpToGoal={(id) => { closeDayStats(); onJumpToGoal(id); }}
                />
              )}
          </div>
          </div>
        </Overlay>
      )}
    </div>
  );
}
