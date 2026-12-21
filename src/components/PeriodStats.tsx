import './periodStats.css';
import { useMemo, useState, type CSSProperties } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Zap } from 'lucide-react';
import type { GoalNode, Task, TaskSession } from '../types';
import { backTo, comparable, comparisonLabel, firstSittingDate, hm, hmShort, oldestBack, periodRange, periodStats, previousRange, TIME_SLOTS, twoHoursLabel, type PeriodRange, type PeriodStats } from '../lib/periodStats';
import { looseFocus } from '../lib/looseFocus';
import { dayMonth, periodEyebrow, rangeTitle, weekday } from '../lib/periodLabels';
import { hapticTick } from '../lib/haptics';
import ExtraFocusSheet from './ExtraFocusSheet';

interface Data {
  sessionHistory: Record<string, TaskSession[]>;
  tasks: Task[];
  goals: GoalNode[];
  barHours: number;
  today: string;
}

function useStats(data: Data, range: PeriodRange) {
  return useMemo(() => {
    const now = periodStats(data.sessionHistory, data.tasks, data.goals, range, data.barHours, data.today);
    const prev = previousRange(range, data.today);
    const before = periodStats(data.sessionHistory, data.tasks, data.goals, prev, data.barHours, data.today);
    // A running week or month, or the first one in your history, gets no comparison.
    const fair = comparable(range, prev, firstSittingDate(data.sessionHistory));
    return { now, change: fair ? comparisonLabel(now.totalMs, before.totalMs, prev, hm) : null };
  }, [data.sessionHistory, data.tasks, data.goals, data.barHours, data.today, range]);
}

const barLabel = (barHours: number) => hm(barHours * 3_600_000);

interface ReviewProps extends Data {
  kind: 'week' | 'month';
  /** A day in the week or month to show. */
  anchor: string;
  onAnchor: (date: string) => void;
  onOpenDay: (date: string) => void;
}

/** Calendar's Week and Month pages: one in full; ‹ › step to the ones before and after. */
export function PeriodReview(props: ReviewProps) {
  const { kind, today, sessionHistory } = props;
  const back = backTo(kind, props.anchor, today);
  const oldest = useMemo(() => Math.max(back, oldestBack(sessionHistory, kind, today)), [back, sessionHistory, kind, today]);
  const range = useMemo(() => periodRange(kind === 'week' ? 'thisWeek' : 'thisMonth', today, back), [kind, today, back]);
  const { now, change } = useStats(props, range);
  const week = range.kind === 'week';
  const eyebrow = periodEyebrow(range, back);
  const [extraGoal, setExtraGoal] = useState<string | null>(null);
  const step = (delta: number) => {
    const next = periodRange(week ? 'thisWeek' : 'thisMonth', today, Math.min(oldest, Math.max(0, back + delta)));
    hapticTick();
    props.onAnchor(next.counted[next.counted.length - 1] ?? today);
  };
  return (
    <section className={`ps-page ${week ? 'is-week' : 'is-month'}`} aria-label={`${eyebrow}: ${rangeTitle(range)}`}>
      <header className="ps-top">
        <button type="button" className="ps-nav" aria-label={week ? 'The week before' : 'The month before'} disabled={back >= oldest} onClick={() => step(1)}><ChevronLeft size={18} /></button>
        <div className="ps-title"><small>{eyebrow}</small><b>{rangeTitle(range)}</b></div>
        <button type="button" className="ps-nav" aria-label={week ? 'The week after' : 'The month after'} disabled={back === 0} onClick={() => step(-1)}><ChevronRight size={18} /></button>
      </header>
      <div>
        <div className="ps-hero">
          <b>{hm(now.totalMs)}</b>
          <span>net focus · {now.sessions} {now.sessions === 1 ? 'sitting' : 'sittings'} · {now.finished} {now.finished === 1 ? 'task' : 'tasks'} finished</span>
          {change && <span className={`ps-cmp ps-pill is-${change.trend}`}>{change.text}</span>}
        </div>
        {now.totalMs <= 0 ? (
          <p className="ps-empty">No focus logged {week ? 'this week' : 'this month'}{range.running ? ' yet' : ''}.</p>
        ) : (
          <>
            {week ? <DayByDay stats={now} barHours={props.barHours} onOpenDay={props.onOpenDay} /> : <MonthMap stats={now} barHours={props.barHours} onOpenDay={props.onOpenDay} />}
            <WhenYouFocus stats={now} />
            {!week && <WeekByWeek stats={now} barHours={props.barHours} />}
            <WhereItWent key={range.start} stats={now} week={week} data={props} onExtra={setExtraGoal} />
            <section className="ps-sec ps-trio">
              <div><b>{hm(now.averageDayMs)}</b><span>A day, on average</span></div>
              <div><b>{now.best ? hm(now.best.ms) : '–'}</b><span>Best day{now.best ? ` · ${week ? weekday(now.best.date) : dayMonth(now.best.date)}` : ''}</span></div>
              <div><b>{now.bestHour === null ? '–' : twoHoursLabel(now.bestHour)}</b><span>Best hours</span></div>
            </section>
          </>
        )}
      </div>
      {extraGoal && <ExtraFocusSheet goalId={extraGoal} sessionHistory={sessionHistory} tasks={props.tasks} goals={props.goals} today={today} start={range} onClose={() => setExtraGoal(null)} />}
    </section>
  );
}

