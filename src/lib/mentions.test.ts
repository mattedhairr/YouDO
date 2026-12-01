import { describe, expect, it } from 'vitest';
import { insertMention, mentionCandidates, mentionQuery, mentionsUser, splitMentions, type MentionPerson } from './mentions';

const person = (id: string, name: string, username?: string): MentionPerson => ({ id, name, username, backer: false });

describe('the @ being typed', () => {
  it('finds the name after an @ at the start of a word', () => {
    expect(mentionQuery('Who is in? @a', 13)).toBe('a');
    expect(mentionQuery('@', 1)).toBe('');
    expect(mentionQuery('hi @Riya', 8)).toBe('riya');
  });

  it('ignores addresses, finished names and text without an @', () => {
    expect(mentionQuery('mail x@asha', 11)).toBeNull();
    expect(mentionQuery('@riya done', 10)).toBeNull();
    expect(mentionQuery('no mention', 10)).toBeNull();
  });

  it('only looks before the caret', () => {
    expect(mentionQuery('@aa then more', 3)).toBe('aa');
  });
});

describe('adding a person', () => {
  it('replaces the typed part with the username and a space', () => {
    expect(insertMention('Who is in? @a', 13, 'aarav')).toEqual({ text: 'Who is in? @aarav ', caret: 18 });
  });

  it('keeps the text after the caret, without a double space', () => {
    expect(insertMention('@ar see you', 3, 'arjun_k')).toEqual({ text: '@arjun_k see you', caret: 9 });
  });
});

describe('who is offered', () => {
  const members = [person('me', 'Rohan Verma', 'rohan'), person('a', 'Aarav Mehta', 'aarav'), person('b', 'Ananya Rao', 'ananya'), person('c', 'Kabir Singh', 'kabir'), person('d', 'No Handle')];

  it('puts recent writers first, then the rest, never you or people without a username', () => {
    expect(mentionCandidates(members, ['c', 'b'], '', 'me').map((p) => p.id)).toEqual(['c', 'b', 'a']);
  });

  it('matches the start of the username or of a word of the name', () => {
    expect(mentionCandidates(members, [], 'a', 'me').map((p) => p.id)).toEqual(['a', 'b']);
    expect(mentionCandidates(members, [], 'rao', 'me').map((p) => p.id)).toEqual(['b']);
    expect(mentionCandidates(members, [], 'ro', 'me')).toEqual([]);
  });

  it('keeps the list short', () => {
    const many = Array.from({ length: 10 }, (_, i) => person(`p${i}`, `Person ${i}`, `user${i}`));
    expect(mentionCandidates(many, [], 'user', 'me')).toHaveLength(6);
  });
});

describe('names in a message', () => {
  it('splits a message into text and @names', () => {
    expect(splitMentions('@riya that streak, @Kabir!')).toEqual([
      { text: '@riya', mention: 'riya' },
      { text: ' that streak, ' },
      { text: '@Kabir', mention: 'kabir' },
      { text: '!' },
    ]);
    expect(splitMentions('mail x@asha.in')).toEqual([{ text: 'mail x@asha.in' }]);
  });

  it('knows when a message mentions you', () => {
    expect(mentionsUser('@ROHAN you in?', 'rohan')).toBe(true);
    expect(mentionsUser('@rohanx you in?', 'rohan')).toBe(false);
    expect(mentionsUser('@rohan', undefined)).toBe(false);
  });
});
