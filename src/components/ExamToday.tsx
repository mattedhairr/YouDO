import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import type { GoalExam, GoalNode } from '../types';
import { useStore } from '../store';
import { useAuth } from '../contexts/AuthContext';
import { useUiPrefs } from '../hooks/useUiPrefs';
import { cardKey, clockNow, examStats, hoursLabel, hoursSay, notOutYet, pickExamCard, type ExamMoment, type ExamStats } from '../lib/exam';
import Overlay from './Overlay';
import { useGoalStreak } from '../hooks/useGoalStreak';
import { useMyStory } from './stories/useMyStory';
import './examToday.css';

const SupportSheet = lazy(() => import('./SupportSheet'));
const PosterSheet = lazy(() => import('./PosterSheet'));
const ShareStorySheet = lazy(() => import('./stories/ShareStorySheet'));

const CLOSED_KEY = 'youdo-exam-cards-closed-v1';

function readClosed(today: string): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(CLOSED_KEY) || '[]');
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string' && k.endsWith(`:${today}`)) : [];
  } catch {
    return [];
  }
}

type Sheet = null | 'felt' | 'result' | 'made' | 'missed';

/** First name from the account, for the sheets' greetings. */
function useFirstName(): string | null {
  const { user } = useAuth();
  const full = user?.user_metadata?.full_name;
  return typeof full === 'string' && full.trim() ? full.trim().split(/\s+/)[0] : null;
}

/**
 * The exam card at the top of Today: the evening before, exam day, that
 * evening (how did it go?) and result day, with the sheets behind them. A ✕
 * closes it for the rest of the day.
 */
export default function ExamToday({ onNewGoal, onShown }: { onNewGoal: () => void; onShown?: (shown: boolean) => void }) {
  const { goals, tasks, sessionHistory, updateGoalNode } = useStore();
  const [{ legacyStyle }] = useUiPrefs();
  const [clock, setClock] = useState(clockNow);
  const [closed, setClosed] = useState<string[]>(() => readClosed(clockNow().today));
  const [sheet, setSheet] = useState<'felt' | 'result' | null>(null);
  // The goal a sheet is about (kept while a follow-up sheet is open).
  const [sheetGoalId, setSheetGoalId] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setClock((c) => {
      const next = clockNow();
      return next.today === c.today && next.hour === c.hour ? c : next;
    }), 60_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => setClosed(readClosed(clock.today)), [clock.today]);

  const name = useFirstName();
  const pick = pickExamCard(goals, clock.today, clock.hour, (k) => closed.includes(k));
  const sheetGoal = sheetGoalId ? goals.find((g) => g.id === sheetGoalId) ?? null : null;
  const cardGoal = pick?.goal ?? null;
  const stats = useMemo(() => (cardGoal ? examStats(cardGoal, sessionHistory, tasks) : null), [cardGoal, sessionHistory, tasks]);

  const close = (goalId: string, moment: ExamMoment) => {
    const next = [...readClosed(clock.today), cardKey(goalId, moment, clock.today)];
    localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
    setClosed(next);
  };
  const patchExam = (goalId: string, patch: (e: GoalExam) => GoalExam) =>
    updateGoalNode(goalId, (n) => ({ ...n, exam: patch(n.exam ?? {}) }));
  const openSheet = (goal: GoalNode, s: 'felt' | 'result') => {
    setSheetGoalId(goal.id);
    setSheet(s);
  };
  const endSheet = () => {
    setSheet(null);
    setSheetGoalId(null);
  };

  const card = pick && stats ? (
    <ExamCard
      goal={pick.goal}
      moment={pick.moment}
      name={name}
      stats={stats}
      legacy={legacyStyle}
      onClose={() => close(pick.goal.id, pick.moment)}
      onAction={() => openSheet(pick.goal, pick.moment === 'after' ? 'felt' : 'result')}
      onSecondary={() => {
        if (pick.moment === 'after') close(pick.goal.id, pick.moment);
        else patchExam(pick.goal.id, (e) => notOutYet(e, clock.today));
      }}
    />
  ) : null;
  const shown = Boolean(card);
  // Today folds the cards under this one into rows while it shows.
  useEffect(() => {
    onShown?.(shown);
    return () => onShown?.(false);
  }, [shown, onShown]);

  return (
    <>
      {card}
      {sheetGoal && sheet && (
        <ExamFlow goal={sheetGoal} start={sheet} onEnd={endSheet} onSkipFelt={() => close(sheetGoal.id, 'after')} onNewGoal={onNewGoal} />
      )}
    </>
  );
}

/**
 * The sheets behind an exam goal (how it went, the result, then made it or
 * not this time), shared by the Today card and the goal's Exam journey.
 */
