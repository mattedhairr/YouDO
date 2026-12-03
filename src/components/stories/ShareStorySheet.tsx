import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import type { GoalNode } from '../../types';
import { useStore } from '../../store';
import { useAuth } from '../../contexts/AuthContext';
import { clockNow, examStats } from '../../lib/exam';
import { useGoalStreak } from '../../hooks/useGoalStreak';
import {
  firstNameOf, parseRank, planFromGoal, STORY_LIMITS, type MyStory,
} from '../../lib/successStories';
import { compressProof, proofUrls, removeProofs, submitStory, uploadProof } from '../../lib/successStoriesApi';
import Overlay from '../Overlay';
import Toggle from '../Toggle';
import StoryCard from './StoryCard';
import Conversation from './Conversation';
import { putMyStory } from './useMyStory';
import './stories.css';

type Shot = { path?: string; blob?: Blob; url?: string };

/**
 * Share your story with YouDO (or reply when the team asked for a change).
 * First the story (name, exam, a line, the plan, a rank or not), then, with a
 * rank, the rank and 1 or 2 result screenshots, shrunk on the phone. Nothing
 * is published until the team checks it.
 */
export default function ShareStorySheet({ goal, story, onClose }: { goal: GoalNode; story: MyStory | null; onClose: () => void }) {
  const { tasks, sessionHistory } = useStore();
  const { user } = useAuth();
  const accountName = typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim() : '';
  const avatar = typeof user?.user_metadata?.avatar_url === 'string' ? user.user_metadata.avatar_url : undefined;
  const poster = goal.exam?.poster;
  const replying = story?.status === 'asked';
  const stats = useMemo(() => examStats(goal, sessionHistory, tasks), [goal, sessionHistory, tasks]);
  const { streak } = useGoalStreak(goal, clockNow().today);
  const plan = useMemo(() => planFromGoal(goal), [goal]);

  const [firstName, setFirstName] = useState(() => story?.firstName ?? firstNameOf(poster?.name?.trim() || accountName));
  const [exam, setExam] = useState(() => story?.exam ?? (poster?.examName?.trim() || goal.title).slice(0, STORY_LIMITS.exam));
  const [line, setLine] = useState(() => story?.line ?? (poster?.line ?? '').slice(0, STORY_LIMITS.line));
  const [sharePlan, setSharePlan] = useState(() => (story ? story.hasPlan : true) && plan !== null);
  const [rankOn, setRankOn] = useState(() => (story ? Boolean(story.rank) : Boolean(poster?.rankOn && parseRank(poster.rank ?? ''))));
  const [rankText, setRankText] = useState(() => (story?.rank ? String(story.rank) : poster?.rankOn ? String(parseRank(poster.rank ?? '') ?? '') : ''));
  const [resultName, setResultName] = useState(() => story?.resultName ?? (poster?.name?.trim() || accountName).slice(0, STORY_LIMITS.resultName));
  const [shots, setShots] = useState<Shot[]>(() => (story?.proofs ?? []).map((path) => ({ path })));
  const [reply, setReply] = useState('');
  const [page, setPage] = useState<'story' | 'rank'>('story');
  const [busy, setBusy] = useState<'' | 'pick' | 'send'>('');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Screenshots kept from before: short-lived addresses to show them.
  useEffect(() => {
    const kept = (story?.proofs ?? []);
    if (!kept.length) return;
    let live = true;
    void proofUrls(kept).then((urls) => {
      if (live) setShots((list) => list.map((s) => (s.path && urls[s.path] ? { ...s, url: urls[s.path] } : s)));
    });
    return () => { live = false; };
  }, [story?.proofs]);
  // Pictures picked here are shown from the phone's memory; let them go on close.
  useEffect(() => () => { shots.forEach((s) => { if (s.blob && s.url) URL.revokeObjectURL(s.url); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rank = rankOn ? parseRank(rankText) : null;
  const minutes = Math.round(stats.ms / 60000);
  const preview = { firstName: firstName.trim(), exam: exam.trim() || goal.title, avatarUrl: avatar, focusMinutes: minutes, days: stats.days, bestStreak: streak?.days ?? 0, line: line.trim(), rank: rank ?? undefined };
  const storyOk = firstName.trim().length > 0 && exam.trim().length > 0;
  const rankOk = !rankOn || (rank !== null && shots.length >= 1 && shots.length <= STORY_LIMITS.proofs);

  const pick = async (files: FileList | null) => {
    const file = files?.[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!file || shots.length >= STORY_LIMITS.proofs) return;
    setBusy('pick');
    setError(null);
    try {
      const blob = await compressProof(file);
      setShots((list) => [...list, { blob, url: URL.createObjectURL(blob) }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that picture.');
    } finally {
      setBusy('');
    }
  };
  const dropShot = (index: number) => setShots((list) => {
    const gone = list[index];
    if (gone?.blob && gone.url) URL.revokeObjectURL(gone.url);
    return list.filter((_, i) => i !== index);
  });

  const send = async () => {
    if (!user || busy) return;
    if (!storyOk) { setError('Add your name and the exam.'); setPage('story'); return; }
    if (!rankOk) { setError(rank === null ? 'Type your rank, or turn off Add my rank.' : 'Add 1 or 2 result screenshots.'); setPage('rank'); return; }
    setBusy('send');
    setError(null);
    const uploaded: string[] = [];
    try {
      const paths: string[] = [];
      if (rankOn) {
        for (const shot of shots) {
          if (shot.path) paths.push(shot.path);
          else if (shot.blob) { const p = await uploadProof(user.id, shot.blob); uploaded.push(p); paths.push(p); }
        }
      }
      const saved = await submitStory({
        goalKey: goal.id,
        firstName: firstName.trim(),
        exam: exam.trim(),
        focusMinutes: minutes,
        days: stats.days,
        bestStreak: streak?.days ?? 0,
        streakMinBar: streak?.minBar ?? null,
        streakMaxBar: streak?.maxBar ?? null,
        line: line.trim(),
        plan: sharePlan ? plan : null,
        rank,
        proofs: paths,
        resultName: resultName.trim(),
        reply: reply.trim(),
      });
      putMyStory(user.id, saved);
      onClose();
    } catch (err) {
      void removeProofs(uploaded);
      setError(err instanceof Error ? err.message : 'Could not send your story.');
    } finally {
      setBusy('');
    }
  };

  const fields = (
    <div className="ss-group">
      <label className="ss-row">
        <span className="ss-t">Name<small>{story ? 'As you wrote it' : 'From your account'}</small></span>
        <input value={firstName} maxLength={STORY_LIMITS.name} placeholder="First name" onChange={(e) => setFirstName(e.target.value)} />
      </label>
      <label className="ss-row">
        <span className="ss-t">Exam<small>{story ? 'As you wrote it' : 'From your goal'}</small></span>
        <input value={exam} maxLength={STORY_LIMITS.exam} placeholder={goal.title} onChange={(e) => setExam(e.target.value)} />
      </label>
      <label className="ss-row">
        <span className="ss-t">A line in my words</span>
        <input value={line} maxLength={STORY_LIMITS.line} placeholder="Optional" onChange={(e) => setLine(e.target.value)} />
      </label>
      <label className="ss-row">
        <span className="ss-t">Share my plan as a template<small>{plan ? 'Subjects, chapters, steps. No dates or hours.' : 'This goal has nothing under it to share'}</small></span>
        <Toggle checked={sharePlan} disabled={!plan} label="Share my plan as a template" onChange={() => setSharePlan(!sharePlan)} />
      </label>
      <label className="ss-row">
        <span className="ss-t">Add my rank<small>Needs your result, so YouDO can check it</small></span>
        <Toggle checked={rankOn} label="Add my rank" onChange={() => setRankOn(!rankOn)} />
      </label>
    </div>
  );

  const rankFields = (
    <>
      <div className="ss-group">
        <label className="ss-row">
          <span className="ss-t">Rank<small>All India Rank</small></span>
          <input value={rankText} inputMode="numeric" maxLength={12} placeholder="AIR 318" onChange={(e) => setRankText(e.target.value)} />
        </label>
        <div className="ss-row" style={{ borderBottom: 0 }}>
          <span className="ss-t">Result screenshots<small>{replying && story?.proofs.length ? 'Kept from before; add or swap' : '1 or 2, showing your name and rank'}</small></span>
        </div>
        <div className="ss-shots">
          {shots.map((shot, i) => (
            <span key={shot.path ?? shot.url ?? i} className="ss-shot">
              {shot.url ? <img src={shot.url} alt={`Screenshot ${i + 1}`} /> : null}
              <button type="button" className="ss-shot-x" aria-label={`Remove screenshot ${i + 1}`} onClick={() => dropShot(i)}><X size={12} /></button>
            </span>
          ))}
          {shots.length < STORY_LIMITS.proofs && (
            <button type="button" className="ss-add" aria-label="Add a screenshot" disabled={busy !== ''} onClick={() => fileRef.current?.click()}>
              {busy === 'pick' ? '…' : <ImagePlus size={22} />}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files)} />
        </div>
        <p className="ss-fine">Only YouDO's team can open these. They're deleted once your story is checked, approved or not, and never shown in it.</p>
      </div>
      <div className="ss-group">
        <label className="ss-row">
          <span className="ss-t">Name on your result<small>If your YouDO name is a nickname</small></span>
          <input value={resultName} maxLength={STORY_LIMITS.resultName} placeholder="As on the result" onChange={(e) => setResultName(e.target.value)} />
        </label>
      </div>
    </>
  );

  return (
    <Overlay open onClose={busy === 'send' ? undefined : onClose} align="bottom">
      <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] ss-sheet">
        <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mx-auto mb-1" />
        {replying ? (
          <>
            <h2 className="ss-title">Reply to YouDO</h2>
            <p className="ss-sub">Everything you wrote is still here. Change what's needed and send it again.</p>
            <Conversation messages={story.messages} viewer="person" personName={story.firstName} defaultOpen />
            <textarea className="ss-box" value={reply} maxLength={STORY_LIMITS.reply} placeholder="Your reply (optional)" onChange={(e) => setReply(e.target.value)} aria-label="Your reply" />
            <span className="ss-count">{reply.length} / {STORY_LIMITS.reply}</span>
            {fields}
            {rankOn && rankFields}
            {error && <p className="ss-error" role="alert">{error}</p>}
            <button type="button" className="ss-main" disabled={busy !== '' || !storyOk || !rankOk} onClick={() => void send()}>{busy === 'send' ? 'Sending…' : 'Send again'}</button>
          </>
        ) : page === 'story' ? (
          <>
            <h2 className="ss-title">Share your story</h2>
            <p className="ss-sub">It could help someone just starting. YouDO's team checks it before anyone sees it.</p>
            <div className="ss-preview">
              <span className="ss-cap">How it will look</span>
              <StoryCard story={preview} showRank bare />
            </div>
            {fields}
            {error && <p className="ss-error" role="alert">{error}</p>}
            {rankOn
              ? <button type="button" className="ss-main" disabled={!storyOk} onClick={() => { setError(null); setPage('rank'); }}>Continue</button>
              : <button type="button" className="ss-main" disabled={busy !== '' || !storyOk} onClick={() => void send()}>{busy === 'send' ? 'Sending…' : 'Send to YouDO'}</button>}
          </>
        ) : (
          <>
            <h2 className="ss-title">Your rank</h2>
            <p className="ss-sub">So your story can show “✓ Rank checked”.</p>
            {rankFields}
            {error && <p className="ss-error" role="alert">{error}</p>}
            <button type="button" className="ss-main" disabled={busy !== '' || !rankOk} onClick={() => void send()}>{busy === 'send' ? 'Sending…' : 'Send to YouDO'}</button>
            <button type="button" className="ss-ghost" disabled={busy === 'send'} onClick={() => setPage('story')}>Back</button>
          </>
        )}
      </div>
    </Overlay>
  );
}
