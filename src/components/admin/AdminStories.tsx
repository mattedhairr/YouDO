import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, Eye, Hash, Trophy } from 'lucide-react';
import {
  ASK_REASONS, planSize, rankLabel, requestSegment, STORY_LIMITS, type AdminStory, type RequestSegment, type StoryTag,
} from '../../lib/successStories';
import {
  deleteStoryTag, hideStory, orderStoryTags, proofUrls, reviewStory, saveStoryTag, setStoryTags,
} from '../../lib/successStoriesApi';
import { hapticSuccess, hapticTick, hapticWarn } from '../../lib/haptics';
import Overlay from '../Overlay';
import Toggle from '../Toggle';
import StoryCard from '../stories/StoryCard';
import PlanOutline from '../stories/PlanOutline';
import Conversation from '../stories/Conversation';
import { Segmented } from './AdminUI';
import type { AdminHubData } from './useAdminHubData';
import type { CommunityPage } from './adminHubShared';
import '../stories/stories.css';

const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const nameOf = (s: AdminStory) => s.firstName || s.displayName || 'them';
const SEGMENT_LABEL: Record<RequestSegment, string> = { check: 'To check', replied: 'Replied', asked: 'Waiting on them' };

/** Short-lived addresses for the screenshots on screen (only the team can open them). */
function useProofUrls(paths: string[]): Record<string, string> {
  const key = paths.join('|');
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!key) return;
    let live = true;
    void proofUrls(key.split('|')).then((u) => { if (live) setUrls(u); }).catch(() => {});
    return () => { live = false; };
  }, [key]);
  return urls;
}

/** Community → Success stories: three rows with what waits. */
export function StoriesSection({ data, onPage, current }: { data: AdminHubData; onPage: (page: CommunityPage) => void; current?: CommunityPage | null }) {
  const row = (page: CommunityPage) => `yd-row${current === page ? ' is-active' : ''}`;
  const counts = { check: 0, replied: 0, asked: 0 };
  for (const s of data.stories) { const seg = requestSegment(s); if (seg) counts[seg] += 1; }
  const live = data.stories.filter((s) => s.status === 'published');
  const hidden = live.filter((s) => s.hidden).length;
  const onTop = data.storyTags.filter((t) => t.onTop).length;
  const waiting = counts.check + counts.replied;
  const requestText = [counts.check && `${counts.check} to check`, counts.replied && `${counts.replied} replied`, counts.asked && `${counts.asked} waiting on them`].filter(Boolean).join(' · ') || 'Nothing waiting';
  return (
    <section className="yd-section">
      <h3 className="yd-heading">Success stories</h3>
      <div className="yd-card">
        <button type="button" className={row('stories')} onClick={() => onPage('stories')}>
          <span className="yd-tile is-amber" aria-hidden><Trophy size={16} strokeWidth={2} /></span>
          <span className="yd-row-main"><span className="yd-row-title">Requests</span><span className="yd-row-text truncate">{requestText}</span></span>
          {waiting > 0 && <span className="ss-pill is-new">{waiting}</span>}
          <ChevronRight size={17} className="ah-chev" aria-hidden />
        </button>
        <button type="button" className={row('stories-live')} onClick={() => onPage('stories-live')}>
          <span className="yd-tile is-green" aria-hidden><Eye size={16} strokeWidth={2} /></span>
          <span className="yd-row-main"><span className="yd-row-title">Published stories</span><span className="yd-row-text">{live.length ? `${live.length - hidden} live${hidden ? ` · ${hidden} hidden` : ''}` : 'None yet'}</span></span>
          <ChevronRight size={17} className="ah-chev" aria-hidden />
        </button>
        <button type="button" className={row('story-tags')} onClick={() => onPage('story-tags')}>
          <span className="yd-tile" aria-hidden><Hash size={16} strokeWidth={2} /></span>
          <span className="yd-row-main"><span className="yd-row-title">Tags</span><span className="yd-row-text">{data.storyTags.length ? `${onTop} on top of the page` : 'None yet'}</span></span>
          <ChevronRight size={17} className="ah-chev" aria-hidden />
        </button>
      </div>
      {data.storyError && <p className="yd-note">{data.storyError}</p>}
    </section>
  );
}

