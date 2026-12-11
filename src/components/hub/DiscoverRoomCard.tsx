import { Loader2 } from 'lucide-react';
import { HubAvatar } from './HubParts';
import { discoverFacts, formatDayAverage, type DiscoverRoom } from '../../lib/roomDiscover';

interface Props {
  room: DiscoverRoom;
  now: number;
  busy: boolean;
  notice?: { text: string; error?: boolean };
  onAsk: () => void;
}

/** One open room in Discover: who's in it, whether they study, and its week. */
export function DiscoverRoomCard({ room, now, busy, notice, onAsk }: Props) {
  const facts = discoverFacts(room, now);
  const quiet = facts.activity === 'quiet';
  const ask = (
    <button type="button" className={`hub-discover-ask ${quiet ? 'is-quiet' : ''}`} disabled={busy} onClick={onAsk}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : 'Ask to join'}
    </button>
  );
  const status = notice && (
    <span className={`hub-discover-notice ${notice.error ? 'text-error' : ''}`} role="status">{notice.text}</span>
  );

  if (quiet) {
    return (
      <div className="hub-group hub-discover-card is-quiet">
        <div className="hub-discover-head">
          <span className="hub-room-tile" aria-hidden>{room.description || '🔥'}</span>
          <span className="hub-discover-title">
            <b className="hub-truncate">{room.name}</b>
            <span>{facts.quietLabel} · {room.member_count} of {room.member_limit}</span>
          </span>
          {ask}
        </div>
        {status}
      </div>
    );
  }

  const seats = Array.from({ length: room.member_limit }, (_, i) => (i < room.member_count ? room.faces[i] ?? null : undefined));
  return (
    <div className="hub-group hub-discover-card">
      <div className="hub-discover-head">
        <span className="hub-room-tile" aria-hidden>{room.description || '🔥'}</span>
        <span className="hub-discover-title">
          <b className="hub-truncate">{room.name}</b>
          <span>{facts.subtitle}</span>
        </span>
        {ask}
      </div>
      {status}
      <div className="hub-discover-people">
        <span className="hub-discover-faces" aria-hidden>
          {seats.map((face, i) =>
            face === undefined ? <i key={i} className="is-open" /> : <HubAvatar key={i} url={face} size="xs" />,
          )}
        </span>
        <span className="hub-discover-seats">
          {facts.seatsLabel}
        </span>
        <span className={facts.activity === 'live' ? 'hub-discover-live' : 'hub-discover-ago'}>{facts.activityLabel}</span>
      </div>
      <div className="hub-discover-metrics">
        <span>
          <b>{formatDayAverage(facts.avgDayMs)}</b>
          <small>Avg a day each</small>
        </span>
        <span>
          <b>{facts.daysAtBar}<em> of 7</em></b>
          <small>Days at the bar</small>
        </span>
        <span>
          <span className="hub-discover-week" role="img" aria-label={`The bar was reached on ${facts.daysAtBar} of the last 7 days`}>
            {facts.dayKept.map((kept, i) => <i key={i} className={kept ? 'is-kept' : ''} />)}
          </span>
          <small>Last 7 days</small>
        </span>
      </div>
    </div>
  );
}
