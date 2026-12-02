import { useState } from 'react';
import { barLabel, type BarPeriod } from '../lib/barHistory';
import './barHistory.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

/** The shade of a period: grey for "any focus", then the accent, brighter for higher bars. */
function shade(hours: number | null, max: number): string {
  if (hours === null) return 'var(--text-muted)';
  const t = max > 0 ? 0.45 + 0.55 * (hours / max) : 1;
  return `color-mix(in srgb, var(--primary) ${Math.round(t * 100)}%, var(--bg-elevated))`;
}

/**
 * The daily bar over time: a strip (each period as wide as its days) and the
 * list. Settings shows it newest first with the current bar marked Now; a
 * finished exam goal shows its own dates oldest first.
 */
export default function BarHistoryList({ periods, today, newestFirst = false, limit }: { periods: BarPeriod[]; today?: string; newestFirst?: boolean; limit?: number }) {
  const [all, setAll] = useState(false);
  if (!periods.length) return null;
  const max = Math.max(0, ...periods.map((p) => p.hours ?? 0));
  const ordered = newestFirst ? [...periods].reverse() : periods;
  const rows = limit && !all ? ordered.slice(0, limit) : ordered;
  return (
    <div className="bh">
      {periods.length > 1 && (
        <div className="bh-strip" aria-hidden>
          {periods.map((p) => <i key={p.from} style={{ flex: p.days, background: shade(p.hours, max) }} />)}
        </div>
      )}
      {rows.map((p) => {
        const isNow = Boolean(today && p.to >= today);
        const when = isNow && newestFirst
          ? `Since ${day(p.from)}`
          : p.hours === null && newestFirst ? `Before ${day(shiftDay(p.to))}` : `${day(p.from)} – ${day(p.to)}`;
        return (
          <div key={p.from} className="bh-row">
            <span className="bh-dot" style={{ background: shade(p.hours, max) }} aria-hidden />
            <span className="bh-when">
              {when}
              {!(p.hours === null && newestFirst) && <small>{p.days === 1 && isNow ? 'today' : `${p.days} ${p.days === 1 ? 'day' : 'days'}`}</small>}
              {isNow && newestFirst && <em>Now</em>}
            </span>
            <b>{barLabel(p.hours)}</b>
          </div>
        );
      })}
      {limit && ordered.length > limit && (
        <button type="button" className="bh-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `See all ${ordered.length}`}</button>
      )}
    </div>
  );
}

/** The day after an ISO date (for "Before 20 Sep", the first bar's day). */
function shiftDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const next = new Date(y, m - 1, d + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
}