/** Ask for a change, or decline (final): reasons and a note the person sees. */
function ReviewSheet({ story, mode, onClose, onDone }: { story: AdminStory; mode: 'ask' | 'decline'; onClose: () => void; onDone: (status: string) => void }) {
  const [reasons, setReasons] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = nameOf(story);
  // Either way they are told why: a reason or a note.
  const ok = reasons.length > 0 || note.trim().length > 0;
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await reviewStory(story.id, mode, { note: note.trim(), reasons });
      if (mode === 'ask') hapticTick(); else hapticWarn();
      onDone(mode === 'ask' ? `Asked ${who} for a change. They have 14 days to reply.` : `${who}'s story is declined. They'll see your reason.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that.');
      setBusy(false);
    }
  };
  return (
    <Overlay open onClose={busy ? undefined : onClose} align="bottom">
      <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] ss-sheet">
        <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mx-auto mb-1" />
        <h2 className="ss-title">{mode === 'ask' ? `Ask ${who} for a change` : `Decline ${who}'s story`}</h2>
        <p className="ss-sub">
          {mode === 'ask'
            ? `${who} sees this on their goal and gets a notification. The story and screenshots stay until they reply (14 days).`
            : `This is final: ${who} sees your note and can't send this story again. The screenshots are deleted.`}
        </p>
        <div className="ss-chips">
          {ASK_REASONS.map((r) => (
            <button key={r} type="button" className={`ss-chip ${reasons.includes(r) ? 'is-on' : ''}`} aria-pressed={reasons.includes(r)}
              onClick={() => setReasons((list) => (list.includes(r) ? list.filter((x) => x !== r) : [...list, r]))}>{r}</button>
          ))}
        </div>
        <textarea className="ss-box" value={note} maxLength={STORY_LIMITS.reply} aria-label="Your note"
          placeholder={mode === 'ask' ? "What to change, e.g. The screenshot doesn't show your name." : 'Why, in a line (they will see it)'}
          onChange={(e) => setNote(e.target.value)} />
        <span className="ss-count">{note.length} / {STORY_LIMITS.reply}</span>
        {error && <p className="ss-error" role="alert">{error}</p>}
        <button type="button" className="ss-main" disabled={busy || !ok} onClick={() => void send()}>
          {busy ? 'Saving…' : mode === 'ask' ? `Send to ${who}` : 'Decline'}
        </button>
        <button type="button" className="ss-ghost" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </Overlay>
  );
}

/** A screenshot at full size; a tap closes it. */
function ShotViewer({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <Overlay open onClose={onClose} align="full" fullWidth="bleed">
      <button type="button" className="w-full h-full min-h-screen bg-black grid place-items-center" onClick={onClose} aria-label="Close the screenshot">
        <img src={url} alt="Result screenshot" style={{ maxWidth: '100%', maxHeight: '100vh', objectFit: 'contain' }} />
      </button>
    </Overlay>
  );
}

/** The conversation, folded; a reply waiting for the team opens by itself. */
function Thread({ story }: { story: AdminStory }) {
  if (!story.messages.length) return null;
  return <Conversation messages={story.messages} viewer="team" personName={nameOf(story)} defaultOpen={requestSegment(story) === 'replied'} />;
}

function CheckRow({ on, text, onClick, action }: { on: boolean; text: string; onClick: () => void; action?: ReactNode }) {
  return (
    <div className="ss-grp-row">
      <button type="button" className="ss-check-btn" aria-pressed={on} onClick={onClick}>
        <i className={`ss-check ${on ? 'is-on' : ''}`} aria-hidden>{on ? '✓' : ''}</i>
        <span className="ss-grp-t">{text}</span>
      </button>
      {action}
    </div>
  );
}

