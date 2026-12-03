import type { ReactNode } from 'react';
import { hoursLabel, storyHeadline } from '../../lib/successStories';
import { HubAvatar } from '../hub/HubParts';
import './stories.css';

/** A picture: their photo or emoji, drawn as everywhere else in YouDO (gold ring for a backer). */
export function StoryAvatar({ src, gold, name }: { src?: string; gold?: boolean; name?: string }) {
  return <HubAvatar url={src} name={name} backer={gold} />;
}

export interface StoryCardData {
  firstName: string;
  exam: string;
  avatarUrl?: string;
  backer?: boolean;
  focusMinutes: number;
  days: number;
  bestStreak: number;
  line?: string;
  rank?: number;
  rankChecked?: boolean;
}

/**
 * One story: who, "Cleared <exam> · AIR 318" (the rank only once checked,
 * unless `showRank`), their hours, days and best streak, and their line.
 * `name` adds to the name line (the team's @username), `extra` goes below.
 */
export default function StoryCard({ story, showRank, name, badge, extra, onOpen, bare }: {
  story: StoryCardData;
  showRank?: boolean;
  name?: ReactNode;
  badge?: ReactNode;
  extra?: ReactNode;
  onOpen?: () => void;
  /** Without its own card (inside another box). */
  bare?: boolean;
}) {
  const body = (
    <>
      <div className="ss-who">
        <StoryAvatar src={story.avatarUrl} gold={story.backer} name={story.firstName} />
        <div>
          <span className="ss-name">
            {story.firstName || 'Someone'}
            {name}
            {story.rankChecked && story.rank ? <span className="ss-ok">✓ Rank checked</span> : null}
          </span>
          <span className="ss-head">{storyHeadline(story, showRank ?? Boolean(story.rankChecked))}</span>
        </div>
        {badge}
      </div>
      <div className="ss-nums">
        {story.focusMinutes > 0 && <span><b>{hoursLabel(story.focusMinutes)}</b>focused</span>}
        {story.days > 0 && <span><b>{story.days}</b>{story.days === 1 ? 'day' : 'days'}</span>}
        {story.bestStreak > 1 && <span><b>{story.bestStreak}</b>day streak</span>}
      </div>
      {story.line ? <p className="ss-line">“{story.line}”</p> : null}
      {extra}
    </>
  );
  return onOpen
    ? <button type="button" className="ss-card" onClick={onOpen}>{body}</button>
    : <div className={bare ? undefined : 'ss-card'}>{body}</div>;
}
