import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ExamPoster, GoalNode } from '../types';
import { useStore } from '../store';
import { useAuth } from '../contexts/AuthContext';
import { clockNow, examStats } from '../lib/exam';
import { useGoalStreak } from '../hooks/useGoalStreak';
import { cleanPoster, POSTER_EXAM_MAX, POSTER_LINE_MAX, POSTER_NAME_MAX, POSTER_RANK_MAX, posterExam, posterFileName, posterView } from '../lib/poster';
import { drawPoster, pageColors, posterPngBase64 } from '../lib/posterDraw';
import { savePoster, sharePoster } from '../lib/posterSave';
import Overlay from './Overlay';
import Toggle from './Toggle';
import './posterSheet.css';

/**
 * The journey poster page: the poster drawn live at 1080 × 1920 on top, the
 * choices under it, Save and Share at the bottom. Only the choices are kept
 * (with the goal), so the poster can be opened and changed again any time.
 */
export default function PosterSheet({ goal, onClose }: { goal: GoalNode; onClose: () => void }) {
  const { tasks, sessionHistory, updateGoalNode } = useStore();
  const { user } = useAuth();
  const accountName = typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim() : '';
  const [prefs, setPrefs] = useState<ExamPoster>(() => cleanPoster(goal.exam?.poster) ?? {});
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stats = useMemo(() => examStats(goal, sessionHistory, tasks), [goal, sessionHistory, tasks]);
  const { streak } = useGoalStreak(goal, clockNow().today);
  const view = useMemo(() => posterView(goal, stats, prefs, accountName || null, streak), [goal, stats, prefs, accountName, streak]);
  const exam = posterExam(goal, prefs);

  useEffect(() => {
    if (canvasRef.current) drawPoster(canvasRef.current, view, pageColors());
  }, [view]);

  const set = (patch: Partial<ExamPoster>) => {
    setStatus(null);
    setPrefs((p) => ({ ...p, ...patch }));
  };
  // The saved time comes from the goal as stored, so closing after a Save never drops it.
  const keep = (extra: Partial<ExamPoster> = {}) =>
    updateGoalNode(goal.id, (n) => {
      const savedAt = n.exam?.poster?.savedAt ?? prefs.savedAt;
      return { ...n, exam: { ...(n.exam ?? {}), poster: { ...prefs, ...(savedAt ? { savedAt } : {}), ...extra } } };
    });
  const close = () => {
    keep();
    onClose();
  };
  const run = async (kind: 'save' | 'share') => {
    if (!canvasRef.current || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const png = posterPngBase64(canvasRef.current);
      const fileName = posterFileName(exam);
      if (kind === 'save') {
        const result = await savePoster(png, fileName);
        setStatus(result === 'saved' ? 'Saved to Photos · Pictures/YouDO' : result === 'downloaded' ? 'Downloaded' : 'This phone can’t save to Photos from YouDO. Use Share, then Save.');
        if (result !== 'unsupported') keep({ savedAt: Date.now() });
      } else {
        await sharePoster(png, fileName, `My ${exam} journey`);
        keep({ savedAt: Date.now() });
      }
    } catch (err) {
      const cancelled = /cancel/i.test(String((err as Error)?.message ?? err));
      if (!cancelled) setStatus(kind === 'save' ? 'Couldn’t save it. Try again, or use Share.' : 'Couldn’t share it. Try Save instead.');
    } finally {
      setBusy(false);
    }
  };

  const showName = prefs.showName !== false;
  return (
    <Overlay open onClose={close} align="full">
      <div className="ps-page">
        <div className="ps-bar">
          <button type="button" onClick={close} aria-label="Close"><X size={20} /></button>
          <b>Your poster</b>
          <span />
        </div>
        <div className="ps-preview">
          <canvas ref={canvasRef} aria-label={`Poster: ${view.heart.big}, ${exam}`} />
        </div>
        <div className="ps-group">
          <label className="ps-row">
            <span className="ps-ic" aria-hidden>👤</span>
            <span className="ps-t">Show a name</span>
            <Toggle checked={showName} label="Show a name" onChange={() => set({ showName: !showName })} />
          </label>
          {showName && (
            <label className="ps-row is-sub">
              <span className="ps-t">Name on poster<small>{prefs.name?.trim() ? 'Just for this poster' : 'From your account'}</small></span>
              <input value={prefs.name ?? ''} maxLength={POSTER_NAME_MAX} placeholder={accountName || 'Your name'} onChange={(e) => set({ name: e.target.value })} />
            </label>
          )}
          <label className="ps-row">
            <span className="ps-ic" aria-hidden>🎓</span>
            <span className="ps-t">Exam on poster<small>{prefs.examName?.trim() ? 'Just for this poster' : 'Your goal’s name'}</small></span>
            <input value={prefs.examName ?? ''} maxLength={POSTER_EXAM_MAX} placeholder={goal.title} onChange={(e) => set({ examName: e.target.value })} />
          </label>
          <label className="ps-row">
            <span className="ps-ic" aria-hidden>🏅</span>
            <span className="ps-t">Add my rank</span>
            <Toggle checked={Boolean(prefs.rankOn)} label="Add my rank" onChange={() => set({ rankOn: !prefs.rankOn })} />
          </label>
          {prefs.rankOn && (
            <label className="ps-row is-sub">
              <span className="ps-t">Rank<small>Your own words; YouDO doesn’t check it</small></span>
              <input value={prefs.rank ?? ''} maxLength={POSTER_RANK_MAX} placeholder="AIR 318" onChange={(e) => set({ rank: e.target.value })} />
            </label>
          )}
          <label className="ps-row">
            <span className="ps-ic" aria-hidden>⏱</span>
            <span className="ps-t">Show my hours</span>
            <Toggle checked={prefs.showHours !== false} label="Show my hours" onChange={() => set({ showHours: prefs.showHours === false })} />
          </label>
          <label className="ps-row">
            <span className="ps-ic" aria-hidden>✍️</span>
            <span className="ps-t">A line in my words</span>
            <input value={prefs.line ?? ''} maxLength={POSTER_LINE_MAX} placeholder="Optional" onChange={(e) => set({ line: e.target.value })} />
          </label>
        </div>
        {status && <p className="ps-status" role="status">{status}</p>}
        <div className="ps-actions">
          <button type="button" className="ps-btn" disabled={busy} onClick={() => void run('save')}>Save</button>
          <button type="button" className="ps-btn is-primary" disabled={busy} onClick={() => void run('share')}>Share</button>
        </div>
      </div>
    </Overlay>
  );
}
