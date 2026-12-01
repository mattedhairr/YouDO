import './dataRules.css';
import { useMemo, useState } from 'react';
import { ChevronRight, ShieldCheck } from 'lucide-react';
import Overlay from './Overlay';
import { useStore } from '../store';
import { backupSizeBytes, CHAT_HOURS, COMMUNITY_DELETE_DAYS, dataRuleGroups, DELETED_GOALS_KEEP, formatSize, MAX_BACKUP_BYTES, MAX_VISIT_SNAPSHOTS } from '../lib/dataRules';

/** Settings → Backup and data: what YouDO keeps and for how long, at the top of the page. */
export function DataRulesCard() {
  const { tasks, reminders, goals, sessionHistory, recentlyDeletedGoals, streakMeta } = useStore();
  const [open, setOpen] = useState(false);
  const used = useMemo(
    () => backupSizeBytes({ tasks: [...tasks, ...reminders], goals, sessionHistory, recentlyDeletedGoals, streakMeta }),
    [tasks, reminders, goals, sessionHistory, recentlyDeletedGoals, streakMeta],
  );
  const share = Math.min(1, used / MAX_BACKUP_BYTES);
  return (
    // A div, not a section: Settings resets every section's margin.
    <div className="dr-card" role="region" aria-label="How YouDO keeps your data">
      <div className="dr-top">
        <span className="dr-ic"><ShieldCheck size={17} strokeWidth={2.2} aria-hidden /></span>
        <div>
          <h3>Your study history is kept for good</h3>
          <p>Every session, on this phone and in your cloud backup. YouDO never deletes it on its own.</p>
        </div>
      </div>
      <div className="dr-size">
        <div className="dr-bar" role="meter" aria-valuemin={0} aria-valuemax={MAX_BACKUP_BYTES} aria-valuenow={used} aria-label="Backup size">
          <i style={{ width: `${share * 100}%` }} />
        </div>
        <span>Backup {formatSize(used)} of {formatSize(MAX_BACKUP_BYTES)}</span>
      </div>
      <ul className="dr-points">
        <li><span aria-hidden>🗑️</span><span>Deleted goals: the <b>last {DELETED_GOALS_KEEP}</b> can be brought back</span></li>
        <li><span aria-hidden>☁️</span><span>Cloud Restore Points: your <b>last {MAX_VISIT_SNAPSHOTS}</b> visits</span></li>
        <li><span aria-hidden>💬</span><span>Chats disappear after <b>{CHAT_HOURS} hours</b>; community messages are deleted <b>{COMMUNITY_DELETE_DAYS} days</b> later</span></li>
      </ul>
      <button type="button" className="dr-more" onClick={() => setOpen(true)}>
        How YouDO keeps your data <ChevronRight size={16} aria-hidden />
      </button>
      {open && <DataRulesSheet used={used} onClose={() => setOpen(false)} />}
    </div>
  );
}

function DataRulesSheet({ used, onClose }: { used: number; onClose: () => void }) {
  const groups = dataRuleGroups(used);
  return (
    <Overlay open onClose={onClose} align="bottom">
      <div className="ios-sheet sheet-up dr-sheet w-full max-w-md mx-auto" role="dialog" aria-label="How YouDO keeps your data">
        <div className="w-10 h-1 bg-border-subtle rounded-full opacity-70 mx-auto mt-2" />
        <header className="dr-head">
          <h2>How YouDO keeps your data</h2>
          <button type="button" onClick={onClose}>Done</button>
        </header>
        <div className="dr-body">
          <p className="dr-lead">What stays, for how long, and where.</p>
          {groups.map((g) => (
            <div key={g.title} className="dr-group">
              <h4>{g.title}</h4>
              {g.rules.map((r) => (
                <div key={r.title} className="dr-rule">
                  <span aria-hidden>{r.icon}</span>
                  <div><b>{r.title}</b><small>{r.detail}</small></div>
                  {r.keep && <em>{r.keep}</em>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </Overlay>
  );
}
