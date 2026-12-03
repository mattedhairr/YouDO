import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bell, Flame, GraduationCap, Medal, X, type LucideIcon } from 'lucide-react';
import type { GoalNode, View } from '../types';
import { examDone } from '../lib/examDays';
import { todayISO } from '../lib/dates';
import { hapticTick } from '../lib/haptics';
import { openStoriesSoon } from './stories/openStories';
import './whatsNew.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

/** The goal the cards speak about: the nearest unfinished top-level goal with a date, else the first one. */
function nearestGoal(goals: GoalNode[]): GoalNode | null {
  const open = goals.filter((goal) => !examDone(goal) && !goal.completed);
  const today = todayISO();
  const dated = open.filter((goal) => goal.endDate && goal.endDate.slice(0, 10) >= today)
    .sort((a, b) => (a.endDate as string).localeCompare(b.endDate as string));
  return dated[0] ?? open[0] ?? null;
}

type Card = { id: string; title: [string, string]; text: string; art: ReactNode; show?: () => void };

/**
 * What's new: a few story-style cards about this release's features, shown once
 * to people who update (src/lib/whatsNew.ts says when). Swipe or Next; Show me
 * opens that screen and the cards wait behind it, coming back on the next card
 * once it closes. ✕ or Done ends it for good.
 */
