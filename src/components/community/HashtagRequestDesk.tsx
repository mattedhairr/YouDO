import { useState } from 'react';
import { ArrowUp, Hash } from 'lucide-react';
import { reviewCommunityHashtagRequest, type CommunityHashtagRequest } from '../../lib/communityHashtags';

const REPLY = /^\[Reply\]\s*/;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/**
 * One exam's hashtag requests on a computer: the conversation with each person
 * and the decision beside it, instead of the phone's card and chat sheet.
 */
export default function HashtagRequestDesk({ requests, names, onRefresh, onOpenPerson, onDone }: {
  requests: CommunityHashtagRequest[];
  names: Map<string, string>;
  onRefresh: () => Promise<void>;
  onOpenPerson: (id: string) => void;
  /** Requests that need nothing more from here, and what was done, in words. */
  onDone: (ids: string[], text: string) => void;
}) {
  const first = requests[0];
  const [label, setLabel] = useState(first.examName.toUpperCase());
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const nameOf = (request: CommunityHashtagRequest) => (request.requesterId && names.get(request.requesterId)) || 'Board member';

  const act = async (request: CommunityHashtagRequest, decision: 'wait' | 'create' | 'reject', note = '') => {
    if (working) return;
    setWorking(true); setError('');
    try {
      const tag = label.trim().replace(/\s+/g, '-');
      await reviewCommunityHashtagRequest(request.id, decision, note, tag);
      setRejecting('');
      setReplies((all) => ({ ...all, [request.id]: '' }));
      // Approving makes the room, so it settles everyone who asked for this exam.
      onDone(decision === 'wait' ? [] : decision === 'reject' ? [request.id] : requests.map((item) => item.id),
        decision === 'wait' ? `Reply sent to ${nameOf(request)}.` : decision === 'reject' ? `${nameOf(request)}’s request is rejected.` : `#${tag} is open.`);
      await onRefresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not review this request.');
    } finally {
      setWorking(false);
    }
  };

  // Asked by one person, rejecting sits with Approve; by several, each has their own.
  const alone = requests.length === 1;
  const reject = (request: CommunityHashtagRequest) => (rejecting === request.id
    ? <span className="ah-ask-reject">Reject this request? <button type="button" disabled={working} onClick={() => void act(request, 'reject')}>Reject</button><button type="button" className="is-quiet" onClick={() => setRejecting('')}>Cancel</button></span>
    : <button type="button" className="ah-ask-no" onClick={() => setRejecting(request.id)}>Reject…</button>);

  return (
    <div className="ah-ask">
      <header className="ah-ask-head">
        <span aria-hidden><Hash size={28} strokeWidth={2.4} /></span>
        <div><h2>{first.examName}</h2><p>{requests.length === 1 ? '1 person asked for this room' : `${requests.length} people asked for this room`}</p></div>
      </header>
      <div className="ah-ask-talks">
        {requests.map((request) => {
          const followUp = REPLY.test(request.details);
          const words = request.details.replace(REPLY, '').trim();
          const reply = replies[request.id] ?? '';
          const ours = request.adminResponse && <p className="ah-bubble is-us">{request.adminResponse}<small>The team</small></p>;
          const theirs = followUp && words && <p className="ah-bubble">{words}<small>Their reply</small></p>;
          return (
            <section key={request.id} aria-label={`Conversation with ${nameOf(request)}`}>
              <div className="ah-ask-who">
                {request.requesterId
                  ? <button type="button" onClick={() => onOpenPerson(request.requesterId!)}>{nameOf(request)}</button>
                  : <b>{nameOf(request)}</b>}
                <span>{request.status === 'waiting' ? 'Waiting for their reply' : followUp ? 'Replied' : 'New'}</span>
                {!alone && reject(request)}
              </div>
              <p className="ah-bubble">{followUp || !words ? `Asked for #${request.examName}` : words}<small>{when(request.createdAt)}</small></p>
              {/* Only the latest of each is kept; waiting on them means ours came last. */}
              {request.status === 'waiting' ? <>{theirs}{ours}</> : <>{ours}{theirs}</>}
              <form className="ah-ask-reply" onSubmit={(event) => { event.preventDefault(); if (reply.trim().length >= 5) void act(request, 'wait', reply.trim()); }}>
                <input value={reply} maxLength={240} onChange={(event) => setReplies((all) => ({ ...all, [request.id]: event.target.value }))}
                  placeholder={`Reply to ${nameOf(request)}…`} aria-label={`Reply to ${nameOf(request)}`} />
                <button type="submit" disabled={working || reply.trim().length < 5} aria-label="Send reply"><ArrowUp size={17} strokeWidth={2.6} /></button>
              </form>
            </section>
          );
        })}
      </div>
      <div className="ah-ask-do">
        <label htmlFor="ah-ask-label">Room name</label>
        <input id="ah-ask-label" value={label} maxLength={24} onChange={(event) => setLabel(event.target.value)} placeholder="e.g. UPSC-CSE" />
        <p>Members will see this name on the room.</p>
        <button type="button" className="ah-ask-yes" disabled={working || label.trim().length < 2} onClick={() => void act(first, 'create')}>Approve</button>
        {alone && <div className="ah-ask-last">{reject(first)}</div>}
        {error && <p role="alert" className="text-error">{error}</p>}
      </div>
    </div>
  );
}
