import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { hapticSuccess } from '../../lib/haptics';
import { deleteQuietRoom, fetchQuietRooms } from '../../lib/quietRoomsApi';
import { memberList, quietRoomNotice, type QuietRoom } from '../../lib/roomDiscover';
import Overlay from '../Overlay';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'Never');

/** Owner → Community → Quiet rooms: rooms nobody studied in for 30+ days. */
export default function AdminQuietRooms({ onChanged }: { onChanged: () => void }) {
  const [rooms, setRooms] = useState<QuietRoom[] | null | undefined>(undefined);
  const [confirm, setConfirm] = useState<QuietRoom | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    let live = true;
    void fetchQuietRooms().then((list) => { if (live) setRooms(list); });
    return () => { live = false; };
  }, []);

  const remove = async () => {
    if (!confirm) return;
    setBusy(true);
    const res = await deleteQuietRoom(confirm.id);
    setBusy(false);
    if (res.ok) {
      hapticSuccess();
      setStatus(`${confirm.name} is deleted. ${confirm.member_count ? 'Its members see a note in Rooms.' : ''}`.trim());
      setRooms((list) => list?.filter((r) => r.id !== confirm.id));
      onChanged();
    } else {
      setStatus(res.error);
    }
    setConfirm(null);
  };

  if (rooms === undefined) return <div className="ah-page"><p className="ah-empty"><Loader2 size={16} className="inline animate-spin" /> Loading…</p></div>;
  if (rooms === null) return <div className="ah-page"><p className="ah-empty">Quiet rooms need a server update first.</p></div>;

  return (
    <div className="ah-page">
      {status && <p className="yd-note" role="status">{status}</p>}
      {rooms.length === 0 ? (
        <p className="ah-empty">Every room was used in the last 30 days.</p>
      ) : rooms.map((room) => (
        <section key={room.id} className="yd-section">
          <div className="yd-card ah-quiet-room">
            <div className="ah-quiet-head">
              <span className="hub-room-tile" aria-hidden>{room.description || '🔥'}</span>
              <span className="yd-row-main">
                <span className="yd-row-title">{room.name}</span>
                <span className="yd-row-text">{room.member_count ? memberList(room.usernames) : 'No members'}</span>
              </span>
            </div>
            <div className="yd-row"><span className="yd-row-main"><span className="yd-row-title">Last studied</span></span><span className="ah-value">{room.last_active_at ? `${day(room.last_active_at)} · ${room.quiet_days} days ago` : 'Not in 40 days'}</span></div>
            <div className="yd-row"><span className="yd-row-main"><span className="yd-row-title">Members</span></span><span className="ah-value">{room.member_count}</span></div>
            <div className="yd-row"><span className="yd-row-main"><span className="yd-row-title">In Discover</span></span><span className="ah-value">{room.open ? 'Hidden while quiet' : 'Invite only'}</span></div>
            <div className="ah-quiet-actions">
              <button type="button" className="ah-btn is-danger" onClick={() => setConfirm(room)}>Delete room</button>
            </div>
          </div>
        </section>
      ))}
      <p className="yd-note">Rooms leave Discover by themselves after 14 quiet days and come back when someone studies there. Nothing is deleted unless you tap Delete; the members are told.</p>

      <Overlay open={confirm !== null} onClose={() => !busy && setConfirm(null)}>
        {confirm && (
          <div className="ah-alert" role="alertdialog" aria-labelledby="ah-quiet-confirm">
            <h4 id="ah-quiet-confirm">Delete {confirm.name}?</h4>
            <p>
              {confirm.member_count
                ? `${confirm.member_count === 1 ? 'Its member' : `Its ${confirm.member_count} members`}, ${memberList(confirm.usernames)}, ${confirm.member_count === 1 ? 'gets' : 'get'} a note: “${quietRoomNotice(confirm)}” `
                : ''}
              Its chat goes with it. This can’t be undone.
            </p>
            <div className="ah-alert-buttons">
              <button type="button" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
              <button type="button" className="is-strong ah-alert-danger" disabled={busy} onClick={() => void remove()}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : 'Delete'}
              </button>
            </div>
          </div>
        )}
      </Overlay>
    </div>
  );
}
