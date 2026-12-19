import './photoNotice.css';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { avatarKind } from '../lib/profileAvatar';
import { dismissPhotoNotice, fetchPhotoNotice, photoNoticeWhy, type PhotoNotice } from '../lib/photoNotice';

/**
 * On Today, once: "Your profile photo was removed", with the admin's reason,
 * until the person closes it or chooses another photo (then it goes by itself).
 * Loaded lazily; asks the server once per app start.
 */
export default function PhotoNoticeCard({ onChooseAnother }: { onChooseAnother: () => void }) {
  const { user } = useAuth();
  const [notice, setNotice] = useState<PhotoNotice | null>(null);
  const hasPhoto = avatarKind(user?.user_metadata?.avatar_url) === 'photo';

  useEffect(() => {
    if (!user) return;
    let live = true;
    void fetchPhotoNotice().then((next) => { if (live) setNotice(next); });
    return () => { live = false; };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new photo answers it: the card goes, and so does the notice.
  useEffect(() => {
    if (notice && hasPhoto) {
      setNotice(null);
      void dismissPhotoNotice().catch(() => {});
    }
  }, [notice, hasPhoto]);

  if (!notice || hasPhoto) return null;
  const why = photoNoticeWhy(notice);
  const close = () => {
    setNotice(null);
    void dismissPhotoNotice().catch(() => {});
  };
  return (
    <section className="photo-notice" aria-label="Your profile photo was removed">
      <button type="button" className="photo-notice-x" aria-label="Close" onClick={close}><X size={16} /></button>
      <p className="photo-notice-eb">From YouDO</p>
      <h3>Your profile photo was removed</h3>
      <p>You’re back to 🎓 for now. You can choose another photo any time.</p>
      {why.length > 0 && (
        <div className="photo-notice-why">
          <small>Why</small>
          {why.map((line) => <span key={line}>{line}</span>)}
        </div>
      )}
      <div className="photo-notice-actions">
        <button type="button" className="is-primary" onClick={onChooseAnother}>Choose another</button>
        <button type="button" onClick={close}>OK</button>
      </div>
    </section>
  );
}
