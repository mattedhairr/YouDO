import { supabase } from './supabase';

/**
 * "Where did our email land?" While YouDO's emails may still go to Gmail's Spam,
 * people we emailed in the last 14 days get a card on Today: Inbox, Spam or Not
 * found (✕ skips it). The owner turns it on or off in Admin Hub → Email, where
 * staff see the answers (supabase/email_landing.sql).
 */
export type LandingAnswer = 'inbox' | 'spam' | 'missing' | 'skipped';
export interface LandingAsk { sendId: string; subject: string; sentAt: string }
export interface LandingCounts { inbox: number; spam: number; missing: number }
export interface LandingSummary { ask: boolean; days30: LandingCounts; sends: Record<string, LandingCounts> }

/** Gmail's Spam folder; on a phone with Gmail installed the link may open the app. */
export const GMAIL_SPAM_URL = 'https://mail.google.com/mail/u/0/#spam';
/** How often the app asks the server (at most), so a quick reopen costs nothing. */
export const LANDING_CHECK_EVERY_MS = 3 * 60 * 60 * 1000;

const record = (value: unknown): Record<string, unknown> | undefined => (value && typeof value === 'object' ? value as Record<string, unknown> : undefined);
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const count = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

export function parseLandingAsk(raw: unknown): LandingAsk | null {
  const row = record(raw);
  const sendId = text(row?.send_id);
  return sendId ? { sendId, subject: text(row?.subject), sentAt: text(row?.sent_at) } : null;
}

const counts = (raw: unknown): LandingCounts => {
  const row = record(raw);
  return { inbox: count(row?.inbox), spam: count(row?.spam), missing: count(row?.missing) };
};

export function parseLandingSummary(raw: unknown): LandingSummary {
  const row = record(raw);
  const sends: Record<string, LandingCounts> = {};
  if (Array.isArray(row?.sends)) for (const item of row.sends) {
    const id = text(record(item)?.send_id);
    if (id) sends[id] = counts(item);
  }
  return { ask: row?.ask !== false, days30: counts(row?.days30), sends };
}

/** "Inbox 3 · Spam 1 · 1 not found", or '' before anyone answers. */
export function landingLine(c: LandingCounts | undefined): string {
  if (!c) return '';
  return [c.inbox && `Inbox ${c.inbox}`, c.spam && `Spam ${c.spam}`, c.missing && `${c.missing} not found`].filter(Boolean).join(' · ');
}

/** Whether to ask the server again (never checked, an hour moved backwards, or 3 hours passed). */
export function shouldCheckLanding(lastChecked: number | null, now: number): boolean {
  return lastChecked === null || now < lastChecked || now - lastChecked >= LANDING_CHECK_EVERY_MS;
}

/** "5 Dec" in the phone's own words. */
export function landingDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export async function fetchLandingAsk(): Promise<LandingAsk | null> {
  const { data, error } = await supabase.rpc('email_landing_ask');
  if (error) throw new Error(error.message || 'Could not check your emails.');
  return parseLandingAsk(data);
}

export async function answerLanding(sendId: string, answer: LandingAnswer): Promise<void> {
  const { error } = await supabase.rpc('answer_email_landing', { send: sendId, answer });
  if (error) throw new Error(error.message || 'Could not save your answer.');
}

export async function fetchLandingSummary(): Promise<LandingSummary | null> {
  const { data, error } = await supabase.rpc('admin_email_landing');
  // An older server without email_landing.sql: the section simply doesn't show.
  if (error) return null;
  return parseLandingSummary(data);
}

export async function setLandingAsk(ask: boolean): Promise<void> {
  const { error } = await supabase.rpc('owner_set_email_landing_ask', { ask });
  if (error) throw new Error(error.message || 'Could not change this.');
}
