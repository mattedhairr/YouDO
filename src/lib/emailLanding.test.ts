import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc: mocks.rpc } }));
import { answerLanding, fetchLandingAsk, fetchLandingSummary, LANDING_CHECK_EVERY_MS, landingLine, parseLandingAsk, parseLandingSummary, setLandingAsk, shouldCheckLanding } from './emailLanding';

beforeEach(() => mocks.rpc.mockReset());

describe('where our emails land', () => {
  it('reads the email to ask about, or nothing', () => {
    expect(parseLandingAsk({ send_id: 's1', subject: 'Thank you', sent_at: '2026-12-05T10:00:00Z' }))
      .toEqual({ sendId: 's1', subject: 'Thank you', sentAt: '2026-12-05T10:00:00Z' });
    expect(parseLandingAsk(null)).toBeNull();
    expect(parseLandingAsk({ subject: 'no id' })).toBeNull();
  });

  it('reads the answers, per email, without trusting odd rows', () => {
    const s = parseLandingSummary({ ask: false, days30: { inbox: 6, spam: '2', missing: -1 }, sends: [{ send_id: 'a', inbox: 3, spam: 1 }, { inbox: 9 }] });
    expect(s.ask).toBe(false);
    expect(s.days30).toEqual({ inbox: 6, spam: 2, missing: 0 });
    expect(s.sends).toEqual({ a: { inbox: 3, spam: 1, missing: 0 } });
    expect(parseLandingSummary({}).ask).toBe(true);
  });

  it('says each email’s answers in one short line', () => {
    expect(landingLine({ inbox: 3, spam: 1, missing: 1 })).toBe('Inbox 3 · Spam 1 · 1 not found');
    expect(landingLine({ inbox: 0, spam: 2, missing: 0 })).toBe('Spam 2');
    expect(landingLine({ inbox: 0, spam: 0, missing: 0 })).toBe('');
    expect(landingLine(undefined)).toBe('');
  });

  it('asks the server at most every 3 hours', () => {
    const now = 1_000_000_000;
    expect(shouldCheckLanding(null, now)).toBe(true);
    expect(shouldCheckLanding(now - 60_000, now)).toBe(false);
    expect(shouldCheckLanding(now - LANDING_CHECK_EVERY_MS, now)).toBe(true);
    expect(shouldCheckLanding(now + 60_000, now)).toBe(true);
  });

  it('talks to the server with the right names', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { send_id: 's1', subject: 'Hi', sent_at: '' }, error: null });
    expect((await fetchLandingAsk())?.sendId).toBe('s1');
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    await answerLanding('s1', 'spam');
    expect(mocks.rpc).toHaveBeenLastCalledWith('answer_email_landing', { send: 's1', answer: 'spam' });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    await setLandingAsk(false);
    expect(mocks.rpc).toHaveBeenLastCalledWith('owner_set_email_landing_ask', { ask: false });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Could not find the function' } });
    expect(await fetchLandingSummary()).toBeNull();
  });
});