/** One request, in groups: who, the conversation, the result, the checks, the plan, then the choices. */
export function RequestCard({ story, onOpenPerson, onChanged }: { story: AdminStory; onOpenPerson?: (id: string) => void; onChanged: (status: string) => Promise<void> }) {
  const seg = requestSegment(story);
  const urls = useProofUrls(story.proofs);
  const [viewing, setViewing] = useState<string | null>(null);
  const [checks, setChecks] = useState({ name: false, rank: false, exam: false });
  const [exam, setExam] = useState(story.exam);
  const [editExam, setEditExam] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [sheet, setSheet] = useState<'ask' | 'decline' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasRank = Boolean(story.rank);
  const rankOk = hasRank && checks.name && checks.rank;
  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      await reviewStory(story.id, 'approve', { exam: exam.trim() && exam.trim() !== story.exam ? exam.trim() : undefined, keepRank: rankOk });
      hapticSuccess();
      await onChanged(`${nameOf(story)}'s story is live.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not approve it.');
      setBusy(false);
    }
  };
  return (
    <div className="ss-card ss-req">
      <StoryCard
        story={{ ...story, rankChecked: false }}
        showRank
        bare
        name={story.username ? (onOpenPerson
          ? <small role="button" tabIndex={0} onClick={() => onOpenPerson(story.userId)} onKeyDown={(e) => { if (e.key === 'Enter') onOpenPerson(story.userId); }}>@{story.username}</small>
          : <small>@{story.username}</small>) : null}
        badge={seg === 'check' ? <span className="ss-pill is-new">New</span> : seg === 'replied' ? <span className="ss-pill is-rep">Replied</span> : <span className="ss-pill is-wait">Asked</span>}
      />
      <Thread story={story} />
      {seg === 'asked' && <p className="ss-meta">Waiting for {nameOf(story)}'s reply. It closes 14 days after you asked.</p>}

      {(story.proofs.length > 0 || story.resultName) && (
        <section>
          <p className="ss-lbl">Result</p>
          <div className="ss-grp">
            {story.proofs.length > 0 && (
              <div className="ss-grp-shots">
                {story.proofs.map((p, i) => (
                  <button key={p} type="button" className="ss-shot" aria-label={`Open screenshot ${i + 1}`} onClick={() => urls[p] && setViewing(urls[p])}>
                    {urls[p] ? <img src={urls[p]} alt="" /> : null}
                  </button>
                ))}
              </div>
            )}
            {story.resultName && (
              <div className="ss-grp-row"><span className="ss-grp-t">Name on result</span><span className="ss-grp-v">{story.resultName}</span></div>
            )}
          </div>
        </section>
      )}

      <section>
        <p className="ss-lbl">Check before approving</p>
        <div className="ss-grp">
          {hasRank && <CheckRow on={checks.name} text="The name matches" onClick={() => setChecks((c) => ({ ...c, name: !c.name }))} />}
          {hasRank && <CheckRow on={checks.rank} text={`The rank is ${rankLabel(story.rank as number)}`} onClick={() => setChecks((c) => ({ ...c, rank: !c.rank }))} />}
          <CheckRow
            on={checks.exam}
            text={`The exam is ${exam.trim() || story.exam}`}
            onClick={() => setChecks((c) => ({ ...c, exam: !c.exam }))}
            action={<button type="button" className="ss-link" onClick={() => setEditExam(!editExam)}>{editExam ? 'Done' : 'Edit'}</button>}
          />
          {editExam && (
            <div className="ss-grp-row">
              <input className="ss-grp-input" value={exam} maxLength={STORY_LIMITS.exam} autoFocus onChange={(e) => setExam(e.target.value)} aria-label="Exam name (readers see this)" />
            </div>
          )}
        </div>
      </section>

      <div className="ss-grp">
        <button type="button" className="ss-grp-row" disabled={!story.fullPlan} onClick={() => setPlanOpen(!planOpen)} aria-expanded={planOpen}>
          <span className="ss-grp-t">Plan<small>{story.plan ? planSize(story.plan) : 'No plan shared'} · sent {dayMonth(story.updatedAt)}</small></span>
          {story.fullPlan && <span className="ss-link">{planOpen ? 'Hide' : 'See ›'}</span>}
        </button>
        {planOpen && story.fullPlan && <div className="ss-grp-plan"><PlanOutline plan={story.fullPlan} /></div>}
      </div>

      {error && <p className="ss-error" role="alert">{error}</p>}
      <div>
        <div className="ss-two" style={{ marginTop: 0 }}>
          <button type="button" className="is-warn" disabled={busy} onClick={() => setSheet('ask')}>{story.messages.some((m) => m.fromStaff) ? 'Ask again' : 'Ask for a change'}</button>
          <button type="button" className="is-primary" disabled={busy} onClick={() => void approve()}>
            {busy ? 'Saving…' : hasRank && !rankOk ? 'Approve without rank' : 'Approve'}
          </button>
        </div>
        {hasRank && !rankOk && <p className="ss-meta" style={{ textAlign: 'center', marginTop: 8 }}>Tick the name and the rank to show “✓ Rank checked”.</p>}
        <button type="button" className="ss-danger" disabled={busy} onClick={() => setSheet('decline')}>Decline</button>
      </div>
      {sheet && <ReviewSheet story={story} mode={sheet} onClose={() => setSheet(null)} onDone={(status) => { setSheet(null); void onChanged(status); }} />}
      {viewing && <ShotViewer url={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** A story's tags: tick the ones it has. */
function TagPicker({ story, tags, onClose, onSaved }: { story: AdminStory; tags: StoryTag[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [picked, setPicked] = useState<string[]>(story.tags);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      await setStoryTags(story.id, picked);
      hapticTick();
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the tags.');
      setBusy(false);
    }
  };
  return (
    <Overlay open onClose={busy ? undefined : onClose} align="bottom">
      <div className="ios-sheet sheet-up w-full max-w-md mx-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] ss-sheet">
        <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mx-auto mb-1" />
        <h2 className="ss-title">{nameOf(story)}'s tags</h2>
        <p className="ss-sub">Readers can filter by the tags you put on top of the page.</p>
        {tags.length === 0 ? <p className="ss-empty">No tags yet. Make them under Community → Tags.</p> : (
          <div className="ss-chips">
            {tags.map((t) => (
              <button key={t.id} type="button" className={`ss-chip ${picked.includes(t.id) ? 'is-on' : ''}`} aria-pressed={picked.includes(t.id)}
                onClick={() => setPicked((list) => (list.includes(t.id) ? list.filter((x) => x !== t.id) : [...list, t.id].slice(0, 8)))}>{t.label}</button>
            ))}
          </div>
        )}
        {error && <p className="ss-error" role="alert">{error}</p>}
        <button type="button" className="ss-main" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="ss-ghost" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </Overlay>
  );
}

function PublishedList({ data, onRefresh }: { data: AdminHubData; onRefresh: () => Promise<void> }) {
  const [tagging, setTagging] = useState<AdminStory | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const tagName = useMemo(() => new Map(data.storyTags.map((t) => [t.id, t.label])), [data.storyTags]);
  const live = data.stories.filter((s) => s.status === 'published');
  const toggleHidden = async (s: AdminStory) => {
    setBusy(s.id);
    setStatus('');
    try {
      await hideStory(s.id, !s.hidden);
      hapticTick();
      await onRefresh();
      setStatus(s.hidden ? `${nameOf(s)}'s story is back on the page.` : `${nameOf(s)}'s story is hidden from the page.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not save that.');
    } finally {
      setBusy(null);
    }
  };
  if (!live.length) return <p className="ah-empty">No published stories yet.</p>;
  return (
    <>
      <p className="yd-note" style={{ marginBottom: 10 }}>Newest changes first.</p>
      {live.map((s) => {
        const labels = s.tags.map((id) => tagName.get(id)).filter((x): x is string => Boolean(x));
        return (
          <div key={s.id} className="ss-card ss-req">
            <StoryCard
              story={s}
              bare
              name={s.username ? <small>@{s.username}</small> : null}
              badge={s.hidden ? <span className="ss-pill is-hidden">Hidden</span> : null}
            />
            <div className="ss-grp">
              <button type="button" className="ss-grp-row" onClick={() => setTagging(s)}>
                <span className="ss-grp-t">Tags<small>{labels.length ? labels.join(' · ') : 'None yet'}</small></span>
                <span className="ss-link">Edit</span>
              </button>
              <div className="ss-grp-row">
                <span className="ss-grp-t">Plan<small>{s.plan ? `${planSize(s.plan)} · used by ${s.planUses}` : 'No plan shared'}</small></span>
              </div>
              <div className="ss-grp-row">
                <span className="ss-grp-t">{s.hidden ? 'Hidden from the page' : 'On the page'}<small>{s.hidden ? 'Readers can’t see it; its writer still can' : 'Everyone signed in can read it'}</small></span>
                <Toggle checked={!s.hidden} disabled={busy === s.id} label={s.hidden ? 'Show on the page' : 'Hide from the page'} onChange={() => void toggleHidden(s)} />
              </div>
            </div>
          </div>
        );
      })}
      {status && <p role="status" className="ah-status">{status}</p>}
      {tagging && <TagPicker story={tagging} tags={data.storyTags} onClose={() => setTagging(null)} onSaved={onRefresh} />}
    </>
  );
}

