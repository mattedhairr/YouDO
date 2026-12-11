import { Compass } from 'lucide-react';
import { HubEmpty, HubSection } from './HubParts';
import { DiscoverRoomCard } from './DiscoverRoomCard';
import { splitDiscover, type DiscoverRoom } from '../../lib/roomDiscover';

const FOOTER = 'Numbers are room averages. You see names only after you join.';

/** Discover with room stats, and the quiet rooms under it. Loaded when Rooms opens. */
export default function DiscoverSections({ rooms, now, busyId, notice, onAsk }: {
  rooms: DiscoverRoom[];
  now: number;
  busyId: string | null;
  notice: { id: string; text: string; error?: boolean } | null;
  onAsk: (room: DiscoverRoom) => void;
}) {
  const { active, quiet } = splitDiscover(rooms, now);
  const card = (room: DiscoverRoom) => (
    <DiscoverRoomCard
      key={room.id}
      room={room}
      now={now}
      busy={busyId === room.id}
      notice={notice?.id === room.id ? notice : undefined}
      onAsk={() => onAsk(room)}
    />
  );
  return (
    <>
      <HubSection title="Discover" aside={rooms.length ? `${rooms.length} open` : undefined} footer={active.length && !quiet.length ? FOOTER : undefined}>
        {active.length ? (
          <div className="hub-discover-list">{active.map(card)}</div>
        ) : (
          <div className="hub-group">
            <HubEmpty icon={<Compass size={24} />} title="Nothing to discover" text="Open rooms you can ask to join will appear here." />
          </div>
        )}
      </HubSection>
      {quiet.length > 0 && (
        <HubSection title="Quiet lately" footer={FOOTER}>
          <div className="hub-discover-list">{quiet.map(card)}</div>
        </HubSection>
      )}
    </>
  );
}
