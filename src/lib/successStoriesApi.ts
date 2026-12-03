import { supabase } from './supabase';
import {
  cleanPlan, fitSize, parseAdminStory, parseMyStory, parsePublicStory, parseTags, PROOF_MAX_BYTES,
  type AdminStory, type MyStory, type PlanNode, type PublicStory, type StoryTag,
} from './successStories';

/** Server calls for success stories (supabase/success_stories.sql). */

const BUCKET = 'story-proofs';

function friendly(error: { message?: string; code?: string } | null, fallback: string): Error {
  const message = error?.message ?? '';
  if (/could not find the function|does not exist|schema cache/i.test(message)) return new Error('Success stories need a server update first.');
  // The server's own words are written for people (e.g. "Add 1 or 2 result screenshots").
  if (message && message.length < 120 && !/violates|syntax|permission denied|jwt|fetch/i.test(message)) return new Error(message);
  return new Error(fallback);
}

async function call<T>(fn: string, args: Record<string, unknown> | undefined, fallback: string): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw friendly(error, fallback);
  return data as T;
}

const list = (raw: unknown) => (Array.isArray(raw) ? raw : []);
const paths = (raw: unknown) => list(raw).filter((p): p is string => typeof p === 'string');

/** Deletes screenshots the server no longer uses. Best effort: a file left behind is only space. */
export async function removeProofs(files: string[]): Promise<void> {
  if (!files.length) return;
  try { await supabase.storage.from(BUCKET).remove(files); } catch { /* best effort */ }
}

/* ─── Yours ─── */

export async function loadMyStories(): Promise<MyStory[]> {
  const data = await call<Record<string, unknown>>('my_success_stories', undefined, 'Could not load your stories.');
  void removeProofs(paths(data?.removed));
  return list(data?.stories).map(parseMyStory).filter((s): s is MyStory => s !== null);
}

export interface StoryDraft {
  goalKey: string;
  firstName: string;
  exam: string;
  focusMinutes: number;
  days: number;
  bestStreak: number;
  streakMinBar: number | null;
  streakMaxBar: number | null;
  line: string;
  plan: PlanNode[] | null;
  rank: number | null;
  proofs: string[];
  resultName: string;
  reply?: string;
}

export async function submitStory(draft: StoryDraft): Promise<MyStory> {
  const data = await call<Record<string, unknown>>('submit_success_story', {
    payload: {
      goal_key: draft.goalKey,
      first_name: draft.firstName,
      exam: draft.exam,
      focus_minutes: Math.round(draft.focusMinutes),
      days: Math.round(draft.days),
      best_streak: Math.round(draft.bestStreak),
      streak_min_bar: draft.streakMinBar,
      streak_max_bar: draft.streakMaxBar,
      line: draft.line,
      plan: draft.plan,
      rank: draft.rank,
      proofs: draft.rank ? draft.proofs : [],
      result_name: draft.rank ? draft.resultName : '',
      reply: draft.reply ?? '',
    },
  }, 'Could not send your story. Check your connection and try again.');
  void removeProofs(paths(data?.removed));
  const story = parseMyStory(data?.story);
  if (!story) throw new Error('Could not send your story.');
  return story;
}

export async function replyToStory(id: string, body: string): Promise<MyStory> {
  const story = parseMyStory(await call('reply_success_story', { story: id, body }, 'Could not send your reply.'));
  if (!story) throw new Error('Could not send your reply.');
  return story;
}

export async function withdrawStory(id: string): Promise<void> {
  const data = await call<Record<string, unknown>>('withdraw_success_story', { story: id }, 'Could not take it back.');
  await removeProofs(paths(data?.removed));
}

/* ─── Screenshots ─── */

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return image;
  } finally {
    // Decoded: the address is no longer needed.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/** Shrinks a result screenshot on the phone: at most 1600 px and about 500 KB, WebP (JPEG if the phone can't). */
export async function compressProof(file: Blob): Promise<Blob> {
  const image = await loadImage(file);
  for (const max of [1600, 1280, 1000]) {
    const size = fitSize(image.naturalWidth, image.naturalHeight, max);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) break;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, size.width, size.height);
    for (const quality of [0.8, 0.65, 0.5]) {
      const webp = await toBlob(canvas, 'image/webp', quality);
      const blob = webp && webp.type === 'image/webp' ? webp : await toBlob(canvas, 'image/jpeg', quality + 0.05);
      if (blob && blob.size <= PROOF_MAX_BYTES) return blob;
    }
  }
  throw new Error('This picture is too big. Try a screenshot instead of a photo.');
}

