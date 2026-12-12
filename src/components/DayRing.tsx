import { useMemo, useState, type MouseEvent } from 'react';
import { arcAt, RING, ringArcs, ringPath, ringPoint, ringTimes, shortRange } from '../lib/dayRing';
import { focusLabel, sessionDetail } from '../lib/daySessions';
import { hapticTick } from '../lib/haptics';
import type { GoalNode, Task, TaskSession } from '../types';

interface Props {
  /** The sessions that fall on the day. */
  sessions: TaskSession[];
  date: string;
  tasks: Task[];
  goals: GoalNode[];
  total: string;
  count: string;
  bar: string;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** The day as a 24-hour ring. Tap a session to read it in the middle; tap it again for the day. */
export default function DayRing({ sessions, date, tasks, goals, total, count, bar }: Props) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const arcs = useMemo(() => ringArcs(sessions, date), [sessions, date]);
  const picked = sessions.find((s) => s.id === pickedId);
  const detail = picked ? sessionDetail(picked, date, tasks.find((t) => t.id === picked.taskId), goals) : null;
  const times = useMemo(() => ringTimes(detail ? arcs.filter((a) => a.id === pickedId) : arcs), [arcs, detail, pickedId]);
  const range = detail ? shortRange(detail.range) : '';

  const tap = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const hit = arcAt(arcs, ((e.clientX - box.left) / box.width) * RING.width, ((e.clientY - box.top) / box.height) * RING.height);
    const next = hit && hit.id !== pickedId ? hit.id : null;
    if (next === pickedId) return;
    hapticTick();
    setPickedId(next);
  };

  return (
    <div className="cal-ring">
      <svg viewBox={`0 0 ${RING.width} ${RING.height}`} role="img" aria-label={`When you studied: ${arcs.map((a) => `${a.start ?? 'from the night before'} to ${a.end ?? 'past midnight'}`).join(', ')}`} onClick={tap}>
        {HOURS.map((h) => <path key={h} className="cal-ring-hour" d={ringPath((h * 60 + 2) / 1440, (h * 60 + 58) / 1440)} />)}
        {HOURS.map((h) => {
          const [x, y] = ringPoint(h / 24, RING.radius - RING.band / 2 - 10);
          return <text key={h} className={`cal-ring-num ${h % 6 === 0 ? 'is-big' : ''}`} x={x} y={y} dy="0.36em">{h % 12 || 12}</text>;
        })}
        <text className="cal-ring-num" x={RING.cx} y={RING.cy - 73} dy="0.36em">midnight</text>
        <text className="cal-ring-num" x={RING.cx} y={RING.cy + 73} dy="0.36em">noon</text>
        {arcs.map((arc) => (
          <g key={arc.id} className={detail && arc.id !== pickedId ? 'is-dim' : ''}>
            {/* The pauses reach a hair under their neighbours, so no seam shows between them. */}
            {arc.parts.filter((p) => p.paused).map((p) => <path key={p.from} className="cal-ring-pause" d={ringPath(p.from - 0.0003, p.to + 0.0003)} />)}
            {/* At least three minutes wide, or a short one can't be seen. */}
            {arc.parts.filter((p) => !p.paused).map((p) => <path key={p.from} className="cal-ring-focus" d={ringPath(p.from, arc.parts.length === 1 ? Math.max(p.to, p.from + 3 / 1440) : p.to)} />)}
          </g>
        ))}
        {/* Back to back, two sessions would read as one: the hours' own gap between them. */}
        {arcs.map((arc, i) => i > 0 && Math.abs(arc.from - arcs[i - 1].to) < 3 / 1440 && <path key={arc.id} className="cal-ring-gap" d={ringPath(arc.from - 1.7 / 1440, arc.from + 1.7 / 1440)} />)}
        {times.map((t) => {
          const [x1, y1] = ringPoint(t.share, RING.radius + RING.band / 2);
          const [x2, y2] = ringPoint(t.share, RING.radius + RING.band / 2 + 4);
          return (
            <g key={`${t.share}-${t.isStart}`}>
              <path className="cal-ring-tick" d={`M${x1} ${y1}L${x2} ${y2}`} />
              <text className={`cal-ring-time ${t.isStart ? 'is-start' : ''}`} x={t.x} y={t.y} dy="0.36em">{t.text}</text>
            </g>
          );
        })}
      </svg>
      <div className="cal-ring-mid" aria-live="polite">
        {detail ? (
          <>
            <b>{detail.title}</b>
            <strong className={range.length > 16 ? 'is-long' : 'is-range'}>{range}</strong>
            <span className="is-focus">{focusLabel(detail.focusMs)} focused{detail.pastMidnight ? ' on this day' : ''}</span>
            {detail.pausedMs >= 30_000 && <span>{focusLabel(detail.pausedMs)} paused</span>}
          </>
        ) : (
          <>
            <strong>{total}</strong>
            <span>{count}</span>
            <span>{bar}</span>
          </>
        )}
      </div>
      {arcs.some((a) => a.parts.some((p) => p.paused)) && (
        <div className="cal-ring-key" aria-hidden><span><i /> Focus</span><span><i className="is-pause" /> Pause</span></div>
      )}
    </div>
  );
}
