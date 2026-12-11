import { useEffect, useMemo, useRef, useState } from 'react';
import { TITLE_MAX, isTitleTooLong } from '../lib/titleLimit';
import TitleCounter from './TitleCounter';
import type { ReactNode, MouseEvent } from 'react';
import { BookOpen, Calendar, ChevronRight, Clock, Flag, Repeat, X } from 'lucide-react';
import type { GoalNode, Priority, ReminderRepeat, Task } from '../types';
import { todayISO, tomorrowISO } from '../store';
import { formatRemindAt, nextOccurrence } from '../lib/reminders';
import { whenSummary } from '../lib/repeatTasks';
import type { TaskEdit } from '../lib/taskEdit';
import { requestNotificationPermission } from '../lib/notifications';
import Overlay from './Overlay';
import StepListEditor, { MAX_STEPS } from './StepListEditor';

interface Props {
  open: boolean;
  onClose: () => void;
  onAdd: (task: Task) => void;
  initialDate?: string | null;
  /** Top-level goals a study quick task can belong to. */
  goals?: GoalNode[];
  /** Edit this quick task instead of adding one: the sheet opens filled in and saves with onSave. */
  editTask?: Task | null;
  onSave?: (id: string, edit: TaskEdit) => void;
}

const priorities: { value: Priority; label: string; active: string }[] = [
  { value: 'high', label: 'High', active: 'bg-error text-white border-error' },
  { value: 'medium', label: 'Medium', active: 'bg-warning text-on-accent border-warning' },
  { value: 'low', label: 'Low', active: 'bg-secondary text-on-accent border-secondary' },
];

type RepeatMode = 'once' | 'daily' | 'days';
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "28 Nov" from "2026-11-28". */
const shortDate = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
/** "28 Nov, 6:30 pm" from a datetime-local value. */
const shortDateTime = (local: string) => `${shortDate(local.slice(0, 10))}, ${formatRemindAt(local.slice(11, 16))}`;
/** Desktop browsers open a date or time picker only from its icon; open it from anywhere on the row. */
const openPicker = (e: MouseEvent<HTMLInputElement>) => {
  try { e.currentTarget.showPicker?.(); } catch { /* not allowed here: the native tap still works */ }
};

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

/** A stored ISO deadline as the picker's local "YYYY-MM-DDTHH:MM". */
const localDateTime = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const weekdayOf = (iso: string) => new Date((iso || todayISO()) + 'T12:00:00').getDay();

/** The goal a new study quick task starts on: the nearest deadline still ahead, else the first. */
function defaultGoal(goals: GoalNode[]): string {
  const today = todayISO();
  const open = goals.filter((g) => !g.completed);
  const dated = open.filter((g) => g.endDate && g.endDate >= today).sort((a, b) => (a.endDate! < b.endDate! ? -1 : 1));
  return (dated[0] ?? open[0] ?? goals[0])?.id ?? '';
}

const segClass = (on: boolean) =>
  `py-2 rounded-xl text-[12px] font-bold transition-all ${on ? 'bg-primary text-on-primary shadow-sm' : 'bg-elevated text-content-secondary hover:text-content-primary border border-subtle'}`;

