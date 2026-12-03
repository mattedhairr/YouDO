import { useEffect, useMemo, useState } from 'react';
import { markTried } from '../../lib/guideTried';
import { ChevronLeft } from 'lucide-react';
import { hoursLabel, rankLabel, storyStreakShort, storyStreakStrip, type PublicStory, type StoryTag } from '../../lib/successStories';
import { loadStoriesPage, loadStoriesPreview, type StoriesPreview } from '../../lib/successStoriesApi';
import { requestAccountAccess } from '../../lib/storageKeys';
import Overlay from '../Overlay';
import { HubAvatar } from '../hub/HubParts';
import StoryPage from './StoryPage';
import PullQuote from './PullQuote';
import './stories.css';

const LEAD = 'Aspirants who planned with YouDO: their hours, their streaks, and the plans that got them there.';
/** "UPSC" from "UPSC CSE 2027": the label on a plan card. */
const examWord = (exam: string) => (exam.trim().split(/\s+/)[0] ?? '').slice(0, 12).toUpperCase();
// No hours yet (only possible in a test) shows no "· 0m".
const totalHours = (list: { focusMinutes: number }[]) => {
  const minutes = list.reduce((sum, s) => sum + s.focusMinutes, 0);
  return minutes > 0 ? hoursLabel(minutes) : undefined;
};

type Lite = { firstName: string; exam: string; focusMinutes: number; days: number; bestStreak: number; streakMinBar: number | null; streakMaxBar: number | null; rank?: number; avatarUrl?: string; backer?: boolean };

function Hero({ count, hours, faces, onBack }: { count: number; hours?: string; faces: Lite[]; onBack: () => void }) {
  return (
    <header className="sh-hero">
      <button type="button" className="sh-nav" onClick={onBack}><ChevronLeft size={22} /> Hub</button>
      <p className="sh-eyebrow">Success stories</p>
      <h1 className="sh-big">They planned it.<br /><em>They made it.</em></h1>
      <p className="sh-lead">{LEAD}</p>
      {count > 0 && (
        <div className="sh-faces">
          <span className="sh-face-row" aria-hidden>
            {faces.slice(0, 5).map((s, i) => <HubAvatar key={i} url={s.avatarUrl} name={s.firstName} size="sm" backer={s.backer} />)}
          </span>
          <b>{count} {count === 1 ? 'story' : 'stories'}{hours ? ` · ${hours}` : ''}</b>
        </div>
      )}
    </header>
  );
}

/** The newest story, big: who, a gold medal with a checked rank, their line, and one strip of numbers. */
function Spotlight({ story, onOpen }: { story: PublicStory; onOpen: () => void }) {
  const streak = storyStreakStrip(story);
  const medal = story.rankChecked && story.rank;
  return (
    <article className="sh-spot">
      <div className="sh-spot-head">
        <HubAvatar url={story.avatarUrl} name={story.firstName} backer={story.backer} />
        <div className="sh-spot-id">
          <b>{story.firstName}</b>
          <span>Cleared {story.exam}</span>
          {story.rankChecked && <span className="ss-ok">✓ Rank checked</span>}
        </div>
        {medal
          ? <span className="sh-medal is-small" aria-label={rankLabel(story.rank as number)}><span><small>AIR</small><b>{(story.rank as number).toLocaleString('en-IN')}</b></span></span>
          : <span className="sh-cleared">Cleared</span>}
      </div>
      {story.line && <PullQuote line={story.line} name={story.firstName} />}
      {(story.focusMinutes > 0 || story.days > 0 || streak) && <div className="sh-strip">
        {story.focusMinutes > 0 && <div><b>{hoursLabel(story.focusMinutes)}</b><span>focused</span></div>}
        {story.days > 0 && <div><b>{story.days}</b><span>{story.days === 1 ? 'day' : 'days'}</span></div>}
        {streak && <div><b><span aria-hidden>🔥 </span>{streak.value}</b><span>{streak.label}</span></div>}
      </div>}
      <button type="button" className="sh-btn" onClick={onOpen}>
        {story.mine ? 'See your story ›' : story.plan ? `Read ${story.firstName}'s plan ›` : `Read ${story.firstName}'s story ›`}
      </button>
    </article>
  );
}

/** A plan to copy: its exam, whose, and its shape as small bars (one per subject, by its chapters). */
function PlanCard({ story, onOpen }: { story: PublicStory; onOpen: () => void }) {
  const shape = story.plan?.shape?.length ? story.plan.shape : [1];
  const most = Math.max(1, ...shape);
  return (
    <button type="button" className="sh-plan" onClick={onOpen}>
      <span className="sh-plan-ex">{examWord(story.exam)}</span>
      <b>{story.firstName}'s plan</b>
      <span className="sh-bars" aria-hidden>{shape.map((n, i) => <i key={i} style={{ width: `${30 + (70 * n) / most}%` }} />)}</span>
      <span className="sh-plan-m">
        {story.plan ? `${story.plan.parts} ${story.plan.parts === 1 ? 'subject' : 'subjects'} · ${story.plan.items} ch.` : ''}
        <em>Use ›</em>
      </span>
    </button>
  );
}

function Row({ story, onOpen }: { story: Lite; onOpen?: () => void }) {
  const body = (
    <>
      <HubAvatar url={story.avatarUrl} name={story.firstName} backer={story.backer} />
      <span className="sh-row-mid">
        <b>{story.firstName}</b>
        <span>{[story.exam, story.focusMinutes > 0 ? hoursLabel(story.focusMinutes) : '', storyStreakShort(story)].filter(Boolean).join(' · ')}</span>
      </span>
      {story.rank
        ? <span className="sh-row-rank"><small>AIR</small><b>{story.rank.toLocaleString('en-IN')}</b></span>
        : <span className="sh-row-cleared">Cleared</span>}
    </>
  );
  return onOpen ? <button type="button" className="sh-row" onClick={onOpen}>{body}</button> : <div className="sh-row">{body}</div>;
}

