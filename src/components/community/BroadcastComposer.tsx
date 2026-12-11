import { ExternalLink, Lock, Plus, RefreshCw, X } from 'lucide-react';
import Toggle from '../Toggle';
import {
  ACTION_LABEL_MAX,
  ACTION_LINK_PATTERN,
  normalizeActionUrl,
  POLL_MAX_OPTIONS,
  POLL_OPTION_MAX,
  suggestLinkLabel,
  UPDATE_REACTIONS,
  type UpdateAction,
  type UpdateExtrasDraft,
  type UpdateReply,
  type UpdateState,
} from '../../lib/boardUpdate';

const UPDATER_LABEL = 'Check for updates';

const fieldClass =
  'w-full rounded-xl border border-subtle bg-base px-3 py-2 text-[12px] text-content-primary outline-none focus:border-primary';

/** Admin: the poll, private replies and action button that go out with a Board update. */
export function BroadcastExtrasEditor({
  draft,
  disabled,
  onChange,
}: {
  draft: UpdateExtrasDraft;
  disabled: boolean;
  onChange: (next: UpdateExtrasDraft) => void;
}) {
  const pollOn = draft.pollOptions.length > 0;
  const setOption = (index: number, value: string) =>
    onChange({ ...draft, pollOptions: draft.pollOptions.map((o, i) => (i === index ? value : o)) });
  const action = draft.action;
  const setAction = (next: UpdateAction | null) => onChange({ ...draft, action: next });
  const linkUrl = action?.kind === 'link' ? action.url.trim() : '';
  const linkOk = !!linkUrl && ACTION_LINK_PATTERN.test(normalizeActionUrl(linkUrl));
  const linkWrong = !!linkUrl && !linkOk;
  const suggested = action?.kind === 'link' && !!action.label && action.label === suggestLinkLabel(action.url);
  const previewLabel = action ? action.label.trim() || (action.kind === 'updater' ? UPDATER_LABEL : '') : '';

  return (
    <div className="mt-4 space-y-4 border-t border-subtle pt-4">
      <div>
        <div className="flex flex-nowrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-content-primary">Poll</p>
            <p className="text-[10.5px] text-content-muted">2–6 options, one vote each. Results show after voting.</p>
          </div>
          <Toggle
            disabled={disabled}
            checked={pollOn}
            onChange={() => onChange({ ...draft, pollOptions: pollOn ? [] : ['', ''] })}
            label="Add a poll"
          />
        </div>
        {pollOn && (
          <div className="mt-2.5 space-y-2">
            {draft.pollOptions.map((option, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  value={option}
                  disabled={disabled}
                  maxLength={POLL_OPTION_MAX}
                  onChange={(e) => setOption(index, e.target.value)}
                  placeholder={`Option ${index + 1}`}
                  aria-label={`Poll option ${index + 1}`}
                  className={fieldClass}
                />
                {draft.pollOptions.length > 2 && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange({ ...draft, pollOptions: draft.pollOptions.filter((_, i) => i !== index) })}
                    aria-label={`Remove option ${index + 1}`}
                    className="grid size-8 shrink-0 place-items-center rounded-lg text-content-muted"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
            {draft.pollOptions.length < POLL_MAX_OPTIONS && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange({ ...draft, pollOptions: [...draft.pollOptions, ''] })}
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-primary"
              >
                <Plus size={13} /> Add option
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-nowrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-content-primary">Reply privately</p>
          <p className="text-[10.5px] text-content-muted">Members can send you a short reply. Only admins see replies.</p>
        </div>
        <Toggle
          disabled={disabled}
          checked={draft.allowReplies}
          onChange={() => onChange({ ...draft, allowReplies: !draft.allowReplies })}
          label="Allow private replies"
        />
      </div>

      <div>
        <div className="flex flex-nowrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-content-primary">Button</p>
            <p className="text-[10.5px] text-content-muted">
              {action ? 'One button under the message.' : 'Off for each new broadcast. Turn on to add one button.'}
            </p>
          </div>
          <Toggle
            disabled={disabled}
            checked={!!action}
            onChange={() => setAction(action ? null : { kind: 'link', label: '', url: '' })}
            label="Add a button"
          />
        </div>
        {action && (
          <>
            <div className="mt-3 flex gap-1 rounded-xl border border-subtle bg-base p-1" role="radiogroup" aria-label="What the button does">
              {([['link', 'Link'], ['updater', 'Check for updates']] as const).map(([kind, text]) => (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={action.kind === kind}
                  disabled={disabled}
                  onClick={() => {
                    if (action.kind === kind) return;
                    setAction(kind === 'updater'
                      ? { kind: 'updater', label: UPDATER_LABEL }
                      : { kind: 'link', label: '', url: '' });
                  }}
                  className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
                    action.kind === kind ? 'bg-elevated text-content-primary shadow-sm' : 'text-content-muted'
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>
            <div className="mt-3 space-y-2">
              {action.kind === 'link' && (
                <div>
                  <p className="mb-1 text-[10.5px] font-semibold text-content-muted">Link</p>
                  <input
                    value={action.url}
                    disabled={disabled}
                    inputMode="url"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    onChange={(e) => {
                      const url = e.target.value;
                      // Follow the link with its suggested text until the text is typed by hand.
                      const followed = !action.label.trim() || action.label === suggestLinkLabel(action.url);
                      setAction({ kind: 'link', url, label: followed ? suggestLinkLabel(url) : action.label });
                    }}
                    placeholder="Paste the link here"
                    aria-label="Link"
                    aria-invalid={linkWrong}
                    className={fieldClass}
                    style={linkWrong ? { borderColor: 'var(--error)' } : undefined}
                  />
                  {linkWrong && (
                    <p className="mt-1 text-[10.5px] font-semibold text-error">Links can only open YouDO on GitHub or Telegram.</p>
                  )}
                  <p className="mt-1 text-[10.5px] text-content-muted">YouDO on GitHub or Telegram, like t.me/YouDO_Updates/54</p>
                </div>
              )}
              <div>
                <p className="mb-1 text-[10.5px] font-semibold text-content-muted">Button text</p>
                <input
                  value={action.label}
                  disabled={disabled}
                  maxLength={ACTION_LABEL_MAX}
                  onChange={(e) => setAction({ ...action, label: e.target.value })}
                  placeholder={action.kind === 'link' ? 'Filled in when you paste a link' : UPDATER_LABEL}
                  aria-label="Button text"
                  className={fieldClass}
                />
                {action.kind === 'link' && suggested && (
                  <p className="mt-1 text-[10.5px] text-content-muted">Suggested from the link. Change it if you like.</p>
                )}
                {action.kind === 'updater' && (
                  <p className="mt-1 text-[10.5px] text-content-muted">Opens YouDO’s own updater, which downloads and installs the new version.</p>
                )}
              </div>
            </div>
            {previewLabel && (action.kind === 'updater' || linkOk) && (
              <div className="mt-3 rounded-xl border border-dashed border-subtle p-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-content-muted">Members will see</p>
                <div className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-xl bg-secondary px-3.5 text-[12px] font-bold text-[color:var(--bg-base)]">
                  {action.kind === 'updater' ? <RefreshCw size={13} /> : <ExternalLink size={13} />}
                  {previewLabel}
                </div>
                <p className="mt-1.5 break-all text-[10.5px] text-content-muted">
                  {action.kind === 'updater' ? 'Opens the updater in the app.' : `Opens ${normalizeActionUrl(action.url)}`}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Admin: how the live update is doing: poll results, reactions and private replies. */
export function BroadcastResults({
  state,
  replies,
  names,
  busy,
  onEndPoll,
}: {
  state: UpdateState | null;
  replies: UpdateReply[];
  names: Map<string, string>;
  busy: boolean;
  onEndPoll: () => void;
}) {
  if (!state) return null;
  const reactionTotal = UPDATE_REACTIONS.reduce((sum, emoji) => sum + (state.reactions[emoji] ?? 0), 0);
  if (!state.poll && !state.replies && reactionTotal === 0) return null;
  return (
    <div className="mt-4 space-y-3 rounded-[16px] border border-subtle bg-base p-3.5">
      <p className="text-[10px] font-bold uppercase tracking-widest text-content-muted">Live update</p>
      {state.poll && (
        <div className="space-y-1.5">
          {state.poll.options.map((option, index) => {
            const count = state.poll!.counts?.[index] ?? 0;
            const pct = state.poll!.total > 0 ? Math.round((count / state.poll!.total) * 100) : 0;
            return (
              <div key={option} className="relative overflow-hidden rounded-lg border border-subtle px-2.5 py-1.5 text-[11.5px]">
                <span className="absolute inset-y-0 left-0 bg-primary-soft" style={{ width: `${pct}%` }} aria-hidden />
                <span className="relative flex justify-between gap-2">
                  <span className="text-content-primary">{option}</span>
                  <span className="tabular-nums text-content-secondary">{count} · {pct}%</span>
                </span>
              </div>
            );
          })}
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-[10.5px] text-content-muted">
              {state.poll.closed && <Lock size={10} aria-hidden />}
              {state.poll.total} {state.poll.total === 1 ? 'vote' : 'votes'}{state.poll.closed ? ' · ended' : ''}
            </span>
            {!state.poll.closed && (
              <button type="button" disabled={busy} onClick={onEndPoll} className="text-[11px] font-semibold text-error">
                End poll
              </button>
            )}
          </div>
        </div>
      )}
      {reactionTotal > 0 && (
        <p className="text-[12px] text-content-secondary">
          {UPDATE_REACTIONS.filter((emoji) => state.reactions[emoji]).map((emoji) => `${emoji} ${state.reactions[emoji]}`).join('   ')}
        </p>
      )}
      {state.replies && (
        <div>
          <p className="text-[11.5px] font-semibold text-content-primary">Private replies ({replies.length})</p>
          {replies.length === 0 ? (
            <p className="mt-1 text-[10.5px] text-content-muted">No replies yet.</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {replies.map((reply) => (
                <li key={reply.userId} className="rounded-lg bg-surface px-2.5 py-2 text-[11.5px]">
                  <p className="font-semibold text-content-primary">{names.get(reply.userId) ?? 'Board member'}</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-content-secondary">{reply.body}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
