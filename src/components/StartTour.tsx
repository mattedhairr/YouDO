import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight, Award, CalendarDays, Check, Flame, GraduationCap, Layers, Moon, Play, Sparkles, Sunrise, Sunset, Target, Trophy, Users, X, type LucideIcon,
} from 'lucide-react';
import type { GoalNode, Task, View } from '../types';
import { buildStarterGoal, firstEndpoint, STARTER_CHOICES, starterTitle, type StarterExam } from '../lib/starterGoals';
import { daysBetweenLocalISO, shiftLocalISO, todayISO } from '../lib/dates';
import { hapticSuccess, hapticTick } from '../lib/haptics';
import { ambientTipSeen } from '../lib/ambient';
import TourSky from './TourSky';
import './startTour.css';

type Step = 'welcome' | 'pick' | 'goals' | 'today' | 'focus' | 'road' | 'done';
// 'focus' has no card of its own: the session's own ambient-clock tip speaks, and the road follows it.
const STEP_NUMBER: Record<Step, number> = { welcome: 1, pick: 2, goals: 3, today: 4, focus: 4, road: 5, done: 6 };
const STEPS = 6;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "7 Feb 2027" (or "7 Feb" without the year). */
function shortDate(iso: string, year = true): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ''}`;
}

/**
 * The first minutes, shown once on a fresh install instead of the guide:
 * a welcome under the user's own sky, the exam and its date (a real starter
 * goal is made, an exam goal when the date is known), its first chapter planned
 * for today, a real focus session (its own ambient-clock tip shows), the road
 * to exam day, and a recap. One tap per step; Skip ends it anywhere and keeps
 * whatever was made. The full guide stays behind the YouDO logo.
 */
export default function StartTour({ name, desk = false, tasks, sessionTaskId, onAddGoal, onPlanToday, onNavigate, onStartSession, onFinish }: {
  /** The first name typed at Create account, if any. */
  name?: string | null;
  /** The computer layout: the full-screen steps use the whole window, over the landscape. */
  desk?: boolean;
  tasks: Task[];
  /** The task of the session running now, if any: starting one from its own sheet counts as the Today step. */
  sessionTaskId?: string;
  onAddGoal: (goal: GoalNode) => void;
  onPlanToday: (nodeId: string) => void;
  onNavigate: (view: View) => void;
  onStartSession: (taskId: string) => void;
  onFinish: () => void;
}) {
  const [step, setStep] = useState<Step>('welcome');
  const [exam, setExam] = useState<StarterExam | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [examDate, setExamDate] = useState('');
  const [undecided, setUndecided] = useState(false);
  const [goal, setGoal] = useState<GoalNode | null>(null);
  const [done, setDone] = useState({ planned: false, focused: false });
  const card = useRef<HTMLDivElement>(null);
  // The sample plan shown beside the choices on a computer (made again for real by Make my plan).
  const sample = useMemo(() => (desk && exam ? buildStarterGoal(exam, customTitle) : null), [desk, exam, customTitle]);
  const chapter = goal ? firstEndpoint(goal) : null;
  const today = todayISO();
  const plannedTask = chapter ? tasks.find((task) => task.goalNodeId === chapter.id && task.targetDate === today) : undefined;
  const goalDate = goal?.endDate ?? '';
  const daysLeft = goalDate ? daysBetweenLocalISO(today, goalDate) : null;

  const sheetOpen = useSheetOpen();
  useEffect(() => { if (!sheetOpen) card.current?.focus(); }, [step, sheetOpen]);
  // A session started any other way (the card's own sheet) does the Today step.
  useEffect(() => {
    if (step !== 'today' || !sessionTaskId) return;
    setDone((value) => ({ ...value, focused: true }));
    setStep('focus');
  }, [step, sessionTaskId]);
  // Ring what the tip is about: the new goal on Goals, the planned card on Today.
  useEffect(() => {
    if (sheetOpen) return undefined;
    const selector = step === 'goals' && goal ? `#goal-node-${CSS.escape(goal.id)}`
      : step === 'today' && plannedTask ? `[data-task-id="${CSS.escape(plannedTask.id)}"]` : null;
    if (!selector) return undefined;
    let target: HTMLElement | null = null;
    let tries = 0;
    // The tab is still drawing when the step begins. An attribute, not a class: React redraws the row's classes.
    const timer = window.setInterval(() => {
      tries += 1;
      target = document.querySelector<HTMLElement>(selector);
      if (target) target.dataset.tourTarget = '';
      if (target || tries > 20) window.clearInterval(timer);
    }, 150);
    return () => { window.clearInterval(timer); if (target) delete target.dataset.tourTarget; };
  }, [step, goal, plannedTask, sheetOpen]);
  // The road waits until the first session's ambient-clock tip is closed.
  useEffect(() => {
    if (step !== 'focus') return undefined;
    const check = () => { if (ambientTipSeen()) setStep('road'); };
    check();
    const timer = window.setInterval(check, 400);
    return () => window.clearInterval(timer);
  }, [step]);

  const choose = () => {
    if (!exam) return;
    const next = buildStarterGoal(exam, customTitle, Date.now(), undecided ? undefined : examDate || undefined);
    onAddGoal(next);
    setGoal(next);
    hapticSuccess();
    onNavigate('goals');
    setStep('goals');
  };

  const plan = () => {
    if (!chapter) return;
    onPlanToday(chapter.id);
    setDone((value) => ({ ...value, planned: true }));
    hapticTick();
    onNavigate('tasks');
    setStep('today');
  };

  const focus = () => {
    if (!plannedTask) { setStep('road'); return; }
    onStartSession(plannedTask.id);
    setDone((value) => ({ ...value, focused: true }));
    setStep('focus');
  };

  if (step === 'welcome') {
    return (
      <Screen label="Welcome to YouDO" className="is-welcome" desk={desk}>
        <TourSky className="start-tour-hero" cycle wide={desk}>
          <button type="button" className="start-tour-hero-skip" onClick={onFinish}>Skip</button>
        </TourSky>
        <div ref={card} tabIndex={-1} className="start-tour-body start-tour-welcome">
          <p className="start-tour-wordmark">You<span>DO</span></p>
          <h1 id="start-tour-title">Plan it. <br />Focus. <br /><em>Make it.</em></h1>
          <p className="start-tour-lead">Your whole syllabus as one plan, a timer that lights up your sky, and YouDO beside you from exam day to your result.</p>
          <div className="start-tour-chips" aria-hidden>
            <span><Layers size={13} />One plan</span><span><Sparkles size={13} />Focus stars</span>
            <span><GraduationCap size={13} />Exam day</span><span><Trophy size={13} />Results</span>
          </div>
          <button type="button" className="start-tour-primary" onClick={() => { hapticTick(); setStep('pick'); }}>
            {name ? `Let’s set you up, ${name}` : 'Let’s set you up'} <ArrowRight size={17} />
          </button>
          <p className="start-tour-foot">Takes about a minute</p>
        </div>
      </Screen>
    );
  }

  if (step === 'pick') {
    const title = exam ? starterTitle(exam, customTitle) : '';
    const tomorrow = shiftLocalISO(today, 1);
    const previewDays = examDate && !undecided ? daysBetweenLocalISO(today, examDate) : null;
    return (
      <Screen label="What are you preparing for?" className="is-pick" desk={desk} sky>
        <div ref={card} tabIndex={-1} className="start-tour-body start-tour-pick">
          <Progress step={step} />
          <h1 id="start-tour-title">What are you preparing for?</h1>
          <p className="start-tour-lead">We’ll start you with a sample plan: the usual subjects and chapters, not your exact syllabus. You make it yours.</p>
          <div className="start-tour-exams">
            {STARTER_CHOICES.map((choice) => (
              <button key={choice.exam} type="button" aria-pressed={exam === choice.exam} onClick={() => setExam(choice.exam)}>
                <strong>{choice.label}</strong><span>{choice.subjects}</span>
              </button>
            ))}
            <button type="button" className="is-wide" aria-pressed={exam === 'Other'} onClick={() => setExam('Other')}>
              <strong>Something else</strong><span>Name your goal</span>
            </button>
          </div>
          {exam === 'Other' && (
            <input className="start-tour-input" value={customTitle} onChange={(event) => setCustomTitle(event.target.value)}
              placeholder="e.g. SSC CGL 2027" maxLength={80} aria-label="Your goal" autoFocus />
          )}
          <div className="start-tour-when">
            <p>When is your exam?</p>
            <div>
              <label className={`start-tour-date ${examDate && !undecided ? 'is-on' : ''}`}>
                <CalendarDays size={15} aria-hidden />
                <span>{examDate && !undecided ? shortDate(examDate) : 'Pick the date'}</span>
                <input type="date" min={tomorrow} value={examDate} aria-label="Exam date"
                  onClick={(event) => { try { event.currentTarget.showPicker?.(); } catch { /* the browser opens it itself */ } }}
                  onChange={(event) => { setExamDate(event.target.value); setUndecided(false); }} />
              </label>
              <button type="button" aria-pressed={undecided} className={undecided ? 'is-on' : ''}
                onClick={() => { setUndecided((value) => !value); }}>Not decided</button>
            </div>
          </div>
          {exam && !desk && (
            <TourSky className="start-tour-preview">
              <span className="start-tour-preview-tag">Your header</span>
              {previewDays !== null ? (
                <span className="start-tour-count"><b>{previewDays}</b><small>{previewDays === 1 ? 'day' : 'days'} to {title}</small></span>
              ) : (
                <span className="start-tour-count is-quiet"><small>{undecided ? 'Set the date later on your goal' : 'Pick a date to count down'}</small></span>
              )}
            </TourSky>
          )}
          <button type="button" className="start-tour-primary" disabled={!exam} onClick={choose}>Make my plan <ArrowRight size={17} /></button>
          <button type="button" className="start-tour-skip" onClick={onFinish}>Skip, I’ll explore myself</button>
        </div>
        {desk && sample && (
          <div className="start-tour-side">
            <p className="start-tour-side-count">
              {previewDays !== null ? <><b>{previewDays}</b><small>{previewDays === 1 ? 'day' : 'days'} to {title}</small></>
                : <span>{undecided ? 'Set the date later on your goal' : 'Pick a date to count down'}</span>}
            </p>
            <div className="start-tour-sample">
              <h2>{sample.title}<span>your sample plan</span></h2>
              <div>
                {sample.children.map((subject) => (
                  <section key={subject.id}>
                    <h3>{subject.title}</h3>
                    {subject.children.map((item) => <p key={item.id}>{item.title}</p>)}
                  </section>
                ))}
              </div>
            </div>
          </div>
        )}
      </Screen>
    );
  }

  if (step === 'focus') return null;

  if (step === 'road') {
    const examTitle = goal?.title ?? 'your exam';
    return (
      <Screen label="The road to exam day" className="is-road" desk={desk} sky>
        <div ref={card} tabIndex={-1} className="start-tour-body start-tour-road">
          <Progress step={step} />
          <h1 id="start-tour-title">The road to {goalDate ? <em>{shortDate(goalDate, false)}</em> : <em>exam day</em>}</h1>
          <p className="start-tour-lead">
            {goalDate ? 'YouDO stays with you through exam day and the result. Nothing to set up.'
              : `Set the exam date on ${examTitle} any time (the pencil on the goal), and YouDO stays with you through it.`}
          </p>
          <ol className="start-tour-timeline">
            <RoadStop icon={Moon} title="The evening before" when={goalDate ? shortDate(shiftLocalISO(goalDate, -1), false) : undefined}>
              Your hours, the days you studied and your best streak, and a calm reminder.
            </RoadStop>
            <RoadStop icon={Sunrise} title="Exam morning" when={goalDate ? shortDate(goalDate, false) : undefined}>
              “All the best.” The countdown rests that day.
            </RoadStop>
            <RoadStop icon={Sunset} title="That evening" when={desk && goalDate ? shortDate(goalDate, false) : undefined}>How did it go? One tap.</RoadStop>
            <RoadStop icon={Award} title="Result day" when={desk ? 'When it’s out' : undefined} tag="Your journey poster">I made it, or Not this time, with what your hours say.</RoadStop>
            <RoadStop icon={Trophy} title="Share your story" when={desk ? 'After that' : undefined}>Your plan can help the next aspirant, in Hub → Success stories.</RoadStop>
          </ol>
          <button type="button" className="start-tour-primary" onClick={() => { hapticTick(); setStep('done'); }}>Got it</button>
        </div>
      </Screen>
    );
  }

  if (step === 'done') {
    return (
      <Screen label="You’re set up" className="is-done" desk={desk} sky>
        <div ref={card} tabIndex={-1} className="start-tour-body start-tour-done">
          <Progress step={step} />
          <span className="start-tour-seal" aria-hidden><Check size={34} strokeWidth={3} /></span>
          <h1 id="start-tour-title">{name ? `You’re set up, ${name}` : 'You’re set up'}</h1>
          <p className="start-tour-lead">{done.focused ? 'Keep going: your first star lights up in a few minutes.' : 'Your plan is ready when you are.'}</p>
          <ul className="start-tour-list">
            <Done ok title={goal ? `Made a sample plan for ${goal.title}` : 'Made a sample plan'}
              text={daysLeft !== null ? `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} to go` : undefined} />
            <Done ok={done.planned} title={done.planned && chapter ? `Planned ${chapter.title} today` : 'Put the first piece on today'} />
            <Done ok={done.focused} title={done.focused ? 'Started your first session' : 'Start a focus session'} />
          </ul>
          <ul className="start-tour-list start-tour-map" aria-label="Where things are">
            {MAP.map(({ icon: Icon, tab, text }) => (
              <li key={tab}><i aria-hidden><Icon size={15} /></i><span><b>{tab}</b><small>{desk && tab === 'Today' ? 'today’s cards, with Backlog under it' : text}</small></span></li>
            ))}
          </ul>
          <button type="button" className="start-tour-primary" onClick={() => { hapticSuccess(); onFinish(); }}>Start studying</button>
          <p className="start-tour-foot">The full guide is behind the YouDO logo</p>
        </div>
      </Screen>
    );
  }

  const tips: Record<'goals' | 'today', { where: string; title: string; points: Point[]; action: string; onAction: () => void; waiting: string }> = {
    goals: {
      where: 'Goals',
      title: 'A sample plan to make your own',
      points: [
        { icon: Layers, text: 'Only a template: subjects → chapters → steps. Rename, add, delete, or long-press to move anything to fit your syllabus.' },
        { icon: CalendarDays, text: 'Plan a chapter for a day and it lands on Today.' },
      ],
      action: chapter ? `Plan ${chapter.title} for today` : 'Next',
      onAction: chapter ? plan : () => setStep('road'),
      waiting: 'Close this to carry on with the tour',
    },
    today: {
      where: 'Today',
      title: 'Today is only today’s work',
      points: [
        { icon: Play, text: 'Start a focus session. It keeps time with the screen off.' },
        { icon: Sparkles, text: 'Every focused minute lights a star up there. Reach your daily bar and they join into a constellation.' },
        { icon: Flame, text: 'Reach the bar each day to grow your streak.' },
      ],
      action: 'Start focus session',
      onAction: focus,
      waiting: 'Tap Start focus session below',
    },
  };
  const tip = tips[step];

  // A sheet is open (a card's details, say): step aside so its own buttons stay free.
  if (sheetOpen) {
    return (
      <div className="start-tour-coach" role="status">
        {STEP_NUMBER[step]} of {STEPS} · <b>{tip.waiting}</b>
      </div>
    );
  }

  return (
    <div ref={card} tabIndex={-1} className="start-tour-tip" role="dialog" aria-labelledby="start-tour-tip-title" aria-live="polite">
      <div className="start-tour-tip-head">
        <span>{STEP_NUMBER[step]} of {STEPS} · {tip.where}</span>
        <button type="button" onClick={onFinish} aria-label="Skip the tour"><X size={16} /></button>
      </div>
      <p id="start-tour-tip-title" className="start-tour-tip-title">{tip.title}</p>
      <ul className="start-tour-points">
        {tip.points.map(({ icon: Icon, text }) => <li key={text}><i aria-hidden><Icon size={13} /></i><span>{text}</span></li>)}
      </ul>
      <button type="button" className="start-tour-tip-action" onClick={tip.onAction}>{tip.action}</button>
      {step === 'today' && <button type="button" className="start-tour-tip-later" onClick={() => setStep('road')}>Not now</button>}
    </div>
  );
}