export function ExamFlow({ goal, start, onEnd, onSkipFelt, onNewGoal }: {
  goal: GoalNode;
  start: 'felt' | 'result';
  onEnd: () => void;
  onSkipFelt?: () => void;
  onNewGoal: () => void;
}) {
  const { tasks, sessionHistory, updateGoalNode } = useStore();
  const name = useFirstName();
  const [sheet, setSheet] = useState<Sheet>(start);
  const today = clockNow().today;
  const stats = useMemo(() => examStats(goal, sessionHistory, tasks), [goal, sessionHistory, tasks]);
  const patchExam = (patch: (e: GoalExam) => GoalExam) =>
    updateGoalNode(goal.id, (n) => ({ ...n, exam: patch(n.exam ?? {}) }));
  const endSheet = () => {
    setSheet(null);
    onEnd();
  };
  const sheetGoal = goal;

  return (
    <>
      {sheet === 'felt' && (
        <FeltSheet
          goal={sheetGoal}
          onClose={endSheet}
          onSkip={() => { onSkipFelt?.(); patchExam((e) => ({ ...e, felt: e.felt ?? 'skipped' })); endSheet(); }}
          onSave={(felt, resultDate) => { patchExam((e) => ({ ...e, felt, resultDate, askOn: undefined })); endSheet(); }}
        />
      )}
      {sheet === 'result' && (
        <ResultSheet
          goal={sheetGoal}
          today={today}
          onClose={endSheet}
          onChoose={(choice, newDate) => {
            if (choice === 'later') {
              patchExam((e) => notOutYet(e, today, newDate));
              endSheet();
            } else setSheet(choice);
          }}
        />
      )}
      {sheet === 'made' && (
        <MadeSheet
          goal={sheetGoal}
          name={name}
          stats={stats}
          onDone={() => { patchExam((e) => ({ ...e, outcome: 'made', doneAt: Date.now() })); endSheet(); }}
        />
      )}
      {sheet === 'missed' && (
        <MissedSheet
          name={name}
          stats={stats}
          onClose={endSheet}
          onDone={(newPlan) => {
            patchExam((e) => ({ ...e, outcome: 'missed', doneAt: Date.now() }));
            endSheet();
            if (newPlan) onNewGoal();
          }}
        />
      )}
    </>
  );
}

/* ─── The card ──────────────────────────────────────────────────────────── */

const EYEBROW: Record<ExamMoment, string> = { eve: '🌙 Tomorrow', day: '✨ Exam day', after: '💛 Exam done', result: '🔔 Result day' };

function ExamCard({ goal, moment, name, stats, legacy, onClose, onAction, onSecondary }: {
  goal: GoalNode;
  moment: ExamMoment;
  name: string | null;
  stats: ExamStats;
  legacy: boolean;
  onClose: () => void;
  onAction: () => void;
  onSecondary: () => void;
}) {
  const hours = stats.ms >= 3_600_000 ? hoursLabel(stats.ms).replace('h', ' hours') : null;
  const you = name ? `, ${name}` : '';
  const known = Boolean(goal.exam?.resultDate) && !goal.exam?.askOn;
  const text: Record<ExamMoment, { title: string; body: string }> = {
    eve: {
      title: `${goal.title} is tomorrow`,
      body: `${hours ? `${hours} went into this${you}. ` : ''}Pack your admit card and ID, and sleep early. You're ready.`,
    },
    day: {
      title: `All the best${you}`,
      body: `Today is ${goal.title}. Breathe, read each question twice, and trust the work.`,
    },
    after: {
      title: 'You did it. Rest tonight.',
      body: 'When you\'re ready, tell YouDO how it went. It only helps YouDO say the right thing on result day.',
    },
    result: {
      title: known ? `${goal.title} results are out` : `Are the ${goal.title} results out?`,
      body: `Whatever they say, ${hours ? `the ${hours} and what you learned are` : 'what you learned is'} yours. Tell YouDO when you're ready.`,
    },
  };
  const { title, body } = text[moment];
  const { streak } = useGoalStreak(goal, clockNow().today);
  return (
    <section className={`exam-card ${legacy ? 'is-legacy' : ''}`} aria-label={title}>
      <button type="button" className="exam-card-close" onClick={onClose} aria-label="Close for today"><X size={15} /></button>
      <p className="exam-card-eyebrow">{EYEBROW[moment]}</p>
      <h3 className="exam-card-title">{title}</h3>
      <p className="exam-card-body">{body}</p>
      {moment === 'eve' && stats.ms > 0 && (
        <div className="exam-card-stats">
          <span><b>{hoursLabel(stats.ms)}</b>focused</span>
          <span><b>{stats.days}</b>days studied</span>
          {streak && streak.days > 1 && <span><b>{streak.days}</b>day streak</span>}
        </div>
      )}
      {(moment === 'after' || moment === 'result') && (
        <div className="exam-card-actions">
          <button type="button" className="exam-btn is-primary" onClick={onAction}>{moment === 'after' ? 'How it went' : 'Tell YouDO'}</button>
          <button type="button" className="exam-btn" onClick={onSecondary}>{moment === 'after' ? 'Later' : 'Not out yet'}</button>
        </div>
      )}
    </section>
  );
}

