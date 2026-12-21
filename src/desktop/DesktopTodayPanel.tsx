import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { ArrowRight, Bell, CalendarDays, Check, ChevronRight, Clock, Flame, GripVertical, History, Plus, Repeat, SlidersHorizontal, Target, Users } from 'lucide-react';
import type { GoalNode, Task, TaskSession } from '../types';
import DayRing from '../components/DayRing';
import { calendarFocusSummary } from '../lib/calendarSummary';
import { focusLabel } from '../lib/daySessions';
import { isCountableSession, sessionOverlapsLocalDate } from '../lib/sessionStats';
import { hm, hmShort } from '../lib/periodStats';
import { isTaskComplete, nextOpenItem, rollupPct } from '../lib/goalTree';
import { reminderMeta, repeatLabel } from '../lib/reminders';
import { shiftLocalISO } from '../lib/dates';
import { loadWidgetRooms, type WidgetRoom } from '../lib/homeWidgets';
import { customizeOrder, moveQuickCard, parseQuickView, QUICK_CARDS, QUICK_KEY, QUICK_MAX, toggleQuickCard, type QuickCard } from '../lib/quickView';
import { hapticTick } from '../lib/haptics';
import '../components/calendar.css';
import './desktop.css';

interface Props {
  today: string;
  userId: string | null;
  reminders: Task[];
  tasks: Task[];
  backlog: Task[];
  goals: GoalNode[];
  sessionHistory: Record<string, TaskSession[]>;
  focusByDate: Map<string, number>;
  barHours: number;
  streak: number;
  onTick: (id: string) => void;
  onUntick: (id: string) => void;
  onAddTask: (date?: string) => void;
  onFullStats: () => void;
  onOpenBacklog: () => void;
  onOpenHub: () => void;
  onOpenGoals: () => void;
}

/** Rooms change slowly; who is studying is checked every two minutes while Today is open. */
const ROOM_REFRESH_MS = 120_000;

const ICONS: Record<QuickCard, typeof Users> = {
  ring: Clock, room: Users, week: CalendarDays, backlog: History, tomorrow: ArrowRight, goal: Target,
};

function saveQuickView(list: QuickCard[]) {
  try { localStorage.setItem(QUICK_KEY, JSON.stringify(list)); } catch { /* private mode: kept for this visit */ }
}

/** A small ring for a day of the week: filled towards the daily bar, solid once reached. */
function DayDot({ ms, barMs, today }: { ms: number; barMs: number; today: boolean }) {
  const r = 12;
  const c = 2 * Math.PI * r;
  const pct = barMs > 0 ? Math.min(1, ms / barMs) : ms > 0 ? 1 : 0;
  return (
    <svg viewBox="0 0 30 30" aria-hidden className={today ? 'is-today' : ''}>
      <circle cx="15" cy="15" r={r} fill={pct >= 1 ? 'var(--primary)' : 'none'} stroke="var(--bg-fill)" strokeWidth="3.2" />
      {pct > 0 && pct < 1 && (
        <circle cx="15" cy="15" r={r} fill="none" stroke="var(--primary)" strokeWidth="3.2" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 15 15)" />
      )}
    </svg>
  );
}

/**
 * The computer layout's panel beside Today: Reminders on top, then the Quick
 * view, up to three cards the user picks and orders (Customize).
 */