export default function WhatsNew({ name, goals, onNavigate, onEditGoal, onClose, onAway }: {
  name?: string | null;
  goals: GoalNode[];
  onNavigate: (view: View) => void;
  onEditGoal: (goal: GoalNode) => void;
  onClose: () => void;
  /** True while the cards wait behind a Show me screen. */
  onAway?: (away: boolean) => void;
}) {
  const [index, setIndex] = useState(0);
  const [away, setAway] = useState(false);
  const swipe = useRef<number | null>(null);
  const goal = nearestGoal(goals);
  const examName = goal?.title ?? 'your exam';
  const person = name || 'you';

  const cards: Card[] = [
    {
      id: 'exam',
      title: ['Make your goal ', 'an exam'],
      text: 'Turn on “This is an exam” on a goal and add its date. YouDO takes it from there.',
      art: (
        <div className="wn-sheet">
          <p className="wn-kicker">Edit goal</p>
          <p className="wn-sheet-title">{goal?.title ?? 'Your goal'}</p>
          <div className="wn-sheet-row is-switch"><GraduationCap size={15} aria-hidden /><span>This is an exam</span><i className="wn-toggle" /></div>
          <div className="wn-sheet-row"><span>Exam date</span><b>{goal?.endDate ? shortDate(goal.endDate.slice(0, 10)) : 'Pick a date'}</b></div>
          <div className="wn-sheet-row"><span>Result date</span><small>Not known yet</small></div>
        </div>
      ),
      show: goal ? () => { onNavigate('goals'); onEditGoal(goal); ringWhenReady('[data-tour="exam-switch"]'); } : undefined,
    },
    {
      id: 'day',
      title: ['Exam day, ', 'handled'],
      text: 'A card on Today and a note the evening before, on exam morning, that evening and on result day.',
      art: (
        <div className="wn-stack">
          <div className="wn-push">
            <p className="wn-push-app"><Bell size={11} aria-hidden /> YouDO · now</p>
            <b>All the best for {examName} today</b>
            <span>You’ve put in the hours. Go show them.</span>
          </div>
          <div className="wn-examcard">
            <p className="wn-kicker">Exam day</p>
            <b>All the best, {person}</b>
            <span>The evening before: your hours, the days you studied and your best streak.</span>
          </div>
        </div>
      ),
    },
    {
      id: 'poster',
      title: ['You made it? ', 'Show it.'],
      text: 'Tell YouDO your result and get a journey poster: your rank, your hours, your streak. Save it or share it.',
      art: (
        <div className="wn-poster" aria-label="An example poster">
          <p className="wn-poster-mark">You<span>DO</span></p>
          <div className="wn-medal"><small>All India Rank</small><b>318</b></div>
          <p className="wn-poster-name">{name || 'Your name'}</p>
          <p className="wn-poster-exam">{goal?.title ?? 'Your exam'}</p>
          <div className="wn-poster-stats"><span><b>412h</b>focused</span><span><b>96</b>days</span><span><b><Flame size={11} aria-hidden />41</b>streak</span></div>
          <p className="wn-poster-foot">Example · Planned with YouDO</p>
        </div>
      ),
    },
    {
      id: 'stories',
      title: ['Copy a plan ', 'that worked'],
      text: 'Read how others made it, their hours and streaks, and use their plan in one tap. Hub → 🏆 Success stories.',
      art: (
        <div className="wn-stories">
          <p className="wn-kicker">Success stories</p>
          <p className="wn-stories-title">They planned it.<br /><em>They made it.</em></p>
          <div className="wn-faces" aria-hidden><i>A</i><i>M</i><i>K</i><span>Stories checked by YouDO</span></div>
          <div className="wn-story">
            <i aria-hidden>A</i>
            <span><b>Ananya</b><small>Cleared CAT 2026 · ✓ Rank checked</small></span>
            <em className="wn-mini-medal" aria-hidden><small>AIR</small>91</em>
          </div>
        </div>
      ),
      show: () => { onNavigate('board'); openStoriesSoon(); },
    },
    {
      id: 'more',
      title: ['Also in ', 'this update'],
      text: 'Smaller things you may notice.',
      art: (
        <ul className="wn-more">
          <More icon={Bell} title="A calmer Hub">The Community count only counts General and your own room.</More>
          <More icon={Flame} title="Your daily bar’s history">Settings → Focus and streak: every bar you set, and your streak at it.</More>
          <More icon={Medal} title="Finished goals">A goal with its result told moves there; its hours stay in every stat.</More>
        </ul>
      ),
    },
  ];
  const card = cards[index];
  const last = index === cards.length - 1;

  const next = () => { hapticTick(); if (last) onClose(); else setIndex((i) => i + 1); };
  const back = () => setIndex((i) => Math.max(0, i - 1));

  // Show me: the cards wait while that screen is open, then come back on the next card.
  // Polled, and closed only when it stays closed, since a sheet can redraw itself while it opens.
  useEffect(() => {
    if (!away) return undefined;
    let seen = false;
    let closedFor = 0;
    let waited = 0;
    const timer = window.setInterval(() => {
      waited += 1;
      const open = Boolean(document.getElementById('overlay-root')?.childElementCount);
      if (open) { seen = true; closedFor = 0; return; }
      closedFor += 1;
      // Nothing opened (a screen that isn't a sheet): come back on this card.
      if (!seen && waited >= 12) { window.clearInterval(timer); setAway(false); return; }
      if (seen && closedFor >= 2) { window.clearInterval(timer); setAway(false); setIndex((i) => Math.min(i + 1, cards.length - 1)); }
    }, 300);
    return () => window.clearInterval(timer);
  }, [away, cards.length]);

  useEffect(() => { onAway?.(away); }, [away, onAway]);

  if (away) return null;

  return (
    <div className="wn-screen" role="dialog" aria-modal="true" aria-label="What’s new in YouDO"
      onPointerDown={(event) => { swipe.current = event.clientX; }}
      onPointerUp={(event) => {
        const start = swipe.current;
        swipe.current = null;
        if (start === null) return;
        const dx = event.clientX - start;
        if (dx < -50 && !last) next();
        else if (dx > 50) back();
      }}>
      <div className="wn-frame">
        <div className="wn-segments" aria-label={`Card ${index + 1} of ${cards.length}`}>
          {cards.map((item, i) => (
            <button key={item.id} type="button" className={i <= index ? 'is-on' : ''} onClick={() => setIndex(i)} aria-label={`Card ${i + 1}`} />
          ))}
        </div>
        <div className="wn-head">
          <span>What’s new</span>
          <button type="button" onClick={onClose} aria-label="Close what’s new"><X size={18} /></button>
        </div>
        <div key={card.id} className="wn-card">
          <div className="wn-art">{card.art}</div>
          <h2 className="wn-title">{card.title[0]}<em>{card.title[1]}</em></h2>
          <p className="wn-text">{card.text}</p>
        </div>
        <div className="wn-actions">
          {card.show && (
            <button type="button" className="wn-secondary" onClick={() => { hapticTick(); setAway(true); card.show?.(); }}>Show me</button>
          )}
          <button type="button" className="wn-primary" onClick={next}>{last ? 'Done' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}

function More({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return <li><i aria-hidden><Icon size={15} /></i><span><b>{title}</b><small>{children}</small></span></li>;
}

/** Ring an element once its sheet has drawn it (the exam switch loads with the goal editor). */
function ringWhenReady(selector: string) {
  let tries = 0;
  const timer = window.setInterval(() => {
    const target = document.querySelector<HTMLElement>(selector);
    tries += 1;
    if (!target && tries < 30) return;
    window.clearInterval(timer);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target.dataset.wnTarget = '';
    window.setTimeout(() => { delete target.dataset.wnTarget; }, 4200);
  }, 100);
}

