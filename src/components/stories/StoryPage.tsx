import { useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useStore } from '../../store';
import { goalFromPlan, hoursLabel, planGoalTitle, rankLabel, storyStreak, type PlanNode, type PublicStory } from '../../lib/successStories';
import { countPlanUse, loadStoryPlan } from '../../lib/successStoriesApi';
import Overlay from '../Overlay';
import { HubAvatar } from '../hub/HubParts';
import PlanTree from './PlanTree';
import StreakBox from './StreakBox';
import PullQuote from './PullQuote';
import './stories.css';

/**
 * One story on its own page: who and their rank's medal, their line, the
 * journey (hours, days, the streak with its daily bar), and their plan as a
 * tree with Use this plan pinned at the bottom (a copy in your Goals: no
 * dates, nothing done; counted once).
 */
export default function StoryPage({ story, back, tagLabels = [], onClose }: {
  story: PublicStory;
  back: string;
  tagLabels?: string[];
  onClose: () => void;
}) {
  const { addGoalRoot } = useStore();
  const [plan, setPlan] = useState<PlanNode[] | null | undefined>(undefined);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadStoryPlan(story.id)
      .then((p) => { if (live) setPlan(p); })
      .catch(() => { if (live) setPlan(null); });
    return () => { live = false; };
  }, [story.id]);

  const use = () => {
    if (!plan || added) return;
    try {
      addGoalRoot(goalFromPlan(plan, planGoalTitle(story)));
      setAdded(true);
      if (!story.mine) void countPlanUse(story.id);
    } catch {
      setError('Could not add the plan. Try again.');
    }
  };
  const medal = story.rankChecked && story.rank;
  const canUse = Boolean(plan) && !story.mine;

  return (
    <Overlay open onClose={onClose} align="full" screen>
      <div className={`sh-page ${canUse ? 'has-bar' : ''}`}>
        <header className="sh-hero">
          <button type="button" className="sh-nav" onClick={onClose}><ChevronLeft size={22} /> {back}</button>
          <div className="sp-top">
            <HubAvatar url={story.avatarUrl} name={story.firstName} backer={story.backer} size="lg" />
            <div className="sp-who">
              <h1>{story.firstName}</h1>
              <span>Cleared {story.exam}</span>
              {story.rankChecked && <span className="ss-ok">✓ Rank checked</span>}
            </div>
            {medal && (
              <span className="sh-medal sp-medal" aria-label={rankLabel(story.rank as number)}>
                <span><small>AIR</small><b>{(story.rank as number).toLocaleString('en-IN')}</b></span>
              </span>
            )}
          </div>
          {story.line && <PullQuote line={story.line} name={story.firstName} />}
        </header>

        {(story.focusMinutes > 0 || story.days > 0 || storyStreak(story)) && <>
        <div className="sh-sec"><h2>The journey</h2></div>
        <div className="sp-grid">
          {story.focusMinutes > 0 && <div className="sp-tile"><b>{hoursLabel(story.focusMinutes)}</b><span>focused</span></div>}
          {story.days > 0 && <div className="sp-tile"><b>{story.days}</b><span>{story.days === 1 ? 'day studied' : 'days studied'}</span></div>}
          <div className="sp-wide"><StreakBox story={story} /></div>
        </div>
        </>}
        {tagLabels.length > 0 && <div className="sp-tags">{tagLabels.map((t) => <span key={t}>{t}</span>)}</div>}

        <div className="sh-sec"><h2>{story.mine ? 'Your plan' : `${story.firstName}'s plan`}</h2>{plan && <span>Tap a chapter for its steps</span>}</div>
        {plan === undefined && <p className="ss-empty" role="status">Loading the plan…</p>}
        {plan && <div className="sp-plan"><PlanTree plan={plan} title={story.exam} /></div>}
        {plan === null && <p className="ss-empty">{story.mine ? 'You didn\'t share a plan with this story.' : `${story.firstName} didn't share a plan with this story.`}</p>}
        {plan && story.mine && <p className="ss-fine" style={{ textAlign: 'center', marginTop: 12 }}>This is how others see your story. They can copy this plan into their Goals.</p>}
        {error && <p className="ss-error" role="alert">{error}</p>}

        {canUse && (
          <div className="sp-bar">
            <button type="button" className="ss-main" disabled={added} onClick={use}>{added ? '✓ Added to your Goals' : 'Use this plan'}</button>
            <p className="ss-fine" style={{ textAlign: 'center', margin: '8px 0 0' }}>
              {added ? 'Find it under Goals. Set your own dates there.' : `Adds “${planGoalTitle(story)}” to your Goals. Set your own dates after.`}
            </p>
          </div>
        )}
      </div>
    </Overlay>
  );
}