/* ─── Sheets ────────────────────────────────────────────────────────────── */

function SheetFrame({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <Overlay open onClose={onClose} align="bottom">
      <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] exam-sheet">
        <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mx-auto mb-3" />
        {children}
      </div>
    </Overlay>
  );
}

function Option({ on, icon, title, sub, onClick }: { on: boolean; icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" className={`exam-option ${on ? 'is-on' : ''}`} onClick={onClick} aria-pressed={on}>
      <span className="exam-option-icon" aria-hidden>{icon}</span>
      <span className="exam-option-text"><b>{title}</b><small>{sub}</small></span>
      <span className="exam-radio" aria-hidden />
    </button>
  );
}

const FEELS = [
  { id: 'well', label: '😊 Went well' },
  { id: 'okay', label: '😐 Okay' },
  { id: 'tough', label: '😣 Tough' },
] as const;

function FeltSheet({ goal, onClose, onSkip, onSave }: {
  goal: GoalNode;
  onClose: () => void;
  onSkip: () => void;
  onSave: (felt: GoalExam['felt'], resultDate: string | undefined) => void;
}) {
  const [felt, setFelt] = useState<GoalExam['felt']>(goal.exam?.felt);
  const [resultDate, setResultDate] = useState(goal.exam?.resultDate ?? '');
  const [unknown, setUnknown] = useState(!goal.exam?.resultDate);
  return (
    <SheetFrame onClose={onClose}>
      <h2 className="exam-sheet-title">How did it go?</h2>
      <p className="exam-sheet-sub">Just for you. It helps YouDO say the right thing on result day.</p>
      <div className="exam-chips">
        {FEELS.map((f) => (
          <button key={f.id} type="button" aria-pressed={felt === f.id} className={`exam-chip ${felt === f.id ? 'is-on' : ''}`} onClick={() => setFelt(f.id)}>{f.label}</button>
        ))}
      </div>
      <label className="exam-field">
        <small>When do results come?</small>
        <input type="date" min={goal.endDate?.slice(0, 10)} value={unknown ? '' : resultDate} onChange={(e) => { setResultDate(e.target.value); setUnknown(!e.target.value); }} />
      </label>
      <Option on={unknown} icon="🗓️" title="I don't know yet" sub="YouDO will ask every 2 weeks, never more" onClick={() => setUnknown(true)} />
      <button type="button" className="exam-btn is-primary is-wide" onClick={() => onSave(felt, unknown ? undefined : resultDate || undefined)}>Save</button>
      <button type="button" className="exam-btn is-plain is-wide" onClick={onSkip}>Skip</button>
    </SheetFrame>
  );
}

function ResultSheet({ goal, today, onClose, onChoose }: {
  goal: GoalNode;
  today: string;
  onClose: () => void;
  onChoose: (choice: 'made' | 'missed' | 'later', newDate?: string) => void;
}) {
  const [choice, setChoice] = useState<'made' | 'missed' | 'later' | null>(null);
  const [newDate, setNewDate] = useState('');
  return (
    <SheetFrame onClose={onClose}>
      <h2 className="exam-sheet-title">Your {goal.title} result</h2>
      <p className="exam-sheet-sub">Only you see this.</p>
      <Option on={choice === 'made'} icon="🎉" title="I made it" sub="Passed, qualified or selected" onClick={() => setChoice('made')} />
      <Option on={choice === 'missed'} icon="🌱" title="Not this time" sub="It happens to many who go on to make it" onClick={() => setChoice('missed')} />
      <Option on={choice === 'later'} icon="⏳" title="Not out yet" sub="Pick a new date, or YouDO asks again in 2 weeks" onClick={() => setChoice('later')} />
      {choice === 'later' && (
        <label className="exam-field">
          <small>New result date (optional)</small>
          <input type="date" min={today} value={newDate} onChange={(e) => setNewDate(e.target.value)} />
        </label>
      )}
      <button type="button" className="exam-btn is-primary is-wide" disabled={!choice} onClick={() => choice && onChoose(choice, newDate || undefined)}>Continue</button>
    </SheetFrame>
  );
}

