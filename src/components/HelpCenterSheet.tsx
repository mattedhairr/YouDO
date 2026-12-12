import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Play, Search, X } from 'lucide-react';
import type { GoalNode } from '../types';
import Overlay from './Overlay';
import TourSky from './TourSky';
import { todayISO } from '../lib/dates';
import { barLabel, guideFacts, hoursLabel, mondayOfISO, notTriedYet, readTried, searchGuide, type GuideEntry, type GuideFacts, type TryId } from '../lib/guide';
import { readFocusSoundPrefs } from '../lib/focusSounds';
import { shiftLocalISO } from '../lib/dates';
import { hapticTick } from '../lib/haptics';
import { openStoriesSoon } from './stories/openStories';
import './helpCenter.css';

/** What a Show me opens; App.tsx does the opening. */
export type GuideAction =
  | 'today' | 'goals' | 'plan-chapter' | 'calendar' | 'hub' | 'stories' | 'add-task' | 'exam'
  | 'settings-appearance' | 'settings-focus' | 'settings-notifications' | 'settings-data' | 'settings-board' | 'settings-account';

/** App.tsx sends this when Back is pressed while the guide waits behind a Show me. */
export const GUIDE_RETURN_EVENT = 'youdo-guide-return';

interface Show { action: GuideAction; hint: string; ring?: string }
interface Step { title: string; text: string; where?: string; show?: Show }
interface Topic {
  id: string;
  title: string;
  /** The tile's line, with the person's own number where there is one. */
  line: string;
  fresh?: boolean;
  steps: Step[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMonth = (iso: string) => { const [, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };
const fullDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

const RING = {
  createGoal: '[data-guide="create-goal"]',
  addTask: '[aria-label="Add new task"]',
  todayTab: '.tab-bar-item[aria-label^="Today"]',
  periods: '.cal-modes',
  examSwitch: '[data-tour="exam-switch"]',
  card: '[data-task-id]',
  plan: '.goal-row-btn.is-primary[title^="Plan"]',
  logo: '.sky-mark',
};

/** The guide's words, written around the person's own numbers. `**x**` is bold. */
function buildTopics(f: GuideFacts): Topic[] {
  const mps = String(f.minutesPerStar).replace(/\.0$/, '');
  const bar = barLabel(f.barHours);
  const goal = f.goal;
  return [
    {
      id: 'plan',
      title: 'Plan your syllabus',
      line: goal ? `${goal.subjects} ${goal.subjects === 1 ? 'subject' : 'subjects'} · ${goal.chapters} ${goal.chapters === 1 ? 'chapter' : 'chapters'}` : 'Start with a goal',
      steps: [
        { title: 'Make a goal', text: 'Tap Create Goal and give it your exam’s name and date. This is the map of the work, not today’s list.', where: 'Goals', show: { action: 'goals', hint: 'Create Goal starts a plan', ring: RING.createGoal } },
        {
          title: 'Fill it your way',
          text: goal
            ? `Add subjects, chapters and steps inside, as deep as you need. Your **${goal.title}** has **${goal.subjects} ${goal.subjects === 1 ? 'subject' : 'subjects'}** and **${goal.chapters} ${goal.chapters === 1 ? 'chapter' : 'chapters'}** so far.`
            : 'Add subjects, chapters and steps inside, as deep as you need. A chapter can hold up to 30 steps.',
        },
        { title: 'Plan a chapter for a day', text: 'Tap Plan on a chapter and pick a day. Only want some of its steps? Tick just those; the rest wait on the goal.', show: goal ? { action: 'plan-chapter', hint: 'Tap Plan, then pick a day', ring: RING.plan } : { action: 'goals', hint: 'Make a goal first', ring: RING.createGoal } },
        { title: 'Reorder, move or copy', text: 'Hold a row to drag it. Select rows to move or copy them into another goal.' },
      ],
    },
    {
      id: 'focus',
      title: 'Focus and your sky',
      line: f.streak > 0 ? `🔥 ${f.streak} ${f.streak === 1 ? 'day' : 'days'} · ${hoursLabel(f.todayMs)} today` : f.todayMs > 0 ? `${hoursLabel(f.todayMs)} today` : 'Stars for every session',
      steps: [
        { title: 'Start a session', text: 'Tap a card on Today. It keeps time with the screen off, and a note shows the time while you study.', where: 'Today', show: { action: 'today', hint: 'Tap a card to start focusing', ring: RING.card } },
        {
          title: `Every ${mps} minutes lights a star`,
          text: f.stars > 0
            ? `You have **${f.stars} ${f.stars === 1 ? 'star' : 'stars'}** today. They stay in the header’s night sky until sunrise.`
            : `None yet today: your first comes after ${mps} minutes of focus. They stay in the header’s night sky until sunrise.`,
        },
        {
          title: 'Reach your bar, see a constellation',
          text: f.barLeftMs > 0
            ? `Your daily bar is **${bar}**: **${hoursLabel(f.barLeftMs)} to go** today. Change it any time; YouDO keeps every bar you set.`
            : `Your **${bar}** bar is reached today, so your constellation is out tonight.`,
          where: 'Settings › Focus and streak',
          show: { action: 'settings-focus', hint: 'Your daily bar is here' },
        },
        { title: 'Keep the streak', text: f.streak > 0 ? `Each day at your bar grows it. You’re on **🔥 ${f.streak} ${f.streak === 1 ? 'day' : 'days'}**.` : 'Each day you reach your bar grows it. Miss one and YouDO may offer a way to save it.' },
        { title: 'The ambient clock', text: 'Mid-session, turn the phone sideways for a big, calm clock under your stars.' },
        { title: 'A focus sound', text: 'Rain, soft music or a sound of your own plays with the session.', where: 'Settings › Focus and streak', show: { action: 'settings-focus', hint: 'Pick a focus sound here' } },
      ],
    },
    {
      id: 'today',
      title: 'Today and Backlog',
      line: f.backlog > 0 ? `${f.backlog} in Backlog` : 'Quick tasks and reminders',
      steps: [
        { title: 'Only today’s plan', text: 'Today shows what you planned for this date, nothing else. Plan in Goals, do it here.' },
        {
          title: 'Backlog catches what you missed',
          text: `A card not done by midnight moves to Backlog by itself. Tap the Today tab again to switch lists.${f.backlog > 0 ? ` You have **${f.backlog}** there now.` : ''}`,
          show: { action: 'today', hint: 'Tap Today again to see Backlog', ring: RING.todayTab },
        },
        { title: 'Quick tasks', text: 'Tap + for something outside your plan. Study counts as focus on a goal; General is for daily life and never counts as study.', show: { action: 'add-task', hint: 'Tap + for a quick task', ring: RING.addTask } },
        { title: 'Tasks that repeat', text: `A quick task can repeat every day or on the days you choose. Study gets a fresh card each day; General can add a reminder time.${f.reminders > 0 ? ` You have **${f.reminders}**.` : ''}` },
      ],
    },
    {
      id: 'calendar',
      title: 'Calendar and reviews',
      line: f.weekMs > 0 ? `This week ${hoursLabel(f.weekMs)}` : 'Every day, kept',
      steps: [
        { title: 'Any day', text: 'Swipe the date dial, or tap the month above it, to see that day. The ring is its 24 hours, midnight at the top: tap a session for its exact times, or a task below to see how it was done.', where: 'Calendar', show: { action: 'calendar', hint: 'Swipe the dial to move through days' } },
        {
          title: 'Your weeks and months',
          text: `Tap Week or Month at the top: your hours, when you focus and where they went. ‹ › steps back, and a finished one is compared with the one before.${f.weekMs > 0 ? ` This week so far: **${hoursLabel(f.weekMs)}**.` : ''}`,
          show: { action: 'calendar', hint: 'Tap Week or Month', ring: RING.periods },
        },
        { title: 'Kept for good', text: f.firstDay ? `Your focus history is never trimmed. Yours goes back to **${fullDate(f.firstDay)}**.` : 'Your focus history is never trimmed: Calendar, your streak and the reviews go back to your first day.' },
      ],
    },
    {
      id: 'exam',
      title: 'Exam day and results',
      line: f.exam ? `Your road to ${dayMonth(f.exam.end)}` : 'Make a goal an exam',
      fresh: true,
      steps: [
        {
          title: 'Your goal is an exam',
          text: f.exam
            ? `Set: **${f.exam.title}**, ${fullDate(f.exam.end)}. Add the result date once it’s announced.`
            : 'Edit a top-level goal and turn on This is an exam. Its end date becomes the exam date.',
          show: goal ? { action: 'exam', hint: 'Turn this on', ring: RING.examSwitch } : { action: 'goals', hint: 'Make a goal first', ring: RING.createGoal },
        },
        { title: 'On those days', text: 'A card at the top of Today and a phone note: the evening before, exam morning, that evening and result day. Even with YouDO closed.', where: 'Settings › Notifications', show: { action: 'settings-notifications', hint: 'Exam notes use Reminders' } },
        { title: 'Tell your result', text: 'I made it, Not this time, or Not out yet. After I made it come the poster and your story.' },
        { title: 'Finished goals', text: 'A goal with its result told leaves Goals and Today. Its hours stay in every stat; find it under 🏁 Finished goals.' },
      ],
    },
    {
      id: 'poster',
      title: 'Poster and stories',
      line: 'Show it, share your plan',
      fresh: true,
      steps: [
        { title: 'Your journey poster', text: 'After I made it: a gold poster with your rank, hours and streak. Save it to Photos or share it.' },
        { title: 'Share your story', text: 'Send YouDO your story and, if you like, your plan. With a rank, add your result screenshot: only the team sees it, and it’s deleted once checked.' },
        { title: 'Copy a plan that worked', text: 'Success stories shows real results with their hours and streaks. Use this plan adds one to your Goals.', where: 'Hub › 🏆 Success stories', show: { action: 'stories', hint: 'Open a story, then Use this plan' } },
      ],
    },
    {
      id: 'hub',
      title: 'Hub and friends',
      line: 'Rooms, chat, Success stories',
      steps: [
        { title: 'Your exam’s room', text: 'General is for everyone, and each exam has its own room. In your room, type @ to mention someone.', where: 'Hub', show: { action: 'hub', hint: 'Community: General and your room' } },
        { title: 'The Board', text: 'An optional ranking by focus hours. Turn it on with a display name; turn it off and your row is gone.', where: 'Settings › Board and Hub', show: { action: 'settings-board', hint: 'Turn the Board on or off here' } },
        { title: 'Friends and rooms', text: 'Add friends by @username and study together in a room. The Room widget shows who’s focusing.' },
        { title: 'Share a goal', text: 'In a chat, tap the goal button to send a goal; your friend can save a copy.' },
      ],
    },
    {
      id: 'data',
      title: 'Your data',
      line: f.sittings > 0 ? `${f.sittings} ${f.sittings === 1 ? 'sitting' : 'sittings'} kept` : 'On your phone, synced',
      steps: [
        { title: 'Kept on your phone', text: 'Everything works offline, and your study history is kept for good.' },
        { title: 'Sync with an account', text: 'Sign in to back up to the cloud and use YouDO on more than one device.', where: 'Settings › Account and sync', show: { action: 'settings-account', hint: 'Account and sync' } },
        { title: 'Two devices changed?', text: 'Sync pauses and keeps both copies until you choose one or combine them in Settings.' },
        { title: 'Export a backup', text: 'Export a copy any time, and see how YouDO keeps your data.', where: 'Settings › Backup and data', show: { action: 'settings-data', hint: 'Export a backup here' } },
      ],
    },
    {
      id: 'settings',
      title: 'Settings worth knowing',
      line: 'Scene, sounds, notes',
      steps: [
        { title: 'Scene and colour', text: 'Fields, Himalaya or Ghats, each with its own colour; or a colour from your own photo.', where: 'Settings › Appearance', show: { action: 'settings-appearance', hint: 'Pick a scene and colour' } },
        { title: 'Your daily bar', text: `Now **${bar}**. Change it, and see every bar you set before.`, where: 'Settings › Focus and streak', show: { action: 'settings-focus', hint: 'Daily streak bar' } },
        { title: 'Notifications', text: 'Choose which notes reach you with YouDO closed: reminders, exam days, community.', where: 'Settings › Notifications', show: { action: 'settings-notifications', hint: 'Choose your notes' } },
        { title: 'The Classic Look', text: 'Prefer the older, plainer design? Turn it on in Appearance.', where: 'Settings › Appearance', show: { action: 'settings-appearance', hint: 'Classic Look is further down' } },
      ],
    },
  ];
}

function essentials(f: GuideFacts): Topic {
  const mps = String(f.minutesPerStar).replace(/\.0$/, '');
  return {
    id: 'start',
    title: 'The essentials',
    line: '2 min',
    steps: [
      { title: 'Plan it in Goals', text: 'Your exam is a goal. Subjects, chapters and steps go inside it, as deep as you like.', where: 'Goals', show: { action: 'goals', hint: 'Your plan lives here', ring: RING.createGoal } },
      { title: 'Pick a day', text: 'Tap Plan on a chapter and choose a day. It shows on Today when that day comes.', show: f.goal ? { action: 'plan-chapter', hint: 'Tap Plan, then pick a day', ring: RING.plan } : { action: 'goals', hint: 'Make a goal first', ring: RING.createGoal } },
      { title: 'Do it on Today', text: 'Tap a card to start a focus session. Missed cards move to Backlog by themselves.', where: 'Today', show: { action: 'today', hint: 'Tap a card to focus', ring: RING.card } },
      { title: 'Watch your sky fill', text: `Every ${mps} minutes of focus lights a star in the header. Reach your ${barLabel(f.barHours)} bar and they join into a constellation.` },
      { title: 'Look back in Calendar', text: 'Every day is kept: what you did, what you missed, and your week against the last.', where: 'Calendar', show: { action: 'calendar', hint: 'A day, a week or a month', ring: RING.periods } },
    ],
  };
}

const TRY_CARDS: Record<TryId, { title: string; line: string; show: Show }> = {
  exam: { title: 'Make your goal an exam', line: 'Cards and notes on exam days', show: { action: 'exam', hint: 'Turn this on', ring: RING.examSwitch } },
  ambient: { title: 'The ambient clock', line: 'Turn the phone sideways mid-session', show: { action: 'today', hint: 'Start a session, then turn the phone', ring: RING.card } },
  week: { title: 'Your week, reviewed', line: 'Last week against the one before', show: { action: 'calendar', hint: 'Tap Week', ring: RING.periods } },
  reminder: { title: 'A daily reminder', line: 'Gym, water, a call home', show: { action: 'add-task', hint: 'Tap +, then General', ring: RING.addTask } },
  sound: { title: 'A focus sound', line: 'Rain or soft music while you study', show: { action: 'settings-focus', hint: 'Pick a focus sound here' } },
  stories: { title: 'Success stories', line: 'Copy a plan that worked', show: { action: 'stories', hint: 'Open a story, then Use this plan' } },
};

/** `**x**` → bold. */
function Rich({ text }: { text: string }) {
  const parts = text.split('**');
  return <>{parts.map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}</>;
}

interface Props {
  open: boolean;
  onClose: () => void;
  name?: string | null;
  goals?: GoalNode[];
  byDate?: ReadonlyMap<string, number>;
  streak?: number;
  barHours?: number;
  backlog?: number;
  reminders?: number;
  sittings?: number;
  /** Open a screen for Show me. */
  onAction?: (action: GuideAction, goalId?: string) => void;
  /** True while the guide waits behind a Show me. */
  onAway?: (away: boolean) => void;
  /** ‹ Guide: close what Show me opened, then send GUIDE_RETURN_EVENT. */
  onReturn?: () => void;
}

const EMPTY_GOALS: GoalNode[] = [];
const EMPTY_DAYS = new Map<string, number>();

export default function HelpCenterSheet({
  open, onClose, name, goals = EMPTY_GOALS, byDate = EMPTY_DAYS, streak = 0, barHours = 4,
  backlog = 0, reminders = 0, sittings = 0, onAction, onAway, onReturn,
}: Props) {
  const today = todayISO();
  const facts = useMemo(
    () => guideFacts({ goals, today, byDate, streak, barHours, backlog, reminders, sittings }),
    [goals, today, byDate, streak, barHours, backlog, reminders, sittings],
  );
  const topics = useMemo(() => buildTopics(facts), [facts]);
  const start = useMemo(() => essentials(facts), [facts]);
  const [topicId, setTopicId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [away, setAway] = useState<Show | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [tried, setTried] = useState<TryId[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const savedScroll = useRef(0);

  useEffect(() => {
    if (!open) return;
    setTopicId(null);
    setQuery('');
    setAway(null);
    setFlash(null);
    setTried(readTried());
    savedScroll.current = 0;
  }, [open]);

  const goalNode = facts.goal ? goals.find((g) => g.id === facts.goal?.id) ?? null : null;
  const left = notTriedYet(tried, {
    exam: Boolean(facts.exam) || goals.some((g) => g.exam),
    reminder: reminders > 0,
    sound: open ? Boolean(readFocusSoundPrefs().sound) : false,
  }).filter((id) => id !== 'exam' || goalNode);
  const topic = topicId === 'start' ? start : topics.find((t) => t.id === topicId) ?? null;

  const entries: GuideEntry[] = useMemo(
    () => [start, ...topics].flatMap((t) => t.steps.map((s, i) => ({ topic: t.id, step: i, title: s.title, text: `${s.text.split('**').join('')} ${s.where ?? ''} ${t.title}` }))),
    [start, topics],
  );
  const results = query.trim() ? searchGuide(query, entries) : [];

  useEffect(() => { onAway?.(Boolean(away)); }, [away, onAway]);

  // Over a full-screen page (Settings, Success stories) its top holds a title and back button, so the
  // pill shrinks to a small Guide chip in the corner; over a tab or a bottom sheet it shows the hint.
  const [overScreen, setOverScreen] = useState(false);
  useEffect(() => {
    if (!away) return undefined;
    const check = () => setOverScreen(Boolean(document.getElementById('overlay-root')?.lastElementChild?.classList.contains('overlay-layer-full')));
    check();
    const timer = window.setInterval(check, 300);
    return () => window.clearInterval(timer);
  }, [away]);

  // Back on the phone while a Show me screen is up brings the guide back (App.tsx sends it).
  useEffect(() => {
    if (!away) return undefined;
    const back = () => setAway(null);
    window.addEventListener(GUIDE_RETURN_EVENT, back);
    return () => window.removeEventListener(GUIDE_RETURN_EVENT, back);
  }, [away]);

  // Coming back lands where you were.
  useLayoutEffect(() => {
    if (open && !away && scrollRef.current) scrollRef.current.scrollTop = savedScroll.current;
  }, [open, away, topicId]);

  const openTopic = (id: string, step: number | null = null) => {
    hapticTick();
    savedScroll.current = 0;
    setTopicId(id);
    setFlash(step);
    if (step !== null) {
      window.setTimeout(() => {
        document.getElementById(`gd-step-${step}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 60);
    }
  };
  const goHome = () => { savedScroll.current = 0; setTopicId(null); setFlash(null); };

  const showMe = (show: Show) => {
    hapticTick();
    savedScroll.current = scrollRef.current?.scrollTop ?? 0;
    setAway(show);
    if (show.action === 'stories') {
      onAction?.('hub');
      openStoriesSoon();
    } else {
      onAction?.(show.action, show.action === 'exam' ? (facts.exam?.id ?? facts.goal?.id) : show.action === 'plan-chapter' ? facts.goal?.id : undefined);
    }
    if (show.ring) ringWhenReady(show.ring);
  };

  // ‹ Guide: the app closes the one screen Show me opened (a sheet's own close lands back here), then the guide returns.
  const comeBack = () => { if (onReturn) onReturn(); else setAway(null); };

  const pill = away && createPortal(
    <div className={`gd-coach${overScreen ? ' is-corner' : ''}`} role="status">
      <span className="gd-coach-text">{away.hint}</span>
      <button type="button" className="gd-coach-back" onClick={comeBack}><ChevronLeft size={15} strokeWidth={2.6} />Guide</button>
      <button type="button" className="gd-coach-x" onClick={() => { setAway(null); onClose(); }} aria-label="Close the guide"><X size={15} /></button>
    </div>,
    document.body,
  );

  return (
    <>
      {pill}
      <Overlay open={open && !away} onClose={topic ? goHome : onClose} align="full">
        <div ref={scrollRef} className="gd-page no-scrollbar" onScroll={(e) => { savedScroll.current = e.currentTarget.scrollTop; }}>
          {!topic ? (
            <Home
              name={name}
              facts={facts}
              topics={topics}
              goals={goals}
              goalNode={goalNode}
              byDate={byDate}
              left={left}
              query={query}
              results={results}
              allTopics={[start, ...topics]}
              onQuery={setQuery}
              onClose={onClose}
              onStart={() => openTopic('start')}
              onTopic={openTopic}
              onTry={(id) => showMe(TRY_CARDS[id].show)}
            />
          ) : (
            <TopicPage
              key={topic.id}
              topic={topic}
              facts={facts}
              goalNode={goalNode}
              byDate={byDate}
              flash={flash}
              next={topic.id === 'start' ? topics[0] : topics[topics.findIndex((t) => t.id === topic.id) + 1] ?? null}
              onBack={goHome}
              onClose={onClose}
              onShow={showMe}
              onNext={(id) => { openTopic(id); scrollRef.current?.scrollTo({ top: 0 }); }}
            />
          )}
        </div>
      </Overlay>
    </>
  );
}

function Home({
  name, facts, topics, goalNode, byDate, left, query, results, allTopics, onQuery, onClose, onStart, onTopic, onTry,
}: {
  name?: string | null;
  facts: GuideFacts;
  topics: Topic[];
  goals: GoalNode[];
  goalNode: GoalNode | null;
  byDate: ReadonlyMap<string, number>;
  left: TryId[];
  query: string;
  results: GuideEntry[];
  allTopics: Topic[];
  onQuery: (q: string) => void;
  onClose: () => void;
  onStart: () => void;
  onTopic: (id: string, step?: number | null) => void;
  onTry: (id: TryId) => void;
}) {
  const titleOf = (id: string) => allTopics.find((t) => t.id === id)?.title ?? '';
  return (
    <div className="gd-home">
      <TourSky className="gd-hero">
        <button type="button" className="gd-hero-x" onClick={onClose} aria-label="Close the guide"><X size={18} /></button>
        <div className="gd-hero-top">
          <div>
            <p className="gd-hero-kicker">{name ? `Your guide, ${name}` : 'Your guide'}</p>
            <h1 className="gd-hero-title">Guide</h1>
          </div>
          {facts.countdown && (
            <div className="gd-hero-count">
              <b>{facts.countdown.days}</b>
              <span>{facts.countdown.days === 1 ? 'day' : 'days'} to {facts.countdown.title}</span>
            </div>
          )}
        </div>
        <button type="button" className="gd-start" onClick={onStart}>
          <i aria-hidden><Play size={14} fill="currentColor" /></i>
          <span><b>Start here</b><small>The essentials · 2 min</small></span>
        </button>
      </TourSky>

      <label className="gd-search">
        <Search size={17} aria-hidden />
        <input type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Search the guide" aria-label="Search the guide" enterKeyHint="search" />
        {query && <button type="button" onClick={() => onQuery('')} aria-label="Clear the search"><X size={15} /></button>}
      </label>

      {query.trim() ? (
        <section className="gd-results" aria-label="Results">
          {results.length === 0 ? (
            <p className="gd-empty">Nothing for “{query.trim()}”. Try another word, such as exam, streak or backup.</p>
          ) : results.slice(0, 12).map((r) => (
            <button key={`${r.topic}-${r.step}`} type="button" className="gd-result" onClick={() => onTopic(r.topic, r.step)}>
              <span><b>{r.title}</b><small>{titleOf(r.topic)}</small></span>
              <ChevronRight size={16} aria-hidden />
            </button>
          ))}
        </section>
      ) : (
        <>
          {left.length > 0 && (
            <section className="gd-section">
              <div className="gd-section-head"><h2>Not tried yet</h2><span>{left.length} left</span></div>
              <div className="gd-try no-scrollbar">
                {left.map((id) => (
                  <button key={id} type="button" className="gd-try-card" onClick={() => onTry(id)}>
                    <span className="gd-try-art" aria-hidden><TryArt id={id} facts={facts} byDate={byDate} /></span>
                    <b>{TRY_CARDS[id].title}</b>
                    <small>{TRY_CARDS[id].line}</small>
                    <em>Show me <ChevronRight size={12} strokeWidth={2.6} /></em>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="gd-section">
            <div className="gd-section-head"><h2>Topics</h2></div>
            <div className="gd-tiles">
              {topics.map((t, i) => (
                <button key={t.id} type="button" className="gd-tile" style={{ animationDelay: `${i * 35}ms` }} onClick={() => onTopic(t.id)}>
                  <span className="gd-tile-art" aria-hidden>
                    <TileArt id={t.id} facts={facts} goalNode={goalNode} byDate={byDate} />
                    {t.fresh && <em className="gd-new">New</em>}
                  </span>
                  <span className="gd-tile-text"><b>{t.title}</b><small>{t.line}</small></span>
                </button>
              ))}
            </div>
          </section>
          <p className="gd-foot">Plan it in <b>Goals</b>, do it in <b>Today</b>. The guide is always behind the YouDO logo.</p>
        </>
      )}
    </div>
  );
}

function TopicPage({
  topic, facts, goalNode, byDate, flash, next, onBack, onClose, onShow, onNext,
}: {
  topic: Topic;
  facts: GuideFacts;
  goalNode: GoalNode | null;
  byDate: ReadonlyMap<string, number>;
  flash: number | null;
  next: Topic | null;
  onBack: () => void;
  onClose: () => void;
  onShow: (show: Show) => void;
  onNext: (id: string) => void;
}) {
  return (
    <div className="gd-topic">
      <div className="gd-topbar">
        <button type="button" className="gd-crumb" onClick={onBack}><ChevronLeft size={18} strokeWidth={2.4} />Guide</button>
        <button type="button" className="gd-x" onClick={onClose} aria-label="Close the guide"><X size={17} /></button>
      </div>
      <h1 className="gd-topic-title">{topic.title}{topic.fresh && <em className="gd-new">New</em>}</h1>
      <div className="gd-hero-card"><TopicHero id={topic.id} facts={facts} goalNode={goalNode} byDate={byDate} /></div>
      <ol className="gd-steps">
        {topic.steps.map((s, i) => (
          <li key={s.title} id={`gd-step-${i}`} className={flash === i ? 'is-flash' : ''} style={{ animationDelay: `${80 + i * 45}ms` }}>
            <span className="gd-num">{i + 1}</span>
            <div>
              <h3>{s.title}</h3>
              <p><Rich text={s.text} /></p>
              {(s.where || s.show) && (
                <div className="gd-step-actions">
                  {s.where && <span className="gd-where">{s.where}</span>}
                  {s.show && <button type="button" className="gd-show" onClick={() => onShow(s.show as Show)}>Show me</button>}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {next && (
        <button type="button" className="gd-next" onClick={() => onNext(next.id)}>
          <span><small>Next</small><b>{next.title}</b></span>
          <ChevronRight size={18} aria-hidden />
        </button>
      )}
    </div>
  );
}

// ── Pictures: small pieces of the real screens, with the person's own data ──

function weekBars(byDate: ReadonlyMap<string, number>, today: string): { day: string; ms: number; future: boolean }[] {
  const monday = mondayOfISO(today);
  return Array.from({ length: 7 }, (_, i) => {
    const day = shiftLocalISO(monday, i);
    return { day, ms: byDate.get(day) ?? 0, future: day > today };
  });
}

function MiniWeek({ byDate, barHours, big = false }: { byDate: ReadonlyMap<string, number>; barHours: number; big?: boolean }) {
  const days = weekBars(byDate, todayISO());
  const barMs = barHours * 3_600_000;
  const top = Math.max(barMs * 1.25, ...days.map((d) => d.ms));
  return (
    <div className={`gd-week${big ? ' is-big' : ''}`}>
      <i className="gd-week-bar" style={{ bottom: `${(barMs / top) * 100}%` }} />
      {days.map((d, i) => (
        <span key={d.day} className={d.future ? 'is-future' : d.ms >= barMs ? 'is-met' : ''}>
          <i style={{ height: `${d.future ? 6 : Math.max(6, (d.ms / top) * 100)}%` }} />
          {big && <small>{'MTWTFSS'[i]}</small>}
        </span>
      ))}
    </div>
  );
}

const STAR_SPOTS: [number, number][] = [
  [12, 22], [26, 48], [38, 16], [51, 36], [63, 12], [74, 44], [86, 20], [20, 70], [44, 62], [68, 72], [90, 60], [8, 50], [57, 52], [31, 30], [80, 34], [47, 80],
];

function MiniSky({ facts, big = false }: { facts: GuideFacts; big?: boolean }) {
  const lit = Math.min(STAR_SPOTS.length, Math.max(0, Math.round((facts.stars / 36) * STAR_SPOTS.length)));
  const progress = Math.min(1, facts.todayMs / (facts.barHours * 3_600_000));
  return (
    <div className={`gd-sky${big ? ' is-big' : ''}`}>
      {STAR_SPOTS.map(([x, y], i) => (
        <i key={i} className={i < lit ? 'is-lit' : ''} style={{ left: `${x}%`, top: `${y}%` }} />
      ))}
      <svg className="gd-sky-ring" viewBox="0 0 40 40" aria-hidden>
        <circle cx="20" cy="20" r="16" />
        <circle cx="20" cy="20" r="16" pathLength={100} strokeDasharray={`${progress * 100} 100`} />
      </svg>
      {big && (
        <div className="gd-sky-text">
          <small>Today’s sky</small>
          <b>{facts.stars} {facts.stars === 1 ? 'star' : 'stars'}</b>
          <span>{hoursLabel(facts.todayMs)} of your {barLabel(facts.barHours)} bar{facts.streak > 0 ? ` · 🔥 ${facts.streak}` : ''}</span>
        </div>
      )}
    </div>
  );
}

function MiniTree({ goalNode, big = false }: { goalNode: GoalNode | null; big?: boolean }) {
  if (!goalNode) {
    return (
      <div className={`gd-tree${big ? ' is-big' : ''}`}>
        <p className="is-root"><i />Your exam</p>
        <p style={{ marginLeft: 14 }}><i />A subject</p>
        <p style={{ marginLeft: 28 }}><i />A chapter</p>
      </div>
    );
  }
  const rows: { title: string; depth: number; count?: number }[] = [{ title: goalNode.title, depth: 0 }];
  for (const subject of goalNode.children.slice(0, big ? 3 : 2)) {
    rows.push({ title: subject.title, depth: 1, count: subject.children.length });
    if (big) for (const chapter of subject.children.slice(0, 2)) rows.push({ title: chapter.title, depth: 2 });
  }
  return (
    <div className={`gd-tree${big ? ' is-big' : ''}`}>
      {rows.map((r, i) => (
        <p key={`${r.title}-${i}`} className={r.depth === 0 ? 'is-root' : ''} style={{ marginLeft: r.depth * 14 }}>
          <i />
          <span>{r.title}</span>
          {r.count !== undefined && big && <small>{r.count}</small>}
        </p>
      ))}
    </div>
  );
}

function MiniRoad({ facts, big = false }: { facts: GuideFacts; big?: boolean }) {
  const end = facts.exam?.end ?? facts.countdown?.end ?? null;
  // Small: one word a stop. Big: the real dates and times.
  const stops = [
    { label: big && end ? dayMonth(shiftLocalISO(end, -1)) : 'Before', sub: 'Evening before, 7 pm', mark: '☾' },
    { label: big && end ? dayMonth(end) : 'Exam', sub: 'Exam morning, 7 am', mark: '☀' },
    { label: big && end ? dayMonth(end) : 'After', sub: 'That evening, 7 pm', mark: '◐' },
    { label: big && facts.exam?.resultDate ? dayMonth(facts.exam.resultDate) : 'Result', sub: facts.exam?.resultDate ? 'Result day, 10 am' : 'Not known yet: every 2 weeks', mark: '★' },
  ].filter((_, i) => big || i !== 2);
  return (
    <div className={`gd-road${big ? ' is-big' : ''}`}>
      {big && (
        <div className="gd-road-head">
          <small>{facts.exam ? `Your road · ${facts.exam.title}` : 'An exam’s road'}</small>
          <b>{facts.exam && facts.countdown ? `${facts.countdown.days} ${facts.countdown.days === 1 ? 'day' : 'days'} to ${dayMonth(facts.exam.end)}` : 'Four days YouDO looks after'}</b>
        </div>
      )}
      <div className="gd-road-line">
        {stops.map((s) => (
          <span key={s.sub}>
            <i>{s.mark}</i>
            <b>{s.label}</b>
            {big && <small>{s.sub}</small>}
          </span>
        ))}
      </div>
    </div>
  );
}

function MiniMedal({ big = false }: { big?: boolean }) {
  return (
    <div className={`gd-medal-wrap${big ? ' is-big' : ''}`}>
      <div className="gd-medal"><small>AIR</small><b>318</b></div>
      {big && <p>Example · your rank or “I made it”, your hours and streak</p>}
    </div>
  );
}

function MiniChat() {
  return (
    <div className="gd-chat">
      <p><i>M</i><span>done ch 4 🎉</span></p>
      <p className="is-me"><span>same, 3h today</span></p>
      <p><i>K</i><span>room at 9?</span></p>
    </div>
  );
}

function MiniSync({ facts, big = false }: { facts: GuideFacts; big?: boolean }) {
  return (
    <div className={`gd-sync${big ? ' is-big' : ''}`}>
      <span className="gd-sync-ends"><i className="is-phone" /><em /><i className="is-cloud" /></span>
      {big && <p>{facts.sittings > 0 ? <><b>{facts.sittings}</b> focus {facts.sittings === 1 ? 'sitting' : 'sittings'} kept{facts.firstDay ? ` since ${fullDate(facts.firstDay)}` : ''}</> : 'Your sittings will be kept here for good'}</p>}
    </div>
  );
}

function MiniSettings() {
  return (
    <div className="gd-set">
      <p><span>Scene</span><i className="gd-swatches"><b /><b /><b /></i></p>
      <p><span>Focus sound</span><small>Rain</small></p>
      <p><span>Exam days</span><i className="gd-toggle" /></p>
    </div>
  );
}

function MiniToday({ facts }: { facts: GuideFacts }) {
  return (
    <div className="gd-today">
      <p className="is-done"><i />Read chapter</p>
      <p className="is-now"><i />Practice set</p>
      <p className="is-quick"><i />Water · reminder</p>
      {facts.backlog > 0 && <em>{facts.backlog} in Backlog</em>}
    </div>
  );
}

function MiniFlow() {
  return (
    <div className="gd-flow">
      {['Goals', 'Today', 'Focus', 'Calendar'].map((label, i) => (
        <span key={label} style={{ animationDelay: `${i * 120}ms` }}><b>{i + 1}</b>{label}</span>
      ))}
    </div>
  );
}

function TileArt({ id, facts, goalNode, byDate }: { id: string; facts: GuideFacts; goalNode: GoalNode | null; byDate: ReadonlyMap<string, number> }) {
  switch (id) {
    case 'plan': return <MiniTree goalNode={goalNode} />;
    case 'focus': return <MiniSky facts={facts} />;
    case 'today': return <MiniToday facts={facts} />;
    case 'calendar': return <MiniWeek byDate={byDate} barHours={facts.barHours} />;
    case 'exam': return <MiniRoad facts={facts} />;
    case 'poster': return <MiniMedal />;
    case 'hub': return <MiniChat />;
    case 'data': return <MiniSync facts={facts} />;
    default: return <MiniSettings />;
  }
}

function TopicHero({ id, facts, goalNode, byDate }: { id: string; facts: GuideFacts; goalNode: GoalNode | null; byDate: ReadonlyMap<string, number> }) {
  switch (id) {
    case 'start': return <MiniFlow />;
    case 'plan': return <MiniTree goalNode={goalNode} big />;
    case 'focus': return <MiniSky facts={facts} big />;
    case 'today': return <MiniToday facts={facts} />;
    case 'calendar': return (
      <div className="gd-week-hero">
        <small>This week</small>
        <b>{hoursLabel(facts.weekMs)}</b>
        <MiniWeek byDate={byDate} barHours={facts.barHours} big />
      </div>
    );
    case 'exam': return <MiniRoad facts={facts} big />;
    case 'poster': return <MiniMedal big />;
    case 'hub': return <MiniChat />;
    case 'data': return <MiniSync facts={facts} big />;
    default: return <MiniSettings />;
  }
}

function TryArt({ id, facts, byDate }: { id: TryId; facts: GuideFacts; byDate: ReadonlyMap<string, number> }): ReactNode {
  switch (id) {
    case 'ambient': return <span className="gd-clock">42<i>:</i>18</span>;
    case 'week': return <MiniWeek byDate={byDate} barHours={facts.barHours} />;
    case 'exam': return <MiniRoad facts={facts} />;
    case 'reminder': return <MiniToday facts={{ ...facts, backlog: 0 }} />;
    case 'sound': return <span className="gd-wave">{Array.from({ length: 9 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 90}ms` }} />)}</span>;
    default: return <MiniMedal />;
  }
}

/** Ring an element once its screen has drawn it (tabs and sheets load lazily). */
function ringWhenReady(selector: string) {
  let tries = 0;
  const timer = window.setInterval(() => {
    tries += 1;
    const target = document.querySelector<HTMLElement>(selector);
    if (!target && tries < 40) return;
    window.clearInterval(timer);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target.dataset.guideRing = '';
    window.setTimeout(() => { delete target.dataset.guideRing; }, 5000);
  }, 120);
}
