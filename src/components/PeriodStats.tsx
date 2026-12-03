import './periodStats.css';
import { useMemo, useState } from 'react';
import { markTried } from '../lib/guideTried';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Overlay from './Overlay';
import type { GoalNode, Task, TaskSession } from '../types';
import { comparable, comparisonLabel, firstSittingDate, hm, oldestBack, PERIOD_KINDS, periodRange, periodStats, previousRange, spanDays, TIME_SLOTS, type PeriodKind, type PeriodRange, type PeriodStats } from '../lib/periodStats';
import { hapticTick } from '../lib/haptics';

const LABELS: Record<PeriodKind, string> = { thisWeek: 'This week', lastWeek: 'Last week', thisMonth: 'This month', lastMonth: 'Last month' };
const weekday = (iso: string, style: 'short' | 'long' = 'short') => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: style });
const dayMonth = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const monthName = (iso: string, year = false) => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, year ? { month: 'long', year: 'numeric' } : { month: 'long' });
function rangeTitle(range: PeriodRange): string {
  if (range.kind === 'month') return monthName(range.start, true);
  const sameMonth = range.start.slice(0, 7) === range.end.slice(0, 7);
  return sameMonth
    ? /^\d/.test(dayMonth(range.start)) // "8 – 14 Jun" or "Jun 8 – 14", as the phone writes dates
      ? `${Number(range.start.slice(8))} – ${dayMonth(range.end)}`
      : `${dayMonth(range.start)} – ${Number(range.end.slice(8))}`
    : `${dayMonth(range.start)} – ${dayMonth(range.end)}`;
}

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

/** Calendar's card: this or last week or month at a glance, and the way into the review. */
export function PeriodStatsCard(props: Data & { onOpenDay: (date: string) => void }) {
  const [kind, setKind] = useState<PeriodKind>('thisWeek');
  const [review, setReview] = useState(false);
  const range = useMemo(() => periodRange(kind, props.today), [kind, props.today]);
  const { now, change } = useStats(props, range);
  const max = Math.max(...now.byDay.map((d) => d.ms), 1);
  const week = range.kind === 'week';
  const when = week ? `${rangeTitle(range)} · net focus` : `${monthName(range.start)} · net focus`;
  return (
    <section className="ps-card" aria-label="Your weeks and months">
      <div className="ps-seg" role="tablist" aria-label="Period">
        {PERIOD_KINDS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === kind} className={k === kind ? 'is-on' : ''} onClick={() => { if (k !== kind) hapticTick(); setKind(k); }}>{LABELS[k]}</button>
        ))}
      </div>
      <div className="ps-row">
        <div className="ps-total">
          <b>{hm(now.totalMs)}</b>
          <span>{when}</span>
          {now.totalMs <= 0 ? <span className="ps-cmp">No focus logged yet</span> : change && <span className={`ps-cmp is-${change.trend}`}>{change.text}</span>}
        </div>
        <div className={`ps-spark ${week ? '' : 'is-month'}`} aria-hidden>
          {now.byDay.map((d) => (
            <i key={d.date} className={`${now.best?.date === d.date ? 'is-best' : ''} ${d.ms <= 0 ? 'is-zero' : ''}`} style={{ height: `${Math.round((d.ms / max) * 100)}%` }} />
          ))}
        </div>
      </div>
      {week && (
        <div className="ps-week7" aria-hidden>
          {now.byDay.map((d) => (
            <span key={d.date} className={`${d.atBar ? 'is-on' : ''} ${d.future ? 'is-future' : ''}`}>{weekday(d.date).slice(0, 1)}</span>
          ))}
        </div>
      )}
      <p className="ps-bar-line">
        You studied <b>{barLabel(props.barHours)} or more</b> (your daily bar) on <b>{now.daysAtBar} of {now.daysCounted} {now.daysCounted === 1 ? 'day' : 'days'}</b>{range.running ? ' so far' : ''}.
      </p>
      <div className="ps-foot">
        <button type="button" onClick={() => { markTried('week'); setReview(true); }}>See the {week ? 'week' : 'month'} <ChevronRight size={14} /></button>
      </div>
      {review && <PeriodReview {...props} start={range} onClose={() => setReview(false)} />}
    </section>
  );
}

