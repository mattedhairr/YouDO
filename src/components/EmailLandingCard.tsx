import { useEffect, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { Browser } from '@capacitor/browser';
import { useAuth } from '../contexts/AuthContext';
import { useUiPrefs } from '../hooks/useUiPrefs';
import { answerLanding, fetchLandingAsk, GMAIL_SPAM_URL, landingDate, shouldCheckLanding, type LandingAnswer, type LandingAsk } from '../lib/emailLanding';
import './emailLanding.css';

const KEY = 'youdo-email-landing-v1';
type Saved = { checkedAt: number; ask: LandingAsk | null };

function readSaved(userId: string): Saved | null {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Saved>;
    const saved = all[userId];
    return saved && typeof saved.checkedAt === 'number' ? saved : null;
  } catch {
    return null;
  }
}
function writeSaved(userId: string, saved: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ [userId]: saved }));
  } catch { /* private mode: it asks again next time */ }
}

async function openGmail() {
  try {
    await Browser.open({ url: GMAIL_SPAM_URL, toolbarColor: '#171612' });
  } catch {
    window.open(GMAIL_SPAM_URL, '_blank', 'noopener,noreferrer');
  }
}

/**
 * "YouDO emailed you · where did it land?" on Today, for people emailed in the
 * last 14 days while the owner keeps it on. Spam (or Not found) asks them to tap
 * Not spam in Gmail; Inbox says thanks and goes; ✕ skips that email. Folded
 * (a more urgent card shows above it), it is one row that opens on a tap.
 */
export default function EmailLandingCard({ folded = false, onShown }: { folded?: boolean; onShown?: (shown: boolean) => void }) {
  const { user } = useAuth();
  const [{ legacyStyle }] = useUiPrefs();
  const userId = user?.id ?? '';
  const [ask, setAsk] = useState<LandingAsk | null>(() => (userId ? readSaved(userId)?.ask ?? null : null));
  const [stage, setStage] = useState<'ask' | 'spam' | 'missing' | 'inbox' | 'gone'>('ask');
  const [opened, setOpened] = useState(false);
  const shown = Boolean(userId && ask && stage !== 'gone');
  useEffect(() => {
    onShown?.(shown);
    return () => onShown?.(false);
  }, [shown, onShown]);

  useEffect(() => {
    if (!userId) return;
    const saved = readSaved(userId);
    setAsk(saved?.ask ?? null);
    if (!shouldCheckLanding(saved?.checkedAt ?? null, Date.now())) return;
    let live = true;
    fetchLandingAsk().then((next) => {
      writeSaved(userId, { checkedAt: Date.now(), ask: next });
      if (live) { setAsk(next); setStage('ask'); }
    }).catch(() => { /* offline or an older server: no card */ });
    return () => { live = false; };
  }, [userId]);

  useEffect(() => {
    if (stage !== 'inbox') return;
    const id = window.setTimeout(() => setStage('gone'), 4000);
    return () => window.clearTimeout(id);
  }, [stage]);

  if (!userId || !ask || stage === 'gone') return null;

  const answer = (choice: LandingAnswer) => {
    // Forget it here at once; if saving fails, the server asks again next time.
    writeSaved(userId, { checkedAt: 0, ask: null });
    answerLanding(ask.sendId, choice).then(
      () => writeSaved(userId, { checkedAt: Date.now(), ask: null }),
      () => undefined,
    );
    setStage(choice === 'skipped' ? 'gone' : choice);
  };
  const first = typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim().split(/\s+/)[0] : '';
  const cls = `email-landing ${legacyStyle ? 'is-legacy' : ''}`;
  const when = landingDate(ask.sentAt);

  if (stage === 'inbox') {
    return (
      <section className={`${cls} is-thanks`} role="status">
        <span className="email-landing-ok" aria-hidden>✓</span>
        <span><b>Thanks{first ? `, ${first}` : ''}</b><small>Good to know it reached your Inbox.</small></span>
      </section>
    );
  }

  if (stage === 'spam' || stage === 'missing') {
    return (
      <section className={cls} aria-label="Help YouDO's emails reach the Inbox">
        <button type="button" className="email-landing-close" onClick={() => setStage('gone')} aria-label="Close"><X size={15} /></button>
        <div className="email-landing-head">
          <span className="email-landing-icon" aria-hidden>{stage === 'spam' ? '⚠️' : '🔎'}</span>
          <span><b>Thanks for telling us</b><small>{stage === 'spam' ? 'It landed in Spam' : 'You couldn’t find it'}</small></span>
        </div>
        <p className="email-landing-text">
          {stage === 'spam'
            ? <>Please open it and tap <b>Not spam</b>. Gmail then learns that YouDO’s emails are safe, for you and for everyone. A short reply helps too.</>
            : <>Look in <b>Spam</b> and <b>Promotions</b> for “YouDO”. If it’s there, open it and tap <b>Not spam</b> (or move it to your Inbox).</>}
        </p>
        <div className="email-landing-row">
          <button type="button" className="email-landing-btn is-primary" onClick={() => void openGmail()}>Open Gmail</button>
          <button type="button" className="email-landing-btn" onClick={() => setStage('gone')}>Done</button>
        </div>
      </section>
    );
  }

  if (folded && !opened) {
    return (
      <button type="button" className={`${cls} email-landing-fold`} onClick={() => setOpened(true)}>
        <span className="email-landing-icon" aria-hidden>📬</span>
        <span className="email-landing-fold-text"><b>YouDO emailed you</b><small>Where did {ask.subject ? `“${ask.subject}”` : 'it'} land?</small></span>
        <span className="email-landing-fold-go">Answer</span>
        <ChevronRight size={16} className="email-landing-fold-chev" aria-hidden />
      </button>
    );
  }

  return (
    <section className={cls} aria-label="Where did YouDO's email land?">
      <button type="button" className="email-landing-close" onClick={() => answer('skipped')} aria-label="Don't ask about this email"><X size={15} /></button>
      <div className="email-landing-head">
        <span className="email-landing-icon" aria-hidden>📬</span>
        <span><b>YouDO emailed you</b><small>{[when, ask.subject && `“${ask.subject}”`].filter(Boolean).join(' · ')}</small></span>
      </div>
      <p className="email-landing-text">Our emails sometimes land in Gmail’s <b>Spam</b>. Where did this one go?</p>
      <div className="email-landing-row">
        <button type="button" className="email-landing-btn" onClick={() => answer('inbox')}><span aria-hidden>📥</span> Inbox</button>
        <button type="button" className="email-landing-btn" onClick={() => answer('spam')}><span aria-hidden>⚠️</span> Spam</button>
        <button type="button" className="email-landing-btn" onClick={() => answer('missing')}>Not found</button>
      </div>
    </section>
  );
}
