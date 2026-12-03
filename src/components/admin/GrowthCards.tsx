import { useId, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { GrowthReport } from '../../lib/adminHub';
import { arrivalsWeek, peopleWeek, shareOf, type GrowthWeekId, type WeekDay, type WeekVersus } from '../../lib/adminGrowth';
import { Segmented } from './AdminUI';

/*
 * Owner → Growth (v9.5): People using YouDO and New people, each for This week
 * (Monday to today, never compared) or Last week (beside the week before). The
 * lines are drawn from the numbers; colours come from the theme, so they follow
 * the accent.
 */

const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const longDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const span = (start: string, end: string) => `${longDay(start)} – ${longDay(end)}`;
/** A week in few words: "23–29 Nov" or "Nov 23–29", as the phone writes dates (or across months, "30 Nov – 6 Dec"). */
const weekShort = (start: string) => {
  const end = new Date(Date.parse(`${start}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
  if (start.slice(0, 7) !== end.slice(0, 7)) return `${shortDay(start)} – ${shortDay(end)}`;
  const first = shortDay(start);
  return /^\d/.test(first) ? `${Number(start.slice(8))}–${shortDay(end)}` : `${first}–${Number(end.slice(8))}`;
};
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** A smooth line through points (a gentle cubic between each pair). */
function smooth(points: [number, number][]): string {
  return points.map(([x, y], i) => {
    if (i === 0) return `M${x.toFixed(1)},${y.toFixed(1)}`;
    const [px, py] = points[i - 1];
    const c = (x - px) / 2.5;
    return `C${(px + c).toFixed(1)},${py.toFixed(1)} ${(x - c).toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

const W = 340;
const BASE = 98;
const TOP = 22;

/** Each day of a week as a soft line; days to come (or before counting) are dots on the baseline. */
function DayLine({ days, max, ring, onPick, picked }: { days: WeekDay[]; max: number; ring: number; onPick: (i: number | null) => void; picked: number | null }) {
  const gradient = useId();
  const xs = days.map((_, i) => 22 + i * ((W - 44) / 6));
  const y = (value: number) => BASE - (value / Math.max(1, max)) * (BASE - TOP);
  const shown = days.map((d, i) => (d.value === null ? null : ([xs[i], y(d.value)] as [number, number])));
  // The line runs through the counted days, which always sit together in a week.
  const run = shown.filter((p): p is [number, number] => p !== null);
  const path = run.length ? smooth(run) : '';
  return (
    <div className="gr-line">
      <svg viewBox={`0 0 ${W} 112`} role="img" aria-label="People each day">
        <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--primary)', stopOpacity: 0.36 }} /><stop offset="1" style={{ stopColor: 'var(--primary)', stopOpacity: 0 }} /></linearGradient></defs>
        <line x1={xs[0]} x2={xs[6]} y1={BASE} y2={BASE} className="gr-base" />
        {run.length > 1 && <path d={`${path} L${run[run.length - 1][0]},${BASE} L${run[0][0]},${BASE} Z`} fill={`url(#${gradient})`} />}
        {run.length > 1 && <path d={path} className="gr-stroke" />}
        {days.map((d, i) => {
          const p = shown[i];
          if (!p) return <circle key={d.day} cx={xs[i]} cy={BASE} r={2.5} className="gr-empty" />;
          // One ring at a time: the tapped day, else the default one.
          const ringed = picked === null ? i === ring : i === picked;
          return (
            <g key={d.day} onClick={() => onPick(picked === i ? null : i)} className="gr-hit">
              <circle cx={p[0]} cy={p[1]} r={12} fill="transparent" />
              {ringed && <circle cx={p[0]} cy={p[1]} r={8} className="gr-ring" />}
              <circle cx={p[0]} cy={p[1]} r={ringed ? 4.5 : 3.5} className="gr-dot" />
              <text x={p[0]} y={p[1] - 12} textAnchor="middle" className={ringed ? 'gr-num is-on' : 'gr-num'}>{d.value}</text>
            </g>
          );
        })}
      </svg>
      <div className="gr-days">
        {days.map((d, i) => (
          <button key={d.day} type="button" disabled={d.value === null} className={(picked === null ? i === ring : i === picked) ? 'is-on' : undefined} style={{ left: `${(xs[i] / W) * 100}%` }}
            aria-pressed={picked === i} aria-label={`${longDay(d.day)}: ${d.value ?? 'not counted'}`} onClick={() => onPick(picked === i ? null : i)}>
            {d.isToday ? 'Today' : new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Twelve weeks of sign-ups as one line; this week (still going) is the dashed end. */
function WeekLine({ growth, ring, picked, onPick }: { growth: GrowthReport; ring: number; picked: number | null; onPick: (i: number | null) => void }) {
  const gradient = useId();
  const weeks = growth.weeks;
  const max = Math.max(1, ...weeks.map((w) => w.signups));
  const step = (W - 28) / Math.max(1, weeks.length - 1);
  const points = weeks.map((w, i) => [14 + i * step, BASE - (w.signups / max) * (BASE - TOP)] as [number, number]);
  const last = points.length - 1;
  const done = points.slice(0, Math.max(1, last));
  const solid = smooth(done);
  const months: { at: number; label: string }[] = [];
  weeks.forEach((w, i) => {
    const month = new Date(`${w.week}T12:00:00`).toLocaleDateString(undefined, { month: 'short' });
    if (!months.length || months[months.length - 1].label !== month) months.push({ at: i, label: month });
  });
  return (
    <div className="gr-line">
      <svg viewBox={`0 0 ${W} 112`} role="img" aria-label="New accounts, 12 weeks">
        <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--primary)', stopOpacity: 0.38 }} /><stop offset="1" style={{ stopColor: 'var(--primary)', stopOpacity: 0 }} /></linearGradient></defs>
        {done.length > 1 && <path d={`${solid} L${done[done.length - 1][0]},${BASE} L${done[0][0]},${BASE} Z`} fill={`url(#${gradient})`} />}
        {done.length > 1 && <path d={solid} className="gr-stroke" />}
        {last > 0 && <path d={smooth([points[last - 1], points[last]])} className="gr-stroke is-dashed" />}
        {points.map(([x, y], i) => {
          const ringed = picked === null ? i === ring : i === picked;
          return (
            <g key={weeks[i].week} onClick={() => onPick(picked === i ? null : i)} className="gr-hit">
              <circle cx={x} cy={y} r={12} fill="transparent" />
              {ringed && <circle cx={x} cy={y} r={8} className="gr-ring" />}
              <circle cx={x} cy={y} r={ringed ? 4.5 : 3} className={i === last ? 'gr-dot is-open' : 'gr-dot'} />
              {(ringed || i === 0) && <text x={x} y={y - 12} textAnchor="middle" className={ringed ? 'gr-num is-on' : 'gr-num'}>{weeks[i].signups}</text>}
            </g>
          );
        })}
      </svg>
      <div className="gr-months">
        {months.map((m) => <span key={m.at} style={{ left: `${((14 + m.at * step) / W) * 100}%` }}>{m.label}</span>)}
        <span className="is-end">now</span>
      </div>
    </div>
  );
}

function Versus({ versus }: { versus: WeekVersus }) {
  const max = Math.max(1, versus.now, versus.before);
  const diff = versus.now - versus.before;
  return (
    <div className="gr-vs">
      <div className="gr-vs-head"><span>Against the week before</span>
        <b className={`gr-pill is-${versus.change.trend}`}>{diff > 0 ? `▲ ${diff} more` : diff < 0 ? `▼ ${-diff} fewer` : 'The same'}</b></div>
      <div className="gr-vs-row"><span>{weekShort(versus.nowStart)}</span><i style={{ width: `${(versus.now / max) * 100}%` }} /><b>{versus.now}</b></div>
      <div className="gr-vs-row is-before"><span>{weekShort(versus.beforeStart)}</span><i style={{ width: `${(versus.before / max) * 100}%` }} /><b>{versus.before}</b></div>
    </div>
  );
}

const Waiting = () => <p className="gr-wait">Compared with last week once Sunday ends.</p>;

function Hero({ value, label, when, running }: { value: number; label: string; when: string; running: boolean }) {
  return (
    <>
      <p className="gr-when">{when}{running && <em> · so far</em>}</p>
      <p className="gr-hero"><b>{value}</b><span>{label}</span></p>
    </>
  );
}

export function PeopleCard({ growth, week }: { growth: GrowthReport; week: GrowthWeekId }) {
  const [picked, setPicked] = useState<number | null>(null);
  const view = peopleWeek(growth, week, longDay);
  const other = peopleWeek(growth, week === 'this' ? 'last' : 'this', longDay);
  // One scale for both weeks, so a day looks the same size wherever it is.
  const max = Math.max(1, ...[...view.days, ...other.days].map((d) => d.value ?? 0));
  const busiest = view.days.reduce((best, d, i) => ((d.value ?? -1) > (view.days[best].value ?? -1) ? i : best), 0);
  const ring = view.running ? view.days.findIndex((d) => d.isToday) : busiest;
  const shown = picked === null ? null : view.days[picked];
  const total = Math.max(1, view.signedIn + view.guests);
  return (
    <>
      <Hero value={view.total} label={view.total === 1 ? 'person opened YouDO' : 'people opened YouDO'} when={span(view.start, view.end)} running={view.running} />
      <div className="gr-split" aria-hidden><i style={{ width: `${(view.signedIn / total) * 100}%` }} /><i className="is-light" style={{ width: `${(view.guests / total) * 100}%` }} /></div>
      <div className="gr-trio">
        <div><b>{view.signedIn}</b><span><i />signed in</span></div>
        <div><b>{view.guests}</b><span><i className="is-light" />guests</span></div>
        <div><b>{view.regulars}</b><span><RotateCcw size={11} strokeWidth={2.6} aria-hidden />back 3+ days</span></div>
      </div>
      {view.versus ? <Versus versus={view.versus} /> : view.running && <Waiting />}
      {view.note && <p className="gr-note">{view.note}</p>}
      <div className="gr-sec">
        <h4>Each day <em>people that day</em></h4>
        <DayLine days={view.days} max={max} ring={ring} picked={picked} onPick={setPicked} />
        <p className="gr-pick" aria-live="polite">
          {shown && shown.value !== null
            ? `${longDay(shown.day)}: ${plural(shown.value, 'person', 'people')} · ${shown.signedIn} signed in, ${plural(shown.guests, 'guest', 'guests')}`
            : 'Tap a day to see it.'}
        </p>
      </div>
    </>
  );
}

export function ArrivalsCard({ growth, week }: { growth: GrowthReport; week: GrowthWeekId }) {
  const [picked, setPicked] = useState<number | null>(null);
  const view = arrivalsWeek(growth, week);
  if (!view) return <p className="gr-note">No weeks to show yet.</p>;
  const tapped = picked === null ? null : growth.weeks[picked];
  const steps = [
    { value: view.signups, label: 'signed up' },
    { value: view.confirmed, label: 'confirmed' },
    { value: view.started, label: 'made a plan' },
  ];
  return (
    <>
      <Hero value={view.signups} label={view.signups === 1 ? 'new account' : 'new accounts'} when={span(view.start, view.end)} running={view.running} />
      <h4 className="gr-label">How far they got</h4>
      <div className="gr-funnel">
        {steps.map((step) => {
          const share = shareOf(step.value, view.signups);
          return (
            <div key={step.label} className="gr-fun-row">
              <div className="gr-fun-bar"><i style={{ width: `${view.signups ? Math.max(share, step.value ? 4 : 0) : 0}%` }} /><span><b>{step.value}</b>{step.label}</span></div>
              <em>{view.signups ? `${share}%` : '–'}</em>
            </div>
          );
        })}
      </div>
      {view.versus ? <Versus versus={view.versus} /> : view.running && <Waiting />}
      <div className="gr-sec">
        <h4>{growth.weeks.length} weeks <em>tap a week</em></h4>
        <WeekLine growth={growth} ring={view.index} picked={picked} onPick={setPicked} />
        <p className="gr-pick" aria-live="polite">
          {tapped
            ? `Week of ${shortDay(tapped.week)}: ${plural(tapped.signups, 'new account', 'new accounts')} · ${tapped.confirmed} confirmed${tapped.deleted ? ` · includes ${tapped.deleted} since deleted` : ''}`
            : 'Deleted accounts still count in the week they signed up.'}
        </p>
      </div>
    </>
  );
}

export type GrowthChart = 'people' | 'arrivals';

/** The Growth card: which chart, which week, and the chart itself. */
export function GrowthCard({ growth }: { growth: GrowthReport }) {
  const [chart, setChart] = useState<GrowthChart>('people');
  const [week, setWeek] = useState<GrowthWeekId>('this');
  return (
    <>
      <Segmented<GrowthChart> label="Chart" value={chart} onChange={setChart}
        options={[{ id: 'people', label: 'People using YouDO' }, { id: 'arrivals', label: 'New people' }]} />
      <div className="gr-card">
        <Segmented<GrowthWeekId> label="Week" value={week} onChange={setWeek}
          options={[{ id: 'this', label: 'This week' }, { id: 'last', label: 'Last week' }]} />
        {chart === 'people'
          ? <PeopleCard key={`p-${week}`} growth={growth} week={week} />
          : <ArrivalsCard key={`a-${week}`} growth={growth} week={week} />}
      </div>
    </>
  );
}
