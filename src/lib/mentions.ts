/**
 * @ mentions in exam hashtag rooms (never General): the list of people that
 * opens while an @name is typed, adding the chosen one, and the names shown in
 * the accent colour. The server notifies the person (supabase/community_push.sql),
 * with the same rule for a handle: @ at the start of a word, then letters,
 * digits and underscores.
 */

export interface MentionPerson {
  id: string;
  name: string;
  username?: string;
  avatarUrl?: string;
  backer: boolean;
}

const HANDLE = /^[A-Za-z0-9_]*$/;

/** The @name being typed just before the caret ("" right after the @), or null when none is. */
export function mentionQuery(draft: string, caret: number): string | null {
  const before = draft.slice(0, Math.max(0, Math.min(caret, draft.length)));
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && /[A-Za-z0-9_]/.test(before[at - 1])) return null; // an address like x@asha.in
  const typed = before.slice(at + 1);
  return HANDLE.test(typed) && typed.length <= 20 ? typed.toLowerCase() : null;
}

/** The draft with the @name being typed replaced by `@username `, and where the caret goes. */
export function insertMention(draft: string, caret: number, username: string): { text: string; caret: number } {
  const end = Math.max(0, Math.min(caret, draft.length));
  const at = draft.slice(0, end).lastIndexOf('@');
  if (at < 0) return { text: draft, caret: end };
  const rest = draft.slice(end).replace(/^[A-Za-z0-9_]*/, '').replace(/^ /, '');
  const added = `@${username} `;
  return { text: draft.slice(0, at) + added + rest, caret: at + added.length };
}

/**
 * The people offered for `query`: those who wrote in the room lately first
 * (newest first), then the room's other members in their order; never you or
 * anyone without a username; matched at the start of the username or of any
 * word of the name.
 */
export function mentionCandidates(members: MentionPerson[], recentAuthors: string[], query: string, selfId: string, limit = 6): MentionPerson[] {
  const q = query.toLowerCase();
  const order = new Map<string, number>();
  recentAuthors.forEach((id, index) => { if (!order.has(id)) order.set(id, index); });
  return members
    .filter((p) => p.id !== selfId && p.username)
    .filter((p) => !q || p.username!.toLowerCase().startsWith(q) || p.name.toLowerCase().split(/\s+/).some((word) => word.startsWith(q)))
    .map((p, index) => ({ p, rank: order.has(p.id) ? order.get(p.id)! : recentAuthors.length + index }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ p }) => p);
}

export type MessagePart = { text: string; mention?: string };

/** A message split into plain text and @names (each with its lowercased handle). */
export function splitMentions(body: string): MessagePart[] {
  const parts: MessagePart[] = [];
  const pattern = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{1,30})/g;
  let last = 0;
  for (let match = pattern.exec(body); match; match = pattern.exec(body)) {
    const start = match.index + match[1].length;
    if (start > last) parts.push({ text: body.slice(last, start) });
    parts.push({ text: `@${match[2]}`, mention: match[2].toLowerCase() });
    last = start + match[2].length + 1;
  }
  if (last < body.length) parts.push({ text: body.slice(last) });
  return parts;
}

/** Whether a message mentions `username` (case aside). */
export function mentionsUser(body: string, username: string | undefined): boolean {
  if (!username) return false;
  const handle = username.toLowerCase();
  return splitMentions(body).some((part) => part.mention === handle);
}
