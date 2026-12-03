import { useCallback, useEffect, useState } from 'react';
import type { MyStory } from '../../lib/successStories';
import { loadMyStories } from '../../lib/successStoriesApi';

/**
 * Your stories, loaded once per account and shared by every screen that shows
 * one (the Exam journey, You made it, the sheets). `put` and `drop` keep it
 * current after a change.
 */
let cache: { userId: string; stories: MyStory[] } | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((fn) => fn());

async function load(userId: string): Promise<void> {
  if (!loading) {
    loading = loadMyStories()
      .then((stories) => { cache = { userId, stories }; })
      .catch(() => { cache = cache?.userId === userId ? cache : null; })
      .finally(() => { loading = null; tell(); });
  }
  return loading;
}

export function putMyStory(userId: string, story: MyStory): void {
  const others = cache?.userId === userId ? cache.stories.filter((s) => s.id !== story.id && s.goalKey !== story.goalKey) : [];
  cache = { userId, stories: [story, ...others] };
  tell();
}

export function dropMyStory(userId: string, id: string): void {
  if (cache?.userId !== userId) return;
  cache = { userId, stories: cache.stories.filter((s) => s.id !== id) };
  tell();
}

/**
 * The story shared from this goal: undefined while loading (or signed out, or
 * offline), null when there is none.
 */
export function useMyStory(goalId: string, userId: string | null | undefined): { story: MyStory | null | undefined; reload: () => void } {
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  // Each screen that shows it asks again (what's known shows meanwhile), so the team's answer appears without a restart.
  useEffect(() => {
    if (userId) void load(userId);
  }, [userId]);
  const reload = useCallback(() => { if (userId) void load(userId); }, [userId]);
  if (!userId || cache?.userId !== userId) return { story: undefined, reload };
  return { story: cache.stories.find((s) => s.goalKey === goalId) ?? null, reload };
}