/** The review sheet: a week or a month in full; ‹ › step to the periods before and after. */
function PeriodReview(props: Data & { start: PeriodRange; onClose: () => void; onOpenDay: (date: string) => void }) {
  const base: PeriodKind = props.start.kind === 'week' ? 'thisWeek' : 'thisMonth';
  const firstBack = useMemo(() => {
    for (let b = 0; b < 240; b++) if (periodRange(base, props.today, b).start === props.start.start) return b;
    return 0;
  }, [base, props.today, props.start.start]);
  const oldest = useMemo(() => Math.max(firstBack, oldestBack(props.sessionHistory, props.start.kind, props.today)), [firstBack, props.sessionHistory, props.start.kind, props.today]);
  const [back, setBack] = useState(firstBack);
  const range = useMemo(() => periodRange(base, props.today, back), [base, props.today, back]);
  const { now, change } = useStats(props, range);
  const week = range.kind === 'week';
  const eyebrow = back === 0 ? (week ? 'This week' : 'This month') : back === 1 ? (week ? 'Last week' : 'Last month') : week ? `${back} weeks ago` : monthName(range.start);
  const open = (date: string) => { props.onClose(); props.onOpenDay(date); };
  const step = (delta: number) => { hapticTick(); setBack((b) => Math.min(oldest, Math.max(0, b + delta))); };
  return (
    <Overlay open onClose={props.onClose} align="bottom">
      <div className="ios-sheet sheet-up ps-sheet w-full max-w-md mx-auto" role="dialog" aria-label={`${eyebrow}: ${rangeTitle(range)}`}>
        <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mx-auto mt-2" />
        <header className="ps-top">
          <button type="button" className="ps-nav" aria-label={week ? 'The week before' : 'The month before'} disabled={back >= oldest} onClick={() => step(1)}><ChevronLeft size={18} /></button>
          <div className="ps-title"><small>{eyebrow}</small><b>{rangeTitle(range)}</b></div>
          <button type="button" className="ps-nav" aria-label={week ? 'The week after' : 'The month after'} disabled={back === 0} onClick={() => step(-1)}><ChevronRight size={18} /></button>
        </header>
        <div className="ps-body">
          <div className="ps-hero">
            <b>{hm(now.totalMs)}</b>
            <span>net focus · {now.sessions} {now.sessions === 1 ? 'sitting' : 'sittings'} · {now.finished} {now.finished === 1 ? 'task' : 'tasks'} finished</span>
            {change && <span className={`ps-cmp ps-pill is-${change.trend}`}>{change.text}</span>}
          </div>
          {now.totalMs <= 0 ? (
            <p className="ps-empty">No focus logged {week ? 'this week' : 'this month'}{range.running ? ' yet' : ''}.</p>
          ) : (
            <>
              {week ? <DayByDay stats={now} barHours={props.barHours} onOpenDay={open} /> : <MonthMap stats={now} barHours={props.barHours} onOpenDay={open} />}
              <WhenYouFocus stats={now} />
              {!week && <WeekByWeek stats={now} barHours={props.barHours} />}
              <WhereItWent stats={now} week={week} />
              <section className="ps-sec ps-trio">
                <div><b>{hm(now.averageSittingMs)}</b><span>Average sitting</span></div>
                <div><b>{now.longestSitting ? hm(now.longestSitting.ms) : '–'}</b><span>Longest{now.longestSitting ? ` · ${weekday(now.longestSitting.date)}` : ''}</span></div>
                <div><b>{now.daysAtBar} of {now.daysCounted}</b><span>Days with {barLabel(props.barHours)}+</span></div>
              </section>
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}

function DayByDay({ stats, barHours, onOpenDay }: { stats: PeriodStats; barHours: number; onOpenDay: (date: string) => void }) {
  const barMs = barHours * 3_600_000;
  const top = Math.max(barMs * 1.25, ...stats.byDay.map((d) => d.ms));
  const px = (ms: number) => Math.round((ms / top) * 72);
  return (
    <section className="ps-sec">
      <h3>Day by day <em>tap a day to open it</em></h3>
      <div className="ps-days">
        <i className="ps-line" style={{ bottom: `${30 + px(barMs)}px` }} aria-hidden />
        {stats.byDay.map((d) => (
          <button key={d.date} type="button" disabled={d.future} className={`ps-day ${stats.best?.date === d.date ? 'is-best' : ''} ${d.ms <= 0 ? 'is-zero' : ''}`} onClick={() => onOpenDay(d.date)} aria-label={`${weekday(d.date, 'long')} ${dayMonth(d.date)}: ${hm(d.ms)}`}>
            <u>{d.future ? '' : d.ms > 0 ? hm(d.ms) : '–'}</u>
            <i style={{ height: `${px(d.ms)}px` }} />
            <em>{weekday(d.date).slice(0, 1)}</em>
            <span className={d.atBar ? 'is-at' : ''} />
          </button>
        ))}
      </div>
      <p className="ps-note">
        <span className="ps-dash" /> your daily bar, {barLabel(barHours)} · <span className="ps-dot">●</span> studied that much or more
        {stats.best && <><br />Best day <b>{weekday(stats.best.date, 'long')} · {hm(stats.best.ms)}</b>.</>}
      </p>
    </section>
  );
}

function MonthMap({ stats, barHours, onOpenDay }: { stats: PeriodStats; barHours: number; onOpenDay: (date: string) => void }) {
  const lead = (new Date(stats.range.start + 'T12:00:00').getDay() + 6) % 7;
  // Shades relative to the month's busiest day, so any bar shows a range; the dot marks days at the bar.
  const busiest = Math.max(1, ...stats.byDay.map((d) => d.ms));
  const level = (ms: number) => (ms <= 0 ? 0 : Math.min(4, Math.ceil((ms / busiest) * 4)));
  const run = stats.longestRun;
  return (
    <section className="ps-sec">
      <h3>Your month <em>tap a day to open it</em></h3>
      <div className="ps-heat">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <em key={i}>{d}</em>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
        {stats.byDay.map((d) => (
          <button key={d.date} type="button" disabled={d.future} className={`ps-cell is-l${d.future ? 0 : level(d.ms)} ${stats.best?.date === d.date ? 'is-best' : ''}`} onClick={() => onOpenDay(d.date)} aria-label={`${dayMonth(d.date)}: ${hm(d.ms)}`}>
            {Number(d.date.slice(8))}{d.atBar && <s />}
          </button>
        ))}
      </div>
      <div className="ps-legend"><span>Less <i className="is-l1" /><i className="is-l2" /><i className="is-l3" /><i className="is-l4" /> More</span><span>● {barLabel(barHours)} or more</span></div>
      <p className="ps-note">
        You studied <b>{barLabel(barHours)} or more</b> (your daily bar) on <b>{stats.daysAtBar} of {stats.daysCounted} days</b>
        {run && run.days > 1 ? <>, <b>{spanDays(run.start, run.end)} days in a row</b> at best ({Number(run.start.slice(8))}–{dayMonth(run.end)})</> : ''}.
        {stats.best && <> Best day <b>{weekday(stats.best.date)} {dayMonth(stats.best.date)}, {hm(stats.best.ms)}</b>.</>}
      </p>
    </section>
  );
}

function WhenYouFocus({ stats }: { stats: PeriodStats }) {
  const top = stats.slots.find((s) => s.id === stats.topSlot);
  const slot = TIME_SLOTS.find((s) => s.id === stats.topSlot);
  const max = Math.max(...stats.slots.map((s) => s.share), 0.01);
  return (
    <section className="ps-sec">
      <h3>When you focus</h3>
      <div className="ps-cols">
        {stats.slots.map((s) => {
          const info = TIME_SLOTS.find((t) => t.id === s.id)!;
          return (
            <div key={s.id} className={`ps-col ${s.id === stats.topSlot ? 'is-best' : ''}`}>
              <u>{Math.round(s.share * 100)}%</u>
              <i style={{ height: `${Math.round((s.share / max) * 64)}px` }} />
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
  const last = stats.weeks[stats.weeks.length - 1];
  const short = [first, last].filter((w, i, all) => w && w.days < 7 && all.indexOf(w) === i);
  return (
    <section className="ps-sec">
      <h3>Week by week <em>weeks start Monday</em></h3>
      <div className="ps-cols is-weeks">
        {stats.weeks.map((w) => (
          <div key={w.start} className={`ps-col ${w === best && w.ms > 0 ? 'is-best' : ''}`}>
            <u>{hm(w.ms)}</u>
            <i style={{ height: `${Math.round((w.ms / max) * 80)}px` }} />
            <em>{Number(w.start.slice(8))}–{dayMonth(w.end)}</em>
            <span className={w.reached ? 'is-ok' : ''}>{w.reached ? '✓ ' : ''}of {hm(w.targetMs)}</span>
          </div>
        ))}
      </div>
      <p className="ps-note">
        Under each week: your bar for that week ({barLabel(barHours)} × its days), <span className="ps-dot">✓</span> when you reached it.
        {short.length > 0 && <> Weeks run Monday to Sunday and only {monthName(stats.range.start)}&apos;s days count, so {short.map((w) => `${Number(w.start.slice(8))}–${dayMonth(w.end)} has ${w.days} days`).join(' and ')}.</>}
      </p>
    </section>
  );
}

function WhereItWent({ stats, week }: { stats: PeriodStats; week: boolean }) {
  const shown = stats.goals.slice(0, 4);
  const rest = stats.goals.slice(4);
  const restMs = rest.reduce((s, g) => s + g.ms, 0);
  const tones = [100, 60, 38, 22, 14];
  const rows = restMs > 0 ? [...shown, { id: 'rest', title: `${rest.length} other ${rest.length === 1 ? 'goal' : 'goals'}`, ms: restMs, share: restMs / Math.max(1, stats.totalMs) }] : shown;
  return (
    <section className="ps-sec">
      <h3>Where your {hm(stats.totalMs)} went</h3>
      <div className="ps-stack" aria-hidden>
        {rows.map((g, i) => <i key={g.id ?? 'none'} style={{ width: `${g.share * 100}%`, background: `color-mix(in srgb, var(--primary) ${tones[i]}%, transparent)` }} />)}
      </div>
      <div className="ps-leg">
        {rows.map((g, i) => (
          <div key={g.id ?? 'none'}>
            <i style={{ background: `color-mix(in srgb, var(--primary) ${tones[i]}%, transparent)` }} />
            <span>{g.title}</span>
            <b>{hm(g.ms)}</b>
            <small>{Math.round(g.share * 100)}%</small>
          </div>
        ))}
      </div>
      <p className="ps-note">The whole bar is all your focus this {week ? 'week' : 'month'}, split by goal.</p>
    </section>
  );
}