function MadeSheet({ goal, name, stats, onDone }: { goal: GoalNode; name: string | null; stats: ExamStats; onDone: () => void }) {
  const { streak } = useGoalStreak(goal, clockNow().today);
  const [supportOpen, setSupportOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const { user } = useAuth();
  const { story } = useMyStory(goal.id, user?.id);
  const posterSaved = Boolean(goal.exam?.poster?.savedAt);
  const [thanked, setThanked] = useState(false);
  const facts = [
    stats.ms > 0 ? hoursLabel(stats.ms).replace('h', ' hours') : null,
    stats.days > 0 ? `${stats.days} ${stats.days === 1 ? 'day' : 'days'}` : null,
    streak && streak.days > 1 ? `a ${streak.days}-day streak` : null,
  ].filter(Boolean);
  return (
    <SheetFrame onClose={onDone}>
      <p className="exam-big" aria-hidden>🎉</p>
      <h2 className="exam-sheet-title">You made it{name ? `, ${name}` : ''}!</h2>
      <p className="exam-sheet-sub">{facts.length ? `${facts.join(', ')}. ` : ''}This one's all yours.</p>
      <button type="button" className="exam-option" onClick={() => setPosterOpen(true)}>
        <span className="exam-option-icon" aria-hidden>🏅</span>
        <span className="exam-option-text"><b>Journey poster</b><small>Your hours on one picture, to save or share</small></span>
        {posterSaved ? <span className="exam-tick" aria-label="Done"><Check size={13} /></span> : <ChevronRight size={16} className="text-content-muted" />}
      </button>
      {story !== undefined && (
        <button type="button" className="exam-option" onClick={() => setStoryOpen(true)} disabled={Boolean(story && story.status !== 'expired')}>
          <span className="exam-option-icon" aria-hidden>🏆</span>
          <span className="exam-option-text"><b>Share your story</b><small>{story && story.status !== 'expired' ? 'Sent to YouDO. See it in the Exam journey.' : 'It could help someone just starting'}</small></span>
          {story && story.status !== 'expired' ? <span className="exam-tick" aria-label="Done"><Check size={13} /></span> : <ChevronRight size={16} className="text-content-muted" />}
        </button>
      )}
      <button type="button" className="exam-option" onClick={() => setSupportOpen(true)}>
        <span className="exam-option-icon" aria-hidden>🧡</span>
        <span className="exam-option-text"><b>Thank YouDO</b><small>Become a Founding Backer, if YouDO helped</small></span>
        {thanked ? <span className="exam-tick" aria-label="Done"><Check size={13} /></span> : <ChevronRight size={16} className="text-content-muted" />}
      </button>
      <button type="button" className="exam-btn is-primary is-wide" onClick={onDone}>Done</button>
      <p className="exam-note">It stays under Goals, in Finished goals. The poster and your story wait in its Exam journey too.</p>
      {posterOpen && (
        <Suspense fallback={null}>
          <PosterSheet goal={goal} onClose={() => setPosterOpen(false)} />
        </Suspense>
      )}
      {storyOpen && story !== undefined && (
        <Suspense fallback={null}>
          <ShareStorySheet goal={goal} story={story} onClose={() => setStoryOpen(false)} />
        </Suspense>
      )}
      {supportOpen && (
        <Suspense fallback={null}>
          <SupportSheet open onClose={() => { setSupportOpen(false); setThanked(true); }} />
        </Suspense>
      )}
    </SheetFrame>
  );
}

function MissedSheet({ name, stats, onClose, onDone }: { name: string | null; stats: ExamStats; onClose: () => void; onDone: (newPlan: boolean) => void }) {
  const [next, setNext] = useState<'plan' | 'break'>('plan');
  const say = hoursSay(stats);
  return (
    <SheetFrame onClose={onClose}>
      <p className="exam-big" aria-hidden>🌱</p>
      <h2 className="exam-sheet-title">This isn't the end{name ? `, ${name}` : ''}</h2>
      <p className="exam-sheet-sub">
        {stats.ms >= 3_600_000 ? `${hoursLabel(stats.ms).replace('h', ' hours')} of study stay with you. ` : ''}
        Many who clear it do so on a later try, with a better plan, not just more hours.
      </p>
      {say && (
        <div className="exam-insight">
          <small>What your hours say</small>
          <p>{say}</p>
        </div>
      )}
      <Option on={next === 'plan'} icon="✍️" title="Make a new plan" sub="A fresh goal, planned from what you learned" onClick={() => setNext('plan')} />
      <Option on={next === 'break'} icon="☕" title="Take a break first" sub="Finish this goal; plan when you're ready" onClick={() => setNext('break')} />
      <button type="button" className="exam-btn is-primary is-wide" onClick={() => onDone(next === 'plan')}>Continue</button>
    </SheetFrame>
  );
}

