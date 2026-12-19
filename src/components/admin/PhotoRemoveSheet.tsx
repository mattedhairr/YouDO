import { useState } from 'react';
import Overlay from '../Overlay';
import { cleanPhotoNote, PHOTO_NOTE_MAX, PHOTO_REASONS, type PhotoReason } from '../../lib/photoNotice';

/**
 * Admin Hub → a person's card → Remove photo: a reason first, then the photo
 * goes and the person sees why on Today. Nothing happens until Remove photo.
 */
export default function PhotoRemoveSheet({ name, busy, onCancel, onRemove }: {
  name: string;
  busy: boolean;
  onCancel: () => void;
  onRemove: (reason: PhotoReason, note: string | null) => void;
}) {
  const [reason, setReason] = useState<PhotoReason | null>(null);
  const [note, setNote] = useState('');
  const first = name.split(/\s+/)[0] || name;
  const needsNote = reason === 'other' && !cleanPhotoNote(note);
  return (
    <Overlay open onClose={onCancel} align="bottom">
      <div className="ios-sheet sheet-up ah-photo-sheet w-full max-w-md mx-auto" role="dialog" aria-label={`Remove ${first}’s photo`}>
        <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mx-auto mt-2" />
        <h2>Remove {first}’s photo?</h2>
        <p className="ah-photo-lead">They go back to 🎓 and see why on their Today screen. They can choose another photo.</p>
        <div className="ah-photo-reasons" role="radiogroup" aria-label="Why">
          {PHOTO_REASONS.map((item) => (
            <button key={item.id} type="button" role="radio" aria-checked={reason === item.id}
              className={reason === item.id ? 'is-on' : undefined} onClick={() => setReason(item.id)}>
              {item.label}<span aria-hidden />
            </button>
          ))}
        </div>
        <label className="ah-photo-note">
          <span className="sr-only">A short note for them</span>
          <input value={note} maxLength={PHOTO_NOTE_MAX} onChange={(event) => setNote(event.target.value)}
            placeholder={reason === 'other' ? 'Say why, in a few words' : 'A short note for them (optional)'} />
          {note.length > PHOTO_NOTE_MAX - 20 && <small>{PHOTO_NOTE_MAX - note.length} left</small>}
        </label>
        <button type="button" className="ah-btn is-danger ah-photo-go" disabled={busy || !reason || needsNote}
          onClick={() => reason && onRemove(reason, cleanPhotoNote(note))}>
          Remove photo
        </button>
        <button type="button" className="ah-photo-cancel" onClick={onCancel}>Cancel</button>
      </div>
    </Overlay>
  );
}