function DayByDay({ stats, barHours, onOpenDay }: { stats: PeriodStats; barHours: number; onOpenDay: (date: string) => void }) {
  const barMs = barHours * 3_600_000;
  const top = Math.max(barMs * 1.25, ...stats.byDay.map((d) => d.ms));
  const px = (ms: number) => Math.round((ms / top) * 72);
  return (
    <section className="ps-sec ps-k-chart">
      <h3>Day by day <em>tap a day to open it</em></h3>
      <div className="ps-days">
        <i className="ps-line" style={{ bottom: `calc(30px + ${px(barMs)}px * var(--ps-scale, 1))` }} aria-hidden />
        {stats.byDay.map((d) => (
          <button key={d.date} type="button" disabled={d.future} className={`ps-day ${stats.best?.date === d.date ? 'is-best' : ''} ${d.ms <= 0 ? 'is-zero' : ''}`} onClick={() => onOpenDay(d.date)} aria-label={`${weekday(d.date, 'long')} ${dayMonth(d.date)}: ${hm(d.ms)}`}>
            <u>{d.future ? '' : d.ms > 0 ? hm(d.ms) : '–'}</u>
            <i style={{ height: `calc(${px(d.ms)}px * var(--ps-scale, 1))` }} />
            <em>{weekday(d.date).slice(0, 1)}</em>
            <span className={d.atBar ? 'is-at' : ''} />
          </button>
        ))}
      </div>
      <p className="ps-note">
        <span className="ps-dash" /> your daily bar, {barLabel(barHours)} · <span className="ps-dot">●</span> studied that much or more
      </p>
    </section>
  );
}

/** A ring that fills towards the daily bar; solid once the bar is reached. */
function DayRing({ share, full }: { share: number; full: boolean }) {
  const length = 2 * Math.PI * 17.25;
  return (
    <svg viewBox="0 0 40 40" aria-hidden>
      <circle className={full ? 'is-full' : ''} cx="20" cy="20" r="17.25" />
      {/* Stops short of closing, so only a day at the bar looks finished. */}
      {!full && share > 0 && <circle className="is-done" cx="20" cy="20" r="17.25" strokeDasharray={`${Math.min(0.93, share) * length} ${length}`} transform="rotate(-90 20 20)" />}
    </svg>
  );
}

function MonthMap({ stats, barHours, onOpenDay }: { stats: PeriodStats; barHours: number; onOpenDay: (date: string) => void }) {
  const lead = (new Date(stats.range.start + 'T12:00:00').getDay() + 6) % 7;
  const barMs = barHours * 3_600_000;
  const today = stats.range.running ? stats.range.counted[stats.range.counted.length - 1] : null;
  return (
    <section className="ps-sec ps-k-chart">
      <h3>Your month <em>tap a day to open it</em></h3>
      <div className="ps-month">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <em key={i}>{d}</em>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
        {stats.byDay.map((d) => (
          <button key={d.date} type="button" disabled={d.future} className={`ps-mday ${d.atBar ? 'is-full' : ''} ${d.ms <= 0 ? 'is-zero' : ''} ${d.date === today ? 'is-today' : ''}`} onClick={() => onOpenDay(d.date)} aria-label={`${dayMonth(d.date)}: ${hm(d.ms)}`}>
            <span>{!d.future && <DayRing share={d.ms / barMs} full={d.atBar} />}<b>{Number(d.date.slice(8))}</b></span>
            <small>{d.ms > 0 ? hmShort(d.ms) : ''}</small>
          </button>
        ))}
      </div>
      <p className="ps-note"><i className="ps-full" aria-hidden /> A full ring is your {barLabel(barHours)} bar. You reached it on <b>{stats.daysAtBar} of {stats.daysCounted} days</b>.</p>
    </section>
  );
}

function WhenYouFocus({ stats }: { stats: PeriodStats }) {
  const top = stats.slots.find((s) => s.id === stats.topSlot);
  const slot = TIME_SLOTS.find((s) => s.id === stats.topSlot);
  const max = Math.max(...stats.slots.map((s) => s.share), 0.01);
  return (
    <section className="ps-sec ps-k-when">
      <h3>When you focus</h3>
      <div className="ps-cols">
        {stats.slots.map((s) => {
          const info = TIME_SLOTS.find((t) => t.id === s.id)!;
          return (
            <div key={s.id} className={`ps-col ${s.id === stats.topSlot ? 'is-best' : ''}`}>
              <u>{Math.round(s.share * 100)}%</u>
              <i style={{ height: `${Math.round((s.share / max) * 64)}px`, '--share': s.share / max } as CSSProperties} />
              <em>{info.label}</em>
              <span>{info.hours}</span>
            </div>
          );
        })}
      </div>
      {top && slot && <p className="ps-note">Most of your focus came in the <b>{slot.label.toLowerCase()}, {slot.hours}</b>.</p>}
    </section>
  );
}

