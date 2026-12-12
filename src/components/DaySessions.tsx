import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { FullPath } from './DayTaskList';
import OriginChip from './OriginChip';
import type { GoalNode, Task, TaskSession } from '../types';
import { focusLabel, sessionBar, sessionDetail, type SessionDetail } from '../lib/daySessions';
import { hapticTick } from '../lib/haptics';

interface Props {
  sessions: TaskSession[];
  date: string;
  tasks: Task[];
  goals: GoalNode[];
  onJumpToGoal: (goalNodeId: string) => void;
}

/** Full stats → Sessions run: what each session was on, and one in full when tapped. */
export default function DaySessions({ sessions, date, tasks, goals, onJumpToGoal }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div>
      {[...sessions].sort((a, b) => a.startTime - b.startTime).map((session) => {
        const detail = sessionDetail(session, date, tasks.find((t) => t.id === session.taskId), goals);
        if (!detail) return null;
        const open = openId === session.id;
        const toggle = () => { hapticTick(); setOpenId(open ? null : session.id); };
        return (
          <article key={session.id} className={`cal-session ${open ? 'is-open' : ''}`} onClick={toggle}>
            <div className="cal-when">
              <span>{detail.range}{detail.pastMidnight ? ' · past midnight' : ''}</span>
              <button type="button" className="cal-arrow" aria-expanded={open} aria-label={`${open ? 'Close' : 'Open'} ${detail.title}, ${detail.range}`} onClick={(e) => { e.stopPropagation(); toggle(); }}><ChevronDown size={16} /></button>
            </div>
            {open ? <OpenSession detail={detail} onJump={() => onJumpToGoal(detail.jumpId!)} /> : <div className="cal-title"><b>{detail.title}</b><span>{focusLabel(detail.focusMs)}</span></div>}
          </article>
        );
      })}
    </div>
  );
}

function OpenSession({ detail, onJump }: { detail: SessionDetail; onJump: () => void }) {
  const chip = detail.quick ? (detail.path.length ? ['⚡ Quick', detail.path[0]] : []) : detail.path.slice(0, 2);
  const bar = sessionBar(detail.parts);
  // The last one opens below the fold: bring it into view.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.parentElement?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div ref={ref} className="cal-open">
      {chip.length > 0 && <div className="cal-chip"><OriginChip names={chip} onClick={detail.jumpId ? onJump : undefined} /></div>}
      <div className="cal-title"><b>{detail.title}</b></div>
      {!detail.quick && <FullPath path={detail.path.slice(2)} />}
      <div className="cal-bar" aria-hidden>
        {bar.parts.map((p) => <span key={p.from} className={p.paused ? 'is-pause' : ''} style={{ left: `${p.from * 100}%`, width: `${(p.to - p.from) * 100}%` }}>{p.label}</span>)}
      </div>
      <div className="cal-bar-times">{bar.times.map((t) => <span key={t.at} style={{ left: `${t.at * 100}%` }}>{t.text}</span>)}</div>
      <div className="cal-trio">
        <div><b>{focusLabel(detail.focusMs)}</b><small>{detail.pauses.length > 0 && <i aria-hidden />} Focused</small></div>
        <div><b>{detail.pausedMs > 0 ? focusLabel(detail.pausedMs) : '0m'}</b><small>{detail.pauses.length > 0 && <i className="is-pause" aria-hidden />} Paused</small></div>
        <div><b>{detail.efficiency}%</b><small>Efficiency</small></div>
      </div>
      {detail.pastMidnight && <div className="cal-part"><h4>It ran past midnight. Only this day’s part is counted here.</h4></div>}
      {detail.pauses.length > 0 && (
        <div className="cal-part">
          <h4>Paused {detail.pauses.length === 1 ? 'once' : `${detail.pauses.length} times`}</h4>
          {detail.pauses.map((p, i) => <p key={i}>{p.range} <em>{p.length}</em></p>)}
        </div>
      )}
      <div className="cal-part">
        <h4>{detail.finishedSteps.length > 0 ? 'Finished in this session' : detail.outcome}</h4>
        {detail.finishedSteps.length > 0 && <ul className="cal-steps">{detail.finishedSteps.map((step, i) => <li key={i}><span><Check size={13} strokeWidth={3} />{step}</span></li>)}</ul>}
      </div>
    </div>
  );
}