type Point = { icon: LucideIcon; text: string };

/** The recap's map: where each part of YouDO lives. */
const MAP: { icon: LucideIcon; tab: string; text: string }[] = [
  { icon: Play, tab: 'Today', text: 'today’s cards; tap Today again for Backlog' },
  { icon: Target, tab: 'Goals', text: 'the whole plan and your exam' },
  { icon: CalendarDays, tab: 'Calendar', text: 'your days, weeks and months' },
  { icon: Users, tab: 'Hub', text: 'rooms with friends, Success stories' },
];

function Screen({ label, className = '', desk = false, sky = false, children }: { label: string; className?: string; desk?: boolean; sky?: boolean; children: ReactNode }) {
  return (
    <div className={`start-tour-screen ${className} ${desk ? 'is-desk' : ''}`} role="dialog" aria-modal="true" aria-label={label}>
      {desk && sky && <TourSky className="start-tour-backdrop" wide />}
      {children}
    </div>
  );
}

function RoadStop({ icon: Icon, title, when, tag, children }: { icon: LucideIcon; title: string; when?: string; tag?: string; children: ReactNode }) {
  return (
    <li>
      <i aria-hidden><Icon size={14} /></i>
      <div>
        <p className="start-tour-stop-title">{title}{when && <span>{when}</span>}</p>
        <p className="start-tour-stop-text">{children}</p>
        {tag && <span className="start-tour-tag">{tag}</span>}
      </div>
    </li>
  );
}

function Done({ ok, title, text }: { ok: boolean; title: string; text?: string }) {
  return (
    <li className={ok ? '' : 'is-todo'}>
      <i aria-hidden>{ok ? <Check size={14} strokeWidth={2.6} /> : '·'}</i>
      <span><b>{title}</b>{text && <small>{text}</small>}</span>
    </li>
  );
}

/** True while a sheet or screen is open over the app (anything in #overlay-root). */
function useSheetOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const host = document.getElementById('overlay-root');
    if (!host) return undefined;
    const check = () => setOpen(host.childElementCount > 0);
    check();
    const observer = new MutationObserver(check);
    observer.observe(host, { childList: true });
    return () => observer.disconnect();
  }, []);
  return open;
}

function Progress({ step }: { step: Step }) {
  return (
    <div className="start-tour-progress" aria-label={`Step ${STEP_NUMBER[step]} of ${STEPS}`}>
      {Array.from({ length: STEPS }, (_, index) => index + 1).map((n) => <i key={n} className={n <= STEP_NUMBER[step] ? 'is-on' : ''} />)}
    </div>
  );
}