export default function DesktopTodayPanel(props: Props) {
  const { today, userId, reminders, tasks, backlog, goals, sessionHistory, focusByDate, barHours, streak } = props;
  const [cards, setCards] = useState<QuickCard[]>(() => parseQuickView(localStorage.getItem(QUICK_KEY)));
  const [customizing, setCustomizing] = useState(false);
  const [dragging, setDragging] = useState<QuickCard | null>(null);
  const [rooms, setRooms] = useState<WidgetRoom[] | null>(null);
  const customRef = useRef<HTMLDivElement>(null);

  const update = (next: QuickCard[]) => {
    setCards(next);
    saveQuickView(next);
  };

  // Escape or a click outside closes Customize.
  useEffect(() => {
    if (!customizing) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setCustomizing(false); };
    const down = (e: PointerEvent) => {
      const box = customRef.current;
      if (box && !box.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.desk-qv-head')) setCustomizing(false);
    };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', down);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', down); };
  }, [customizing]);

  const wantsRoom = cards.includes('room');
  useEffect(() => {
    if (!wantsRoom || !userId) { setRooms(null); return; }
    let cancelled = false;
    const load = async () => {
      if (document.hidden) return;
      const next = await loadWidgetRooms(userId, true).catch(() => null);
      if (!cancelled && next) setRooms(next);
    };
    void load();
    const timer = window.setInterval(load, ROOM_REFRESH_MS);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [wantsRoom, userId]);

  const barMs = barHours * 3_600_000;
  const ring = useMemo(() => {
    if (!cards.includes('ring')) return null;
    const all = Object.values(sessionHistory).flat();
    const sessions = all.filter((s) => isCountableSession(s) && sessionOverlapsLocalDate(s, today));
    const summary = calendarFocusSummary(all, today);
    return {
      sessions,
      total: summary.netFocusMs > 0 ? focusLabel(summary.netFocusMs) : '0m',
      count: summary.count === 0 ? 'No sessions yet' : `${summary.count} ${summary.count === 1 ? 'session' : 'sessions'}`,
      bar: `${hm(barMs)} ${summary.netFocusMs >= barMs ? 'daily bar reached' : 'is your daily bar'}`,
    };
  }, [cards, sessionHistory, today, barMs]);

  const week = useMemo(() => {
    const dow = (new Date(`${today}T12:00:00`).getDay() + 6) % 7;
    const monday = shiftLocalISO(today, -dow);
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = shiftLocalISO(monday, i);
      return { date, ms: date > today ? 0 : focusByDate.get(date) ?? 0, letter: 'MTWTFSS'[i], future: date > today };
    });
    return { days, total: days.reduce((sum, d) => sum + d.ms, 0), reached: days.filter((d) => !d.future && barMs > 0 && d.ms >= barMs).length };
  }, [today, focusByDate, barMs]);

  const tomorrowKey = shiftLocalISO(today, 1);
  const tomorrow = useMemo(() => tasks.filter((t) => t.targetDate === tomorrowKey && !isTaskComplete(t)), [tasks, tomorrowKey]);
  const openBacklog = useMemo(() => backlog.filter((t) => !isTaskComplete(t)), [backlog]);
  const topGoal = goals[0] ?? null;
  const nextStep = topGoal ? nextOpenItem(topGoal) : null;

  const card = (id: QuickCard) => {
    switch (id) {
      case 'ring':
        return ring && (
          <section key={id} className="cal-card desk-qv-ring" aria-label="Today's ring">
            <button type="button" className="cal-full" onClick={props.onFullStats}>Calendar <ChevronRight size={14} /></button>
            {ring.sessions.length > 0
              ? <DayRing key={today} sessions={ring.sessions} date={today} tasks={tasks} goals={goals} total={ring.total} count={ring.count} bar={ring.bar} />
              : <div className="cal-total"><strong>{ring.total}</strong><small>{ring.count} · {ring.bar}</small></div>}
            <p className="desk-streak">
              {streak > 0
                ? <><Flame size={13} aria-hidden /> <b>{streak}-day streak</b> · {hm(barMs)} or more every day</>
                : <>Reach <b>{hm(barMs)}</b> today to start a streak</>}
            </p>
          </section>
        );
      case 'room': {
        const room = rooms?.[0];
        return (
          <section key={id} className="desk-card" aria-label="Your room">
            <h4>Your room {room && <button type="button" onClick={props.onOpenHub}>{room.icon} {room.name}</button>}</h4>
            {!userId ? (
              <p className="desk-empty">Sign in to study with a room.</p>
            ) : !rooms ? (
              <p className="desk-empty">Loading…</p>
            ) : !room ? (
              <p className="desk-empty">No room yet. <button type="button" onClick={props.onOpenHub}>Find one in Hub</button></p>
            ) : (
              [...room.members].sort((a, b) => Number(b.state === 'focusing') - Number(a.state === 'focusing') || b.todayMs - a.todayMs).slice(0, 5).map((m) => (
                <div key={m.id} className="desk-row">
                  <span className="desk-face" style={{ background: m.color }}>{m.initial}</span>
                  <span className="desk-row-t">{m.name}</span>
                  <small>
                    {m.state === 'focusing' && <i className="desk-live" aria-label="Studying now" />}
                    {m.state === 'focusing' ? 'studying' : m.state === 'paused' ? 'paused' : m.todayMs > 0 ? `${hm(m.todayMs)} today` : 'not yet today'}
                  </small>
                </div>
              ))
            )}
          </section>
        );
      }
      case 'week':
        return (
          <section key={id} className="desk-card" aria-label="This week">
            <h4>This week <span>{barMs > 0 ? `${week.reached} of 7 at ${hm(barMs)}` : ''}</span></h4>
            <div className="desk-big">{hm(week.total)}<small>so far</small></div>
            <div className="desk-week">
              {week.days.map((d) => (
                <div key={d.date} className={d.date === today ? 'is-today' : d.future ? 'is-future' : ''} title={d.future ? undefined : `${hm(d.ms)}`}>
                  <DayDot ms={d.ms} barMs={barMs} today={d.date === today} />
                  <span>{d.letter}</span>
                  <b>{d.future ? '' : hmShort(d.ms)}</b>
                </div>
              ))}
            </div>
          </section>
        );
      case 'backlog':
        return (
          <section key={id} className="desk-card" aria-label="Backlog">
            <h4>Backlog <span>{openBacklog.length}</span></h4>
            {openBacklog.length === 0 ? <p className="desk-empty">Nothing missed. Well done.</p> : (
              <>
                {openBacklog.slice(0, 3).map((t) => <div key={t.id} className="desk-row"><i className="desk-tick" /><span className="desk-row-t">{t.title}</span></div>)}
                <button type="button" className="desk-more" onClick={props.onOpenBacklog}>Plan them again <ChevronRight size={14} /></button>
              </>
            )}
          </section>
        );
      case 'tomorrow':
        return (
          <section key={id} className="desk-card" aria-label="Tomorrow">
            <h4>Tomorrow <span>{tomorrow.length ? `${tomorrow.length} planned` : ''}</span></h4>
            {tomorrow.length === 0 ? <p className="desk-empty">Nothing planned yet.</p> : tomorrow.slice(0, 4).map((t) => (
              <div key={t.id} className="desk-row"><i className="desk-tick" /><span className="desk-row-t">{t.title}</span></div>
            ))}
            <button type="button" className="desk-more" onClick={() => props.onAddTask(tomorrowKey)}><Plus size={14} /> Add for tomorrow</button>
          </section>
        );
      case 'goal': {
        const pct = topGoal ? Math.round(rollupPct(topGoal)) : 0;
        return (
          <section key={id} className="desk-card" aria-label="Goal progress">
            <h4>Goal progress {topGoal && <button type="button" onClick={props.onOpenGoals}>Open</button>}</h4>
            {!topGoal ? <p className="desk-empty">No goal yet. <button type="button" onClick={props.onOpenGoals}>Make one in Goals</button></p> : (
              <>
                <div className="desk-big desk-goal-t">{topGoal.title}<small>{pct}%</small></div>
                <div className="desk-bar"><i style={{ width: `${pct}%` }} /></div>
                {nextStep && <p className="desk-sub">Next: <b>{nextStep.title}</b></p>}
              </>
            )}
          </section>
        );
      }
    }
  };

  const dragProps = (id: QuickCard) => cards.includes(id) ? {
    draggable: true,
    onDragStart: (e: DragEvent) => { setDragging(id); e.dataTransfer.effectAllowed = 'move'; },
    onDragOver: (e: DragEvent) => { if (dragging && dragging !== id) { e.preventDefault(); update(moveQuickCard(cards, dragging, id)); } },
    onDragEnd: () => setDragging(null),
  } : {};

  return (
    <aside className="desk-side" aria-label="Quick view">
      <section className="desk-card" aria-label="Reminders">
        <h4><span><Bell size={12} aria-hidden /> Reminders</span><button type="button" onClick={() => props.onAddTask()}>+ Add</button></h4>
        {reminders.length === 0 ? <p className="desk-empty">Nothing to remember today.</p> : reminders.map((r) => {
          const done = isTaskComplete(r);
          const repeat = repeatLabel(r.repeat);
          const meta = reminderMeta(r, today);
          return (
            <div key={r.id} className={`desk-row ${done ? 'is-done' : ''}`}>
              <button
                type="button"
                className={`desk-tick ${done ? 'is-on' : ''}`}
                aria-pressed={done}
                aria-label={done ? `Mark “${r.title}” not done` : `Mark “${r.title}” done`}
                onClick={() => { hapticTick(); (done ? props.onUntick : props.onTick)(r.id); }}
              >
                {done && <Check size={11} strokeWidth={3} />}
              </button>
              <span className="desk-row-t">{r.title}</span>
              <small>{repeat ? <><Repeat size={10} aria-hidden /> {repeat}</> : meta}</small>
            </div>
          );
        })}
      </section>

      <div className="desk-qv-anchor">
      <div className="desk-qv-head">
        <span>Quick view</span>
        <button type="button" className={customizing ? 'is-on' : ''} aria-expanded={customizing} onClick={() => setCustomizing((v) => !v)}>
          <SlidersHorizontal size={13} aria-hidden /> Customize
        </button>
      </div>

      {customizing && (
        <div className="desk-custom" ref={customRef} role="dialog" aria-label="Customize Quick view">
          <div className="desk-custom-h"><b>Quick view</b><span>Pick up to {QUICK_MAX} · drag to reorder</span></div>
          {customizeOrder(cards).map((id) => {
            const info = QUICK_CARDS.find((c) => c.id === id)!;
            const on = cards.includes(id);
            const Icon = ICONS[id];
            const blocked = !on && cards.length >= QUICK_MAX;
            return (
              <div key={id} className={`desk-opt ${on ? 'is-on' : ''} ${dragging === id ? 'is-dragging' : ''}`} {...dragProps(id)}>
                <span className="desk-grip" aria-hidden>{on && <GripVertical size={14} />}</span>
                <span className="desk-opt-ic"><Icon size={16} aria-hidden /></span>
                <div><b>{info.title}</b><small>{blocked ? `Turn one off to add this` : info.hint}</small></div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={info.title}
                  disabled={blocked}
                  className="desk-switch"
                  onClick={() => update(toggleQuickCard(cards, id))}
                />
              </div>
            );
          })}
          <div className="desk-custom-f"><span>Reminders always stay on top</span><button type="button" onClick={() => setCustomizing(false)}>Done</button></div>
        </div>
      )}
      </div>

      {cards.length === 0 && !customizing && <p className="desk-empty desk-empty-qv">Nothing chosen. Use Customize to add up to {QUICK_MAX} cards.</p>}
      {cards.map(card)}

    </aside>
  );
}