function WeekByWeek({ stats, barHours }: { stats: PeriodStats; barHours: number }) {
  const max = Math.max(...stats.weeks.map((w) => w.ms), 1);
  const best = stats.weeks.reduce((a, b) => (b.ms > a.ms ? b : a), stats.weeks[0]);
  const first = stats.weeks[0];
  const dates = (w: { start: string; end: string }) => (w.start === w.end ? Number(w.start.slice(8)) : `${Number(w.start.slice(8))}–${Number(w.end.slice(8))}`);
  return (
    <section className="ps-sec ps-k-weeks">
      <h3>Week by week <em>weeks start Monday</em></h3>
      <div className="ps-cols is-weeks">
        {stats.weeks.map((w) => (
          <div key={w.start} className={`ps-col ${w === best && w.ms > 0 ? 'is-best' : ''}`}>
            <u>{hm(w.ms)}</u>
            <i style={{ height: `calc(${Math.round((w.ms / max) * 80)}px * var(--ps-scale, 1))` }} />
            <em>{dates(w)}</em>
            <span className={w.reached ? 'is-ok' : ''}>{w.reached ? '✓ ' : ''}of {hm(w.targetMs)}</span>
          </div>
        ))}
      </div>
      <p className="ps-note">
        <b>“of {hm(first.targetMs)}”</b> is that week’s target: {barLabel(barHours)} a day for its {first.days} {first.days === 1 ? 'day' : 'days'}. <span className="ps-dot">✓</span> means you reached it.
      </p>
    </section>
  );
}

function WhereItWent({ stats, week, data, onExtra }: { stats: PeriodStats; week: boolean; data: Data; onExtra: (goalId: string) => void }) {
  const named = stats.goals.filter((g) => g.id !== null);
  const rest = named.slice(4);
  const restMs = rest.reduce((s, g) => s + g.ms, 0);
  const tones = [100, 60, 38, 22, 14, 9];
  const rows = [
    ...named.slice(0, 4),
    ...(restMs > 0 ? [{ id: 'rest', title: `${rest.length} other ${rest.length === 1 ? 'goal' : 'goals'}`, ms: restMs, share: restMs / Math.max(1, stats.totalMs), extraMs: 0 }] : []),
    ...stats.goals.filter((g) => g.id === null), // always its own row, so its tasks can be opened
  ];
  const [looseOpen, setLooseOpen] = useState(false);
  const loose = useMemo(
    () => (looseOpen ? looseFocus(data.sessionHistory, data.tasks, data.goals, stats.range) : []),
    [looseOpen, data.sessionHistory, data.tasks, data.goals, stats.range],
  );
  return (
    <section className="ps-sec ps-k-where">
      <h3>Where your {hm(stats.totalMs)} went</h3>
      <div className="ps-stack" aria-hidden>
        {rows.map((g, i) => <i key={g.id ?? 'none'} style={{ width: `${g.share * 100}%`, background: `color-mix(in srgb, var(--primary) ${tones[i]}%, transparent)` }} />)}
      </div>
      <div className="ps-leg">
        {rows.map((g, i) => (
          <section key={g.id ?? 'none'}>
            {g.id === null ? (
              <button type="button" className="ps-goal" aria-expanded={looseOpen} onClick={() => { hapticTick(); setLooseOpen((open) => !open); }}>
                <i style={{ background: `color-mix(in srgb, var(--primary) ${tones[i]}%, transparent)` }} />
                <span>{g.title} <ChevronDown size={14} /></span>
                <b>{hm(g.ms)}</b>
                <small>{Math.round(g.share * 100)}%</small>
              </button>
            ) : (
              <div className="ps-goal">
                <i style={{ background: `color-mix(in srgb, var(--primary) ${tones[i]}%, transparent)` }} />
                <span>{g.title}</span>
                <b>{hm(g.ms)}</b>
                <small>{Math.round(g.share * 100)}%</small>
              </div>
            )}
            {g.id === null && loose.map((t) => (
              <div key={`${t.why}:${t.title}`} className="ps-loose">
                <p>
                  <b>{t.title ?? 'Deleted task'}</b>
                  <small>{t.why && `${t.why === 'deleted' ? 'Its place in Goals was deleted' : 'Old quick task, made before goals'} · `}{t.days.length === 1 ? dayMonth(t.days[0]) : `${t.days.length} days`}</small>
                </p>
                <b>{hm(t.ms)}</b>
              </div>
            ))}
            {g.extraMs > 0 && (
              <button type="button" className="ps-extra" onClick={() => { hapticTick(); onExtra(g.id!); }}>
                <Zap size={13} /> <span>Extra focus</span> <b>{hm(g.extraMs)}</b> <ChevronRight size={15} />
              </button>
            )}
          </section>
        ))}
      </div>
      <p className="ps-note">The whole bar is all your focus this {week ? 'week' : 'month'}, split by goal.</p>
    </section>
  );
}