function TagsPage({ data, onRefresh }: { data: AdminHubData; onRefresh: () => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const top = data.storyTags.filter((t) => t.onTop);
  const rest = data.storyTags.filter((t) => !t.onTop);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setStatus('');
    try {
      await work();
      hapticTick();
      await onRefresh();
      setStatus(done);
      return true;
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not save that.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const move = (index: number, by: number) => {
    const ids = top.map((t) => t.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id);
    void run(() => orderStoryTags(ids), 'Order saved.');
  };
  const startEdit = (t: StoryTag | null) => { setEditing(t ? t.id : 'new'); setLabel(t?.label ?? ''); setConfirmDelete(false); setStatus(''); };
  const save = async () => {
    const tag = data.storyTags.find((t) => t.id === editing);
    const ok = await run(() => saveStoryTag(tag ? tag.id : null, label, tag ? tag.onTop : false), tag ? 'Renamed.' : 'Tag made. Turn on “on top” to show it as a filter.');
    if (ok) setEditing(null);
  };
  const editor = (t: StoryTag | null) => (
    <div className="yd-row !items-stretch flex-col gap-2">
      <input className="yd-field" value={label} maxLength={30} autoFocus placeholder="Tag, e.g. First attempt" aria-label="Tag name" onChange={(e) => setLabel(e.target.value)} />
      <div className="ah-choices">
        <button type="button" className="ah-btn is-primary" disabled={busy || !label.trim()} onClick={() => void save()}>Save</button>
        <button type="button" className="ah-btn" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
        {t && (confirmDelete
          ? <button type="button" className="ah-btn is-danger" disabled={busy} onClick={() => void run(() => deleteStoryTag(t.id), 'Deleted.').then((ok) => { if (ok) setEditing(null); })}>Delete from {t.stories ?? 0} {t.stories === 1 ? 'story' : 'stories'}</button>
          : <button type="button" className="ah-btn is-danger" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete…</button>)}
      </div>
    </div>
  );
  const row = (t: StoryTag, index: number, onTopList: boolean) => (editing === t.id ? <div key={t.id}>{editor(t)}</div> : (
    <div key={t.id} className="yd-row">
      {onTopList && (
        <span className="flex flex-col -my-1 -ml-2" aria-label="Order">
          <button type="button" aria-label={`Move ${t.label} up`} disabled={busy || index === 0} onClick={() => move(index, -1)} className="w-9 h-7 grid place-items-center text-content-secondary disabled:opacity-25"><ArrowUp size={16} /></button>
          <button type="button" aria-label={`Move ${t.label} down`} disabled={busy || index === top.length - 1} onClick={() => move(index, 1)} className="w-9 h-7 grid place-items-center text-content-secondary disabled:opacity-25"><ArrowDown size={16} /></button>
        </span>
      )}
      <button type="button" className="yd-row-main text-left" onClick={() => startEdit(t)}>
        <span className="yd-row-title">{t.label}</span>
        <span className="yd-row-text">{t.stories ? `${t.stories} ${t.stories === 1 ? 'story' : 'stories'}` : 'No stories yet'}</span>
      </button>
      <Toggle checked={t.onTop} disabled={busy} label={`Show ${t.label} on top`} onChange={() => void run(() => saveStoryTag(t.id, t.label, !t.onTop), t.onTop ? 'Taken off the top.' : 'On top of the page.')} />
    </div>
  ));
  return (
    <>
      <section className="yd-section">
        <h3 className="yd-heading">On top of the page, in this order</h3>
        <div className="yd-card">{top.length ? top.map((t, i) => row(t, i, true)) : <p className="ah-empty">None. Turn on a tag below to show it as a filter.</p>}</div>
      </section>
      <section className="yd-section">
        <h3 className="yd-heading">Not on top</h3>
        <div className="yd-card">
          {rest.map((t, i) => row(t, i, false))}
          {editing === 'new' ? editor(null) : (
            <button type="button" className="yd-row" onClick={() => startEdit(null)}>
              <span className="yd-tile" aria-hidden><Hash size={16} /></span>
              <span className="yd-row-main"><span className="yd-row-title text-primary">New tag</span></span>
            </button>
          )}
        </div>
        <p className="yd-note">Tap a tag to rename or delete it. The arrows set the order on the page; link tags to stories under Published stories.</p>
      </section>
      {status && <p role="status" className="ah-status">{status}</p>}
    </>
  );
}

/** Community → Success stories pages: Requests, Published stories and Tags. */
export default function AdminStories({ data, page, onRefresh, onOpenPerson }: {
  data: AdminHubData;
  page: 'stories' | 'stories-live' | 'story-tags';
  onRefresh: () => Promise<void>;
  onOpenPerson?: (id: string) => void;
}) {
  const [segment, setSegment] = useState<RequestSegment>('check');
  const [status, setStatus] = useState('');
  if (page === 'stories-live') return <div className="ah-page"><PublishedList data={data} onRefresh={onRefresh} /></div>;
  if (page === 'story-tags') return <div className="ah-page"><TagsPage data={data} onRefresh={onRefresh} /></div>;

  const groups: Record<RequestSegment, AdminStory[]> = { check: [], replied: [], asked: [] };
  for (const s of data.stories) { const seg = requestSegment(s); if (seg) groups[seg].push(s); }
  // Oldest first, so nobody waits longest.
  for (const list of Object.values(groups)) list.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const options = (Object.keys(groups) as RequestSegment[]).map((id) => ({ id, label: `${SEGMENT_LABEL[id]} ${groups[id].length}` }));
  const shown = groups[segment];
  const changed = async (text: string) => { setStatus(text); await onRefresh(); };
  return (
    <div className="ah-page">
      <Segmented label="Show" options={options} value={segment} onChange={setSegment} />
      {data.storyError && <p className="ss-error">{data.storyError}</p>}
      {shown.length === 0 && (
        <p className="ah-empty">{segment === 'check' ? 'No new stories to check.' : segment === 'replied' ? 'No replies waiting.' : 'Nobody to wait for.'}</p>
      )}
      <div className="flex flex-col gap-2.5">
        {shown.map((s) => <RequestCard key={s.id + s.updatedAt} story={s} onOpenPerson={onOpenPerson} onChanged={changed} />)}
      </div>
      {status && <p role="status" className="ah-status">{status}</p>}
    </div>
  );
}
