import { useState } from 'react';
import type { StoryMessage } from '../../lib/successStories';
import './stories.css';

const VERB: Record<StoryMessage['kind'], string> = { ask: 'asked for a change', reply: 'replied', decline: 'declined it', note: 'wrote' };
const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/**
 * A story's conversation between the team and the person. Folded: one row
 * with whoever wrote last; a tap opens the timeline in place. The person sees
 * "YouDO" and "You"; the team sees who on the team wrote, and the person's name.
 */
export default function Conversation({ messages, viewer, personName, defaultOpen = false }: {
  messages: StoryMessage[];
  viewer: 'team' | 'person';
  personName: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (!messages.length) return null;
  const who = (m: StoryMessage) => (m.fromStaff ? (viewer === 'person' ? 'YouDO' : m.author ?? 'The team') : (viewer === 'person' ? 'You' : personName));
  const line = (m: StoryMessage) => m.body || (m.reasons.length ? m.reasons.join(', ') : '');
  const last = messages[messages.length - 1];
  const count = `${messages.length} ${messages.length === 1 ? 'message' : 'messages'}`;

  if (!open) {
    return (
      <button type="button" className="ss-conv-row" onClick={() => setOpen(true)} aria-expanded={false} aria-label={`Open the conversation, ${count}`}>
        <span className="ss-conv-icon" aria-hidden>💬</span>
        <span className="ss-conv-main">
          <b>{who(last)} {VERB[last.kind]}{dayMonth(last.at) ? ` · ${dayMonth(last.at)}` : ''}</b>
          {line(last) && <span>“{line(last)}”</span>}
        </span>
        <span className="ss-conv-count" aria-hidden>{messages.length} ›</span>
      </button>
    );
  }
  return (
    <div className="ss-conv">
      <div className="ss-conv-top">
        <span>Conversation · {count}</span>
        <button type="button" onClick={() => setOpen(false)} aria-expanded>Hide</button>
      </div>
      <ol className="ss-conv-list">
        {messages.map((m) => (
          <li key={m.id} className={m.fromStaff ? 'is-team' : undefined}>
            <div className="ss-conv-head">
              <b>{who(m)}</b> {VERB[m.kind]}{dayMonth(m.at) ? ` · ${dayMonth(m.at)}` : ''}
              {m.reasons.map((r) => <span key={r} className="ss-conv-tag">{r}</span>)}
            </div>
            {m.body && <p>{m.body}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}