/** Uploads a shrunk screenshot into your own folder and returns its path. */
export async function uploadProof(userId: string, blob: Blob): Promise<string> {
  const extension = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
  if (error) throw new Error(/bucket not found/i.test(error.message) ? 'Success stories need a server update first.' : 'Could not upload the screenshot. Check your connection and try again.');
  return path;
}

/** Short-lived addresses to look at screenshots (yours, or any for the team). */
export async function proofUrls(files: string[]): Promise<Record<string, string>> {
  if (!files.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(files, 600);
  const out: Record<string, string> = {};
  for (const item of data ?? []) if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  return out;
}

/* ─── Readers ─── */

export async function loadStoriesPage(): Promise<{ tags: StoryTag[]; stories: PublicStory[] }> {
  const data = await call<Record<string, unknown>>('success_stories_page', undefined, 'Could not load the stories.');
  return { tags: parseTags(data?.tags), stories: list(data?.stories).map(parsePublicStory).filter((s): s is PublicStory => s !== null) };
}

export interface StoriesPreview {
  total: number;
  stories: { firstName: string; exam: string; focusMinutes: number; days: number; bestStreak: number; streakMinBar: number | null; streakMaxBar: number | null; rank?: number }[];
}

export async function loadStoriesPreview(): Promise<StoriesPreview> {
  const data = await call<Record<string, unknown>>('success_stories_preview', undefined, 'Could not load the stories.');
  return {
    total: typeof data?.total === 'number' ? data.total : 0,
    stories: list(data?.stories).map((raw) => {
      const s = parsePublicStory({ ...(raw as object), id: 'preview' });
      return s ? { firstName: s.firstName, exam: s.exam, focusMinutes: s.focusMinutes, days: s.days, bestStreak: s.bestStreak, streakMinBar: s.streakMinBar, streakMaxBar: s.streakMaxBar, rank: s.rank } : null;
    }).filter((s): s is NonNullable<typeof s> => s !== null),
  };
}

export async function loadStoryPlan(id: string): Promise<PlanNode[] | null> {
  return cleanPlan(await call('success_story_plan', { story: id }, 'Could not load the plan.'));
}

export async function countPlanUse(id: string): Promise<void> {
  try { await supabase.rpc('count_success_story_use', { story: id }); } catch { /* a count is never worth an error */ }
}

/* ─── The team ─── */

export async function loadAdminStories(): Promise<{ stories: AdminStory[]; tags: StoryTag[] }> {
  const data = await call<Record<string, unknown>>('admin_success_stories', undefined, 'Could not load the stories.');
  void removeProofs(paths(data?.removed));
  return { stories: list(data?.stories).map(parseAdminStory).filter((s): s is AdminStory => s !== null), tags: parseTags(data?.tags) };
}

export async function reviewStory(id: string, decision: 'approve' | 'ask' | 'decline', options: { note?: string; reasons?: string[]; exam?: string; keepRank?: boolean } = {}): Promise<void> {
  const data = await call<Record<string, unknown>>('admin_review_success_story', {
    story: id, decision, note: options.note ?? '', reasons: options.reasons ?? [], exam_name: options.exam ?? null, keep_rank: options.keepRank ?? true,
  }, 'Could not save that. Try again.');
  await removeProofs(paths(data?.removed));
}

export const hideStory = (id: string, hide: boolean) => call<void>('admin_hide_success_story', { story: id, hide }, 'Could not save that.');
export const saveStoryTag = (id: string | null, label: string, onTop: boolean) => call<string>('admin_save_success_story_tag', { tag: id, tag_label: label, show_on_top: onTop }, 'Could not save the tag.');
export const deleteStoryTag = (id: string) => call<void>('admin_delete_success_story_tag', { tag: id }, 'Could not delete the tag.');
export const orderStoryTags = (ids: string[]) => call<void>('admin_order_success_story_tags', { tags: ids }, 'Could not save the order.');
export const setStoryTags = (id: string, tags: string[]) => call<void>('admin_set_success_story_tags', { story: id, tags }, 'Could not save the tags.');
