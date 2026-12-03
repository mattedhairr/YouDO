import { storyStreak } from '../../lib/successStories';
import './stories.css';

/** The best streak with its daily bar, as on the poster. */
export default function StreakBox({ story }: { story: { bestStreak: number; streakMinBar: number | null; streakMaxBar: number | null } }) {
  const streak = storyStreak(story);
  if (!streak) return null;
  return (
    <div className="sh-streak">
      <span className="sh-streak-fire" aria-hidden>🔥</span>
      <span>
        <b>{streak.title}</b>
        <span>{streak.body}</span>
        {story.streakMaxBar !== null && <small>The daily bar: the least they aimed to study each day</small>}
      </span>
    </div>
  );
}