export default function AddTaskSheet({ open, onClose, onAdd, initialDate, goals = [], editTask, onSave }: Props) {
  const [kind, setKind] = useState<'study' | 'general'>('study');
  const [goalId, setGoalId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [targetDate, setTargetDate] = useState('');
  const [deadline, setDeadline] = useState('');
  const [steps, setSteps] = useState<string[]>(['']);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('once');
  const [days, setDays] = useState<number[]>([]);
  const [remindAt, setRemindAt] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);
  const roots = useMemo(() => goals.filter((g) => g.kind === 'goal' || !g.kind), [goals]);

  useEffect(() => {
    if (open && editTask) {
      const t = editTask;
      const general = t.kind === 'general';
      const day = t.targetDate ?? todayISO();
      setKind(general ? 'general' : 'study');
      setGoalId(t.goalId ?? defaultGoal(roots));
      setTitle(t.title);
      setDescription(t.description ?? '');
      setPriority(t.priority ?? 'medium');
      setTargetDate(day);
      setDeadline(t.deadline ? localDateTime(t.deadline) : '');
      setSteps(t.steps.length ? [...t.steps] : ['']);
      setRepeatMode(!t.repeat ? 'once' : t.repeat.every === 'daily' ? 'daily' : 'days');
      setDays(t.repeat?.every === 'days' ? [...t.repeat.days] : [weekdayOf(day)]);
      setRemindAt(t.remindAt ?? '');
    } else if (open) {
      setKind(roots.length ? 'study' : 'general');
      setGoalId(defaultGoal(roots));
      setTitle('');
      setDescription('');
      setPriority('medium');
      setTargetDate(initialDate ?? todayISO());
      setDeadline('');
      setSteps(['']);
      setRepeatMode('once');
      setDays([weekdayOf(initialDate ?? todayISO())]);
      setRemindAt('');
      setTimeout(() => titleRef.current?.focus(), 150);
    }
  }, [open, initialDate, roots, editTask]);

  if (!open) return null;

  const general = kind === 'general';
  const repeat: ReminderRepeat | undefined = repeatMode === 'once' || (repeatMode === 'days' && days.length === 0)
    ? undefined
    : repeatMode === 'daily'
      ? { every: 'daily' }
      : { every: 'days', days: [...days].sort() };
  const customDate = targetDate !== todayISO() && targetDate !== tomorrowISO();
  // A repeating task or a reminder always has a first day.
  const start = targetDate || todayISO();
  const canAdd = Boolean(title.trim()) && !isTitleTooLong(title)
    && (repeatMode !== 'days' || days.length > 0) && (general || Boolean(goalId));

  const submit = () => {
    if (!canAdd) return;
    const cleanSteps = general ? [] : steps.map((s) => s.trim()).filter(Boolean).slice(0, MAX_STEPS);
    if (editTask) {
      onSave?.(editTask.id, {
        title: title.trim(),
        description: description.trim(),
        priority: general ? editTask.priority : priority,
        targetDate: repeat ? nextOccurrence(repeat, start) : targetDate || (general ? todayISO() : null),
        deadline: !general && !repeat && deadline ? new Date(deadline).toISOString() : null,
        steps: cleanSteps,
        repeat,
        ...(general ? { remindAt: remindAt || undefined } : { goalId }),
      });
      if (general && remindAt) void requestNotificationPermission();
      onClose();
      return;
    }
    onAdd({
      id: uid(),
      title: title.trim(),
      description: description.trim(),
      priority: general ? 'medium' : priority,
      targetDate: repeat ? nextOccurrence(repeat, start) : targetDate || (general ? todayISO() : null),
      deadline: !general && !repeat && deadline ? new Date(deadline).toISOString() : null,
      steps: cleanSteps,
      progress: 0,
      createdAt: Date.now(),
      order: Date.now(),
      ...(repeat ? { repeat } : {}),
      ...(general
        ? { kind: 'general' as const, ...(remindAt ? { remindAt } : {}) }
        : { goalId }),
    });
    // A reminder time needs notifications; Android asks once.
    if (general && remindAt) void requestNotificationPermission();
    onClose();
  };

  const toggleDay = (d: number) => setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  /** A row whose value opens a native picker (the invisible input covers it); ✕ clears a set value. */
  const pickerRow = (icon: ReactNode, name: string, value: string, input: ReactNode, clear: () => void) => (
    <div className="flex items-center gap-2.5 px-1 pt-1">
      {icon}
      <span className="text-[13px] font-semibold text-content-primary">{name}</span>
      <label className="relative ml-auto flex items-center gap-1 py-2 pl-3 text-[13px] font-semibold text-content-secondary cursor-pointer">
        {value || <span className="text-content-muted">None</span>}
        {!value && <ChevronRight size={14} className="text-content-muted" />}
        {input}
      </label>
      {value && (
        <button type="button" onClick={clear} aria-label={`Clear ${name.toLowerCase()}`}
          className="-mr-1 w-8 h-8 grid place-items-center rounded-full text-content-muted hover:text-content-primary">
          <X size={14} />
        </button>
      )}
    </div>
  );
  const kindCard = (value: 'study' | 'general', name: string, line: string, disabled = false) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => { if (!editTask) setKind(value); }}
      aria-pressed={kind === value}
      className={`flex-1 text-left rounded-xl px-3 py-2.5 border transition-colors disabled:opacity-40 ${
        kind === value ? 'border-primary bg-primary-soft' : 'border-subtle bg-elevated'
      }`}
    >
      <span className={`block text-[13px] font-bold ${kind === value ? 'text-primary' : 'text-content-primary'}`}>{name}</span>
      <span className="block text-[11px] leading-snug text-content-muted mt-0.5">{line}</span>
    </button>
  );

  return (
    <Overlay open={open} onClose={onClose} align="bottom">
      <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] min-h-0 flex flex-col gap-3.5">
        {/* Header */}
        <div className="flex flex-col items-center shrink-0 -mt-1 mb-1">
          <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mb-2" />
          <h2 className="text-[15px] font-bold text-content-primary">{editTask ? 'Edit task' : 'New Quick Task'}</h2>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col [&>*]:shrink-0 gap-3.5">
          {/* Study or General */}
          <div className="bg-surface border border-subtle rounded-2xl p-2 shadow-sm">
            <div className="flex gap-2">
              {kindCard('study', 'Study', roots.length ? 'Part of a goal. Focus counts.' : 'Make a goal first.', roots.length === 0 || (!!editTask && general))}
              {kindCard('general', 'General', 'A reminder or life task.', !!editTask && !general)}
            </div>
            {editTask && <p className="px-2 pt-1.5 pb-0.5 text-[11px] font-medium text-content-muted">Study or General stays as it was made.</p>}
          </div>

          {/* Main Info Card */}
          <div className="bg-surface border border-subtle rounded-2xl overflow-hidden shadow-sm">
            <div className="relative">
            <input
              ref={titleRef}
              value={title}
              maxLength={Math.max(TITLE_MAX, title.length)}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              placeholder={general ? 'e.g. Pay hostel fees' : 'e.g. Polity · 30 PYQs'}
              className="w-full h-12 px-3.5 bg-transparent text-[14px] font-semibold text-content-primary placeholder:text-content-muted outline-none border-b border-subtle pr-14"
            />
            <TitleCounter value={title} className="absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Details (optional). Keep the name short and put the rest here…"
              rows={2}
              className="w-full bg-transparent px-3.5 py-2.5 text-[13px] font-medium text-content-primary placeholder:text-content-muted outline-none resize-none"
            />
          </div>

          {!general && (
            <div className="bg-surface border border-subtle rounded-2xl p-3 shadow-sm flex flex-col gap-2">
              <div className="flex justify-between px-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-content-muted">Goal</label>
                <span className="text-[10px] font-semibold text-content-muted">required</span>
              </div>
              <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Goal">
                {roots.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    role="radio"
                    aria-checked={goalId === g.id}
                    onClick={() => setGoalId(g.id)}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-[13px] font-semibold border transition-colors ${
                      goalId === g.id ? 'border-primary bg-primary-soft text-content-primary' : 'border-subtle bg-elevated text-content-secondary'
                    }`}
                  >
                    <span className={`w-4 h-4 rounded-full border-2 shrink-0 ${goalId === g.id ? 'border-primary bg-primary shadow-[inset_0_0_0_2px_var(--bg-elevated)]' : 'border-content-muted'}`} />
                    <span className="truncate">{g.title}</span>
                  </button>
                ))}
              </div>
              <p className="px-1 flex gap-1.5 text-[11.5px] leading-snug text-content-secondary">
                <BookOpen size={13} className="shrink-0 mt-px text-primary" />
                <span>Focus on it counts as study and shows on the goal as <b className="text-primary font-semibold">Extra focus</b>. The goal’s % stays the same.</span>
              </p>
            </div>
          )}

          {/* Priority Card */}
          {!general && (
          <div className="bg-surface border border-subtle rounded-2xl p-3 shadow-sm flex flex-col gap-2">
            <label className="px-1 text-[10px] font-bold uppercase tracking-wider text-content-muted">Priority</label>
            <div className="bg-elevated p-1 rounded-xl border border-subtle grid grid-cols-3 gap-1">
              {priorities.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setPriority(p.value)}
                  className={`py-1.5 rounded-lg text-[12px] font-bold transition-all ${
                    priority === p.value
                      ? `${p.active} shadow-sm`
                      : 'text-content-secondary hover:text-content-primary'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          )}

          {/* When: the day, whether it repeats, and a time or deadline, said in words at the top. */}
          <div className="bg-surface border border-subtle rounded-2xl p-3 shadow-sm">
            <div className="flex items-baseline justify-between gap-3 px-1 pb-2">
              <label className="text-[10px] font-bold uppercase tracking-wider text-content-muted">When</label>
              <span className="min-w-0 truncate text-[11.5px] font-semibold text-primary" aria-live="polite">
                {whenSummary(start, todayISO(), repeat, general ? remindAt : undefined)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" onClick={() => setTargetDate(todayISO())} className={segClass(targetDate === todayISO())}>
                Today
              </button>
              <button type="button" onClick={() => setTargetDate(tomorrowISO())} className={segClass(targetDate === tomorrowISO())}>
                Tomorrow
              </button>
              <label className={`${segClass(customDate)} relative flex items-center justify-center gap-1.5 cursor-pointer`}>
                <Calendar size={13} />
                {customDate && targetDate ? shortDate(targetDate) : 'Date'}
                <input
                  type="date"
                  value={customDate ? targetDate : ''}
                  min={todayISO()}
                  onChange={(e) => e.target.value && setTargetDate(e.target.value)}
                  onClick={openPicker}
                  aria-label="Pick a date"
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
              </label>
            </div>

            <div className="mt-3 border-t border-subtle" />
            <div className="flex items-center gap-2.5 px-1 pt-2.5">
              <Repeat size={15} className="shrink-0 text-primary" />
              <span className="text-[13px] font-semibold text-content-primary">Repeat</span>
              <div className="ml-auto bg-elevated p-1 rounded-xl border border-subtle flex gap-0.5" role="radiogroup" aria-label="Repeat">
                {(['once', 'daily', 'days'] as RepeatMode[]).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={repeatMode === m} onClick={() => setRepeatMode(m)}
                    className={`px-3 py-1.5 rounded-lg text-[12px] font-bold transition-all ${repeatMode === m ? 'bg-primary text-on-primary shadow-sm' : 'text-content-secondary hover:text-content-primary'}`}>
                    {m === 'once' ? 'Off' : m === 'daily' ? 'Daily' : 'Days'}
                  </button>
                ))}
              </div>
            </div>
            {repeatMode === 'days' && (
              <div className="flex justify-between gap-1 px-1 pt-2.5" role="group" aria-label="Days">
                {WEEK_ORDER.map((d) => (
                  <button key={d} type="button" aria-pressed={days.includes(d)} aria-label={DAY_NAMES[d]} onClick={() => toggleDay(d)}
                    className={`w-9 h-9 rounded-full text-[12px] font-bold transition-colors ${days.includes(d) ? 'bg-primary text-on-primary' : 'bg-elevated text-content-secondary border border-subtle'}`}>
                    {DAY_NAMES[d][0]}
                  </button>
                ))}
              </div>
            )}

            {general ? (
              <>
                <div className="mt-2.5 border-t border-subtle" />
                {pickerRow(<Clock size={15} className="shrink-0 text-primary" />, 'Remind me', formatRemindAt(remindAt),
                  <input type="time" value={remindAt} onChange={(e) => setRemindAt(e.target.value)} onClick={openPicker}
                    aria-label="Reminder time" className="absolute inset-0 opacity-0 cursor-pointer" />,
                  () => setRemindAt(''))}
              </>
            ) : !repeat && (
              <>
                <div className="mt-2.5 border-t border-subtle" />
                {pickerRow(<Flag size={15} className="shrink-0 text-primary" />, 'Hard deadline', deadline ? shortDateTime(deadline) : '',
                  <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} onClick={openPicker}
                    aria-label="Hard deadline" className="absolute inset-0 opacity-0 cursor-pointer" />,
                  () => setDeadline(''))}
              </>
            )}

            {(general || repeat) && (
              <p className="px-1 pt-2 text-[11.5px] leading-snug text-content-secondary">
                {general
                  ? <>Shows under <b className="text-primary font-semibold">Reminders</b> on Today. Tick it when done. Never counts as study.</>
                  : <>A <b className="text-primary font-semibold">fresh card</b> each day, with its own focus and tick. A missed day stays missed.</>}
              </p>
            )}
          </div>

          {/* Steps */}
          {!general && (
          <div className="bg-surface border border-subtle rounded-2xl p-3 shadow-sm">
            <StepListEditor label="Sub-steps" steps={steps} onChange={setSteps} />
          </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col gap-2 mt-2 shrink-0">
          <button
            onClick={submit}
            disabled={!canAdd}
            className="w-full h-12 rounded-2xl text-[13px] font-bold bg-primary text-on-primary disabled:opacity-40 transition-opacity flex items-center justify-center shadow-sm"
          >
            {editTask ? 'Save changes' : general ? 'Add Reminder' : 'Add Task'}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