/**
 * The Hub's Success stories page. Signed in: a header, the newest story in
 * the spotlight, plans to copy, then every story with the team's tags as
 * filters. Signed out: the header, a blurred list and an invitation.
 */
export default function StoriesHub({ signedIn, onClose }: { signedIn: boolean; onClose: () => void }) {
  const [data, setData] = useState<{ tags: StoryTag[]; stories: PublicStory[] } | null>(null);
  const [preview, setPreview] = useState<StoriesPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [open, setOpen] = useState<PublicStory | null>(null);
  useEffect(() => { markTried('stories'); }, []);

  useEffect(() => {
    let live = true;
    setError(null);
    const load = signedIn
      ? loadStoriesPage().then((d) => { if (live) setData(d); })
      : loadStoriesPreview().then((p) => { if (live) setPreview(p); });
    load.catch((err) => { if (live) setError(err instanceof Error ? err.message : 'Could not load the stories.'); });
    return () => { live = false; };
  }, [signedIn]);

  const tagName = useMemo(() => new Map((data?.tags ?? []).map((t) => [t.id, t.label])), [data]);
  const stories = data?.stories ?? [];
  const chips = (data?.tags ?? []).filter((t) => t.onTop);
  const shown = stories.filter((s) => !filter || s.tags.includes(filter));
  const plans = stories.filter((s) => s.plan && !s.mine);
  const labels = (s: PublicStory) => s.tags.map((id) => tagName.get(id)).filter((x): x is string => Boolean(x));
  const lite = (s: PublicStory): Lite => ({ ...s, rank: s.rankChecked ? s.rank : undefined });

  return (
    <Overlay open onClose={onClose} align="full" screen>
      <div className="sh-page">
        {signedIn ? (
          <>
            <Hero count={stories.length} hours={totalHours(stories)} faces={stories.map(lite)} onBack={onClose} />
            {!data && !error && <p className="ss-empty" role="status">Loading stories…</p>}
            {data && stories.length === 0 && (
              <p className="ss-empty">No stories yet. When someone who planned with YouDO makes it and shares their story, it shows here.</p>
            )}
            {stories[0] && (
              <>
                <div className="sh-sec"><h2>Spotlight</h2><span>Newest</span></div>
                <Spotlight story={stories[0]} onOpen={() => setOpen(stories[0])} />
              </>
            )}
            {plans.length > 0 && (
              <>
                <div className="sh-sec"><h2>Plans you can copy</h2><span>{plans.length}</span></div>
                <div className="sh-rail">{plans.map((s) => <PlanCard key={s.id} story={s} onOpen={() => setOpen(s)} />)}</div>
              </>
            )}
            {stories.length > 0 && (
              <>
                <div className="sh-sec"><h2>All stories</h2><span>{shown.length}</span></div>
                {chips.length > 0 && (
                  <div className="sh-chips" role="group" aria-label="Filter by tag">
                    <button type="button" className={`ss-chip ${filter === null ? 'is-on' : ''}`} aria-pressed={filter === null} onClick={() => setFilter(null)}>All</button>
                    {chips.map((t) => (
                      <button key={t.id} type="button" className={`ss-chip ${filter === t.id ? 'is-on' : ''}`} aria-pressed={filter === t.id} onClick={() => setFilter(t.id)}>{t.label}</button>
                    ))}
                  </div>
                )}
                {shown.length === 0
                  ? <p className="ss-empty">No stories with this tag yet.</p>
                  : <div className="sh-list">{shown.map((s) => <Row key={s.id} story={lite(s)} onOpen={() => setOpen(s)} />)}</div>}
              </>
            )}
          </>
        ) : (
          <>
            <Hero count={preview?.total ?? 0} faces={preview?.stories ?? []} onBack={onClose} />
            <div className="sh-sec"><h2>All stories</h2><span>{preview?.total ?? ''}</span></div>
            <div className="ss-gate">
              <div className="ss-ghosts sh-list" aria-hidden>
                {(preview?.stories.length ? preview.stories : GHOSTS).map((s, i) => <Row key={i} story={s} />)}
              </div>
              <div className="ss-card ss-gate-card">
                <b>Read how they did it</b>
                <p>Their stories and the plans they used, ready to copy into your goals. Plus study rooms and your exam's chat.</p>
                <button type="button" className="ss-main" onClick={() => { onClose(); requestAccountAccess(); }}>Create a free account</button>
                <button type="button" className="ss-ghost" onClick={() => { onClose(); requestAccountAccess(); }}>I have an account · Sign in</button>
              </div>
            </div>
          </>
        )}
        {error && <p className="ss-error" role="alert">{error}</p>}
      </div>
      {open && <StoryPage story={open} back="Success stories" tagLabels={labels(open)} onClose={() => setOpen(null)} />}
    </Overlay>
  );
}

/** Shapes behind the guest's invitation, blurred, when there are no stories yet. */
const GHOSTS: Lite[] = [
  { firstName: 'Aspirant', exam: 'their exam', focusMinutes: 24000, days: 96, bestStreak: 41, streakMinBar: 4, streakMaxBar: 4 },
  { firstName: 'Aspirant', exam: 'their exam', focusMinutes: 18600, days: 88, bestStreak: 21, streakMinBar: 3, streakMaxBar: 3 },
  { firstName: 'Aspirant', exam: 'their exam', focusMinutes: 31200, days: 142, bestStreak: 58, streakMinBar: 5, streakMaxBar: 5 },
];
