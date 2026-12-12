/** Calendar's day as a 24-hour ring: midnight at the top, noon at the bottom. */
import type { TaskSession } from '../types';
import { nextLocalMidnight } from './dates';
import { sessionParts, shortClock } from './daySessions';

/** The drawing's own size; the screen scales it. */
export const RING = { width: 346, height: 290, cx: 173, cy: 146, radius: 108, band: 24 } as const;

export interface RingPart {
  /** Shares of the day, 0 at midnight to 1 at the next. */
  from: number;
  to: number;
  paused: boolean;
}

export interface RingArc {
  id: string;
  from: number;
  to: number;
  parts: RingPart[];
  /** "7:00"; null when it began the day before, or ran on into the next. */
  start: string | null;
  end: string | null;
}

/** Each session on the clock, cut at midnight, earliest first. */
export function ringArcs(sessions: TaskSession[], date: string): RingArc[] {
  const midnight = new Date(date + 'T00:00:00').getTime();
  const next = nextLocalMidnight(midnight);
  // By the clock's own hours, so the ring still reads right on a day the clocks change.
  const share = (ms: number) => {
    if (ms <= midnight) return 0;
    if (ms >= next) return 1;
    const d = new Date(ms);
    return (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86_400;
  };
  return sessions
    .filter((s) => s.endTime > midnight && s.startTime < next && s.endTime > s.startTime)
    .sort((a, b) => a.startTime - b.startTime)
    .map((s) => {
      const parts = sessionParts(s, Math.max(s.startTime, midnight), Math.min(s.endTime, next))
        .map((p) => ({ from: share(p.startMs), to: share(p.endMs), paused: p.paused }))
        .filter((p) => p.to > p.from);
      return {
        id: s.id, from: share(s.startTime), to: share(s.endTime), parts,
        start: s.startTime >= midnight ? shortClock(s.startTime) : null,
        end: s.endTime <= next ? shortClock(s.endTime) : null,
      };
    })
    .filter((arc) => arc.parts.length > 0);
}

/** A point on the drawing: how far through the day, and how far from the middle. */
export function ringPoint(share: number, radius: number): [number, number] {
  const angle = share * 2 * Math.PI;
  return [RING.cx + Math.sin(angle) * radius, RING.cy - Math.cos(angle) * radius];
}

/** An SVG path along the band. A full day stops just short, or it would draw nothing. */
export function ringPath(from: number, to: number, radius: number = RING.radius): string {
  const end = Math.min(to, from + 0.9999);
  const [x1, y1] = ringPoint(from, radius);
  const [x2, y2] = ringPoint(end, radius);
  const n = (v: number) => v.toFixed(2);
  return `M${n(x1)} ${n(y1)}A${radius} ${radius} 0 ${end - from > 0.5 ? 1 : 0} 1 ${n(x2)} ${n(y2)}`;
}

export interface RingTime {
  text: string;
  share: number;
  isStart: boolean;
  /** Middle of the text. */
  x: number;
  y: number;
}

/** Start and finish times round the outside; where two would touch, the longer session keeps its own. */
export function ringTimes(arcs: RingArc[]): RingTime[] {
  const outer = RING.radius + RING.band / 2;
  const boxes: { x: number; y: number; w: number }[] = [];
  const times: RingTime[] = [];
  for (const arc of [...arcs].sort((a, b) => (b.to - b.from) - (a.to - a.from))) {
    for (const [text, share, isStart] of [[arc.start, arc.from, true], [arc.end, arc.to, false]] as const) {
      if (!text) continue;
      const w = text.length * 6.1;
      const angle = share * 2 * Math.PI;
      // Far enough out that the text never touches the band, whichever side it is on.
      const [x, y] = ringPoint(share, outer + 7 + (Math.abs(Math.sin(angle)) * w) / 2 + Math.abs(Math.cos(angle)) * 4);
      if (boxes.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 + 5 && Math.abs(b.y - y) < 12)) continue;
      boxes.push({ x, y, w });
      times.push({ text, share, isStart, x, y });
    }
  }
  return times;
}

const REACH = 20 / 1440;

/** The session at a tapped point, or the nearest within 20 minutes: some are a sliver. */
export function arcAt(arcs: RingArc[], x: number, y: number): RingArc | null {
  const dx = x - RING.cx;
  const dy = y - RING.cy;
  const distance = Math.hypot(dx, dy);
  // The band, a little inside it, and the times around it.
  if (distance < RING.radius - 28 || distance > RING.radius + 52) return null;
  const share = ((Math.atan2(dx, -dy) / (2 * Math.PI)) + 1) % 1;
  let best: RingArc | null = null;
  let bestGap = REACH;
  for (const arc of arcs) {
    const gap = share >= arc.from && share <= arc.to ? 0 : Math.min(...[arc.from, arc.to].map((edge) => { const d = Math.abs(edge - share); return Math.min(d, 1 - d); }));
    if (gap < bestGap || (gap === 0 && bestGap === 0)) { best = arc; bestGap = gap; }
  }
  return best;
}

/** "8:00 – 8:42 pm", "10:30 am – 12:40 pm": the half of the day said once when it is the same. */
export function shortRange(range: string): string {
  const [start, end] = range.replace(/\s?AM/g, ' am').replace(/\s?PM/g, ' pm').split(' – ');
  return end && start.slice(-2) === end.slice(-2) ? `${start.slice(0, -3)} – ${end}` : range.replace(/\s?AM/g, ' am').replace(/\s?PM/g, ' pm');
}
