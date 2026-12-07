import { useState } from 'react';
import { MailCheck } from 'lucide-react';
import Toggle from '../Toggle';
import { setLandingAsk, type LandingSummary } from '../../lib/emailLanding';

/**
 * Admin Hub → Email: the "ask people to check Spam" switch (the owner's) and
 * what people answered in the last 30 days. Hidden on a server without it.
 */
export default function EmailLandingSection({ summary, owner, onChange }: {
  summary: LandingSummary | null;
  owner: boolean;
  onChange: (next: LandingSummary) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!summary) return null;
  const { inbox, spam, missing } = summary.days30;
  const answered = inbox + spam + missing;

  const toggle = async () => {
    setSaving(true);
    setError('');
    try {
      await setLandingAsk(!summary.ask);
      onChange({ ...summary, ask: !summary.ask });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not change this.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="yd-section mt-5" aria-label="Where our emails land">
      <h3 className="yd-heading">Where our emails land</h3>
      <div className="yd-card">
        <div className="yd-row">
          <span className="yd-tile is-amber" aria-hidden><MailCheck size={16} strokeWidth={2} /></span>
          <span className="yd-row-main"><span className="yd-row-title">Ask people to check Spam</span>
            <span className="yd-row-text">{summary.ask ? 'A card on Today asks where it landed' : 'Off: nobody is asked'}</span></span>
          {owner ? <Toggle checked={summary.ask} disabled={saving} onChange={() => void toggle()} label="Ask people to check Spam" />
            : <span className="ah-value">{summary.ask ? 'On' : 'Off'}</span>}
        </div>
        <div className="ah-landing">
          <p className="ah-landing-title">Last 30 days · {answered ? `${answered} answered` : 'no answers yet'}</p>
          {answered > 0 && (
            <>
              <div className="ah-landing-bar" aria-hidden>
                {inbox > 0 && <i className="is-inbox" style={{ flex: inbox }} />}
                {spam > 0 && <i className="is-spam" style={{ flex: spam }} />}
                {missing > 0 && <i className="is-missing" style={{ flex: missing }} />}
              </div>
              <p className="ah-landing-legend">
                <span><i className="is-inbox" />Inbox {inbox}</span>
                <span><i className="is-spam" />Spam {spam}</span>
                <span><i className="is-missing" />Not found {missing}</span>
              </p>
            </>
          )}
        </div>
      </div>
      {error && <p role="alert" className="ah-status">{error}</p>}
      <p className="yd-note">People you email see a card on Today for 14 days asking where it landed; Spam asks them to tap Not spam. Turn it off once most say Inbox.</p>
    </section>
  );
}
