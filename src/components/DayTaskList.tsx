import { useState } from 'react';
import { CalendarCheck2, CalendarClock, Check, ChevronDown, CircleSlash, Timer, TimerOff, X } from 'lucide-react';
import OriginChip from './OriginChip';
import type { GoalNode, Task, TaskSession } from '../types';
import { dayTaskInfo, type DayTaskFact, type DayTaskInfo } from '../lib/dayTasks';
import { findGoal, pathTitles, taskStepStates } from '../lib/goalTree';
import { hapticTick } from '../lib/haptics';

const ICONS: Record<DayTaskFact['icon'], typeof Check> = { day: CalendarCheck2, late: CalendarClock, 'no-timer': TimerOff, focus: Timer, missed: CircleSlash };

/** The whole path, as many lines as it needs. */
export function FullPath({ path }: { path: string[] }) {
  if (path.length === 0) return null;
  return <div className="cal-path">{path.map((name, i) => <span key={i}>{name}{i < path.length - 1 && <>{' '}<i>/</i> </>}</span>)}</div>;
}

/** The path on one line: a long one is cut in the middle, so the last layer still shows. */
function ShortPath({ path }: { path: string[] }) {
  const start = path.slice(0, -1);
  return (
    <div className="cal-short">
      {start.length > 0 && <span>{start.map((name, i) => <span key={i}>{i > 0 && <i> / </i>}{name}</span>)}</span>}
      <span>{start.length > 0 && <i> / </i>}{path[path.length - 1]}</span>
    </div>
  );
}

interface Row {
  task: Task;
  info: DayTaskInfo;
  /** The goal and the next layer: the chip that jumps to Goals. */
  chip: string[];
  /** The deeper layers, under the title. */
  path: string[];
  jumpId: string | null;
}

function buildRow(task: Task, date: string, today: string, goals: GoalNode[], rows: TaskSession[]): Row | null {
  const node = task.goalNodeId ? findGoal(goals, task.goalNodeId) : null;
  const info = dayTaskInfo(task, date, today, rows, taskStepStates(task, node, today));
  if (!info) return null;
  const id = task.goalNodeId ?? task.goalId;
  let titles: string[] = [];
  if (id) for (const root of goals) if ((titles = pathTitles(root, id)).length) break;
  if (!task.goalNodeId) return { task, info, chip: titles.length ? ['⚡ Quick', titles[0]] : [], path: [], jumpId: titles.length ? id! : null };
  const place = titles.slice(0, -1);
  return { task, info, chip: place.slice(0, 2), path: place.slice(2), jumpId: titles.length ? id! : null };
}

interface Props {
  tasks: Task[];
  date: string;
  today: string;
  goals: GoalNode[];
  sessionHistory: Record<string, TaskSession[]>;
  onJumpToGoal: (goalNodeId: string | null | undefined) => void;
}

/** The day's tasks: what is missed or still to do, then what is done. A tap opens one. */
export default function DayTaskList({ tasks, date, today, goals, sessionHistory, onJumpToGoal }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = tasks.map((task) => buildRow(task, date, today, goals, sessionHistory[task.id] ?? [])).filter((row): row is Row => row !== null);
  const missed = rows.filter((row) => row.info.state === 'missed');
  const open = rows.filter((row) => row.info.state === 'open');
  const done = rows.filter((row) => row.info.state === 'done');
  if (rows.length === 0) return <p className="cal-none">No tasks planned for this date.</p>;
  return (
    <>
      {[[...missed, ...open], done].filter((group) => group.length > 0).map((group) => (
        <div key={group === done ? 'done' : 'rest'} className="cal-list">
          {group.map((row) => (
            <TaskRow key={row.task.id} row={row} open={openId === row.task.id} onToggle={() => { hapticTick(); setOpenId((id) => (id === row.task.id ? null : row.task.id)); }} onJump={() => onJumpToGoal(row.jumpId)} />
          ))}
        </div>
      ))}
    </>
  );
}

function TaskRow({ row, open, onToggle, onJump }: { row: Row; open: boolean; onToggle: () => void; onJump: () => void }) {
  const { task, info, chip, path } = row;
  // With no deeper path the line says how it was done instead; "Late" beside it would say it twice.
  const note = path.length === 0 && info.facts[0].icon === 'late' ? '' : info.note;
  return (
    <article className={`cal-task ${open ? 'is-open' : ''}`} onClick={onToggle}>
      <span className={`cal-mark is-${info.state}`} aria-hidden>
        {info.state === 'done' ? <Check size={14} strokeWidth={3} /> : info.state === 'missed' ? <X size={12} strokeWidth={3} /> : null}
      </span>
      <div className="cal-main">
        <div className="cal-where">
          {chip.length > 0 ? <OriginChip names={chip} onClick={row.jumpId ? onJump : undefined} /> : <span className="cal-plain">Quick task</span>}
          <button type="button" className="cal-arrow" aria-expanded={open} aria-label={`${open ? 'Close' : 'Open'} ${task.title}`} onClick={(e) => { e.stopPropagation(); onToggle(); }}><ChevronDown size={16} /></button>
        </div>
        <div className="cal-title"><b>{task.title}</b>{info.value && <span className={`is-${info.valueTone}`}>{info.value}</span>}</div>
        {open ? (
          <>
            <FullPath path={path} />
            <div className="cal-details">
              {info.facts.map((fact) => { const Icon = ICONS[fact.icon]; return <p key={fact.text}><Icon size={13} /> {fact.text}</p>; })}
              {task.description && <p className="cal-about">{task.description}</p>}
              {info.steps.length > 0 && (
                <ul className="cal-steps">
                  {info.steps.map((step, i) => (
                    <li key={i}><span>{step.done ? <Check size={13} strokeWidth={3} /> : <i />}{step.label}</span>{step.withoutTimer && <em>without the timer</em>}</li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : (
          <div className="cal-under">{path.length > 0 ? <ShortPath path={path} /> : <div className="cal-short"><span>{info.facts[0].text}</span></div>}{note && <em>{note}</em>}</div>
        )}
      </div>
    </article>
  );
}
