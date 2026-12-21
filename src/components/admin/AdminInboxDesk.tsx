import { useState } from 'react';
import { BadgeCheck, Flag, Hash, LifeBuoy, Trophy, type LucideIcon } from 'lucide-react';
import type { AdminHubData } from './useAdminHubData';
import { inboxItems, type InboxItem } from './adminHubShared';
import { AllCaughtUp, LargeTitle } from './AdminUI';
import AdminQueue from './AdminQueue';
import { RequestCard } from './AdminStories';
import HashtagRequestDesk from '../community/HashtagRequestDesk';

const LOOK: Record<InboxItem['kind'], { heading: string; icon: LucideIcon; tone: string }> = {
  report: { heading: 'Reports', icon: Flag, tone: 'is-red' },
  hashtag: { heading: 'Hashtag requests', icon: Hash, tone: '' },
  appeal: { heading: 'Appeals', icon: LifeBuoy, tone: 'is-grey' },
  backers: { heading: 'Backer claims', icon: BadgeCheck, tone: 'is-green' },
  story: { heading: 'Success stories', icon: Trophy, tone: 'is-amber' },
};
const dayMonth = (iso: string) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

/** Inbox on a computer: everything waiting on the left, the one picked open beside it. */
export default function AdminInboxDesk({ data, onRefresh, onOpenBackers, onOpenPerson }: {
  data: AdminHubData;
  onRefresh: () => Promise<void>;
  onOpenBackers: () => void;
  onOpenPerson: (id: string) => void;
}) {
  const [picked, setPicked] = useState('');
  const [status, setStatus] = useState('');
  // Settled here already: gone at once, even if the refresh after it fails.
  const [handled, setHandled] = useState<ReadonlySet<string>>(() => new Set());
  const shown = { ...data, hashtagRequests: data.hashtagRequests.filter((request) => !handled.has(request.id)) };
  const items = inboxItems(shown);
  const item = items.find((one) => one.key === picked) ?? items[0];
  const story = item?.kind === 'story' ? data.stories.find((one) => one.id === item.id) : undefined;
  const pick = (key: string) => { setPicked(key); setStatus(''); };

  return (
    <div className="ah-desk-split">
      <div className="ah-desk-left">
        <LargeTitle title="Inbox" subtitle={items.length ? `${items.length} waiting` : 'Nothing waiting'} />
        {items.map((one, index) => {
          const { heading, icon: Icon, tone } = LOOK[one.kind];
          return (
            <div key={one.key}>
              {items[index - 1]?.kind !== one.kind && <h3 className="yd-heading ah-inbox-heading">{heading}</h3>}
              <button type="button" className={`yd-row ah-inbox-row${one === item ? ' is-active' : ''}`} aria-current={one === item ? 'true' : undefined} onClick={() => pick(one.key)}>
                <span className={`yd-tile ${tone}`} aria-hidden><Icon size={16} strokeWidth={2} /></span>
                <span className="yd-row-main"><span className="yd-row-title truncate">{one.title}</span><span className="yd-row-text truncate">{one.text}</span></span>
                <time>{dayMonth(one.at)}</time>
              </button>
            </div>
          );
        })}
      </div>
      <section key={item?.key ?? 'none'} className="ah-desk-pane" aria-label={item?.title ?? 'Inbox'}>
        {!item && <AllCaughtUp text="Reports, hashtag requests, appeals, backer claims and success stories land here." />}
        {item?.kind === 'hashtag' && (
          <HashtagRequestDesk requests={shown.hashtagRequests.filter((request) => item.ids.includes(request.id))} names={data.names} onRefresh={onRefresh} onOpenPerson={onOpenPerson}
            onDone={(ids, text) => { setHandled((all) => new Set([...all, ...ids])); setStatus(text); }} />
        )}
        {story && <RequestCard story={story} onOpenPerson={onOpenPerson} onChanged={async (text) => { setStatus(text); await onRefresh(); }} />}
        {item && item.kind !== 'hashtag' && item.kind !== 'story' && (
          <AdminQueue data={data} filter="all" only={item} onFilter={() => {}} onRefresh={onRefresh} onOpenBackers={onOpenBackers} onOpenPerson={onOpenPerson} onOpenStories={() => {}} onStatus={setStatus} />
        )}
        {status && <p role="status" className="ah-status">{status}</p>}
      </section>
    </div>
  );
}
