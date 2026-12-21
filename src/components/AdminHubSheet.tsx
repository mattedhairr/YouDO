import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, Crown, Home, Inbox, Loader2, RefreshCw, Sparkles, Users, type LucideIcon } from 'lucide-react';
import Overlay from './Overlay';
import { HubNavBar } from './hub/HubParts';
import AdminBackersReviewModal from './AdminBackersReviewModal';
import { setBackStep } from '../lib/backSteps';
import { can } from '../lib/adminHub';
import { ADMIN_QUEUE_EVENT } from '../hooks/useAdminHubCounts';
import { useAdminHubData } from './admin/useAdminHubData';
import AdminQueue from './admin/AdminQueue';
import AdminInboxDesk from './admin/AdminInboxDesk';
import DeskScene from '../desktop/DeskScene';
import { PeopleList, PersonPage } from './admin/AdminPeople';
import AdminCommunity from './admin/AdminCommunity';
import AdminOwner from './admin/AdminOwner';
import AdminHome from './admin/AdminHome';
import AdminEmail, { type EmailStart } from './admin/AdminEmail';
import AdminBackers from './admin/AdminBackers';
import { COMMUNITY_PAGE_TITLES, OWNER_PAGE_TITLES, queueCounts, type CommunityPage, type OwnerPage, type QueueFilter } from './admin/adminHubShared';
import { AllCaughtUp, LargeTitle } from './admin/AdminUI';
import { HubBackContext, type HubBack } from './admin/hubBack';
import '../signature.css';
import './community/community.css';
import './admin/adminHub.css';

type Tab = 'home' | 'queue' | 'people' | 'community' | 'owner';
type Page = { kind: 'person'; id: string; label?: string } | { kind: 'community'; page: CommunityPage } | { kind: 'owner'; page: OwnerPage }
  | { kind: 'email'; start?: EmailStart; key: number };

/** What the back button says when it leads back to this page. */
function pageLabel(page: Page): string {
  if (page.kind === 'community') return COMMUNITY_PAGE_TITLES[page.page];
  if (page.kind === 'owner') return OWNER_PAGE_TITLES[page.page];
  if (page.kind === 'email') return 'Email';
  return page.label ?? 'Card';
}

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Today', icon: Home },
  { id: 'queue', label: 'Inbox', icon: Inbox },
  { id: 'people', label: 'People', icon: Users },
  { id: 'community', label: 'Community', icon: Sparkles },
  { id: 'owner', label: 'Owner', icon: Crown },
];
const TAB_TITLES: Record<Tab, string> = { home: 'Today', queue: 'Inbox', people: 'People', community: 'Community', owner: 'Owner' };

/**
 * The Admin Hub, opened by holding the Settings button or from Settings → Admin Hub.
 * Five tabs; the Owner tab and the owner-only parts show only for the owner,
 * and the server refuses them to anyone else (supabase/admin_hub.sql).
 */
export default function AdminHubSheet({ userId, onClose, desk = false }: {
  userId: string;
  onClose: () => void;
  /** The computer layout: a side menu, and in every tab a list with what is picked open beside it. */
  desk?: boolean;
}) {
  const { data, error, refreshing, refresh } = useAdminHubData(userId);
  // On a computer: the card beside People, and what beside Today shows (the first thing waiting unless chosen).
  const [deskPerson, setDeskPerson] = useState<string | null>(null);
  const [deskSide, setDeskSide] = useState<{ kind: 'queue'; filter: QueueFilter } | { kind: 'stories' } | null>(null);
  const [deskCommunity, setDeskCommunity] = useState<CommunityPage | null>(null);
  const [deskOwner, setDeskOwner] = useState<OwnerPage>('growth');
  const [tab, setTab] = useState<Tab>('home');
  // Pages open on top of each other, so Back goes one level up (Backers → a card → back to Backers).
  const [pages, setPages] = useState<Page[]>([]);
  const page = pages.length ? pages[pages.length - 1] : null;
  const openPage = (next: Page) => {
    // On a computer these open beside their tab's list, not on top of it.
    if (desk && next.kind !== 'email') {
      if (next.kind === 'community') { setTab('community'); setDeskCommunity(next.page); }
      if (next.kind === 'owner') { setTab('owner'); setDeskOwner(next.page); }
      if (next.kind === 'person') { setTab('people'); setDeskPerson(next.id); }
      setPages([]);
      return;
    }
    setPages((list) => [...list, next]);
  };
  const closePage = useCallback(() => setPages((list) => list.slice(0, -1)), []);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [backersOpen, setBackersOpen] = useState(false);
  const [peopleKey, setPeopleKey] = useState(0);
  const body = useRef<HTMLElement>(null);
  // Screens inside a page (a send, Templates) take over the one back button (useHubBack); the latest wins.
  const [inners, setInners] = useState<{ id: number; entry: HubBack }[]>([]);
  const innerSeq = useRef(0);
  const registerBack = useCallback((entry: HubBack) => {
    innerSeq.current += 1;
    const id = innerSeq.current;
    setInners((list) => [...list, { id, entry }]);
    return () => setInners((list) => list.filter((item) => item.id !== id));
  }, []);
  const inner = inners.length ? inners[inners.length - 1].entry : null;

  // Android's Back reaches the Admin Hub through App: it steps back as the button does, then leaves the hub.
  useEffect(() => {
    setBackStep('admin', inner ? inner.back : page ? closePage : null);
    return () => setBackStep('admin', null);
  }, [page, inner, closePage]);
  useEffect(() => { body.current?.scrollTo?.(0, 0); }, [tab, page, inners.length]);
  // The Settings button's count follows what was handled here.
  useEffect(() => () => { window.dispatchEvent(new Event(ADMIN_QUEUE_EVENT)); }, []);

  const goBack = () => (inner ? inner.back() : page ? closePage() : onClose());
  const reload = async () => { await refresh(); window.dispatchEvent(new Event(ADMIN_QUEUE_EVENT)); };

  if (!data) {
    return (
      <Overlay open onClose={onClose} align="full" screen fullWidth={desk ? 'bleed' : undefined}>
        <div role="status" className="app-frame mx-auto flex h-full w-full max-w-md items-center justify-center gap-2 bg-base text-[12px] text-content-muted">
          {error ? <span className="px-6 text-center">{error}</span> : <><Loader2 size={16} className="animate-spin text-primary" /> Opening Admin Hub…</>}
        </div>
      </Overlay>
    );
  }

  const role = data.role;
  const tabs = TABS.filter((item) => item.id !== 'owner' || can(role, 'growth'));
  const counts = queueCounts(data);
  // Titles are large, inside each screen (v9.1); a deeper page that has none of its own gets one here.
  const pageTitle = page?.kind === 'community' ? COMMUNITY_PAGE_TITLES[page.page]
    : page?.kind === 'owner' && page.page !== 'growth' ? OWNER_PAGE_TITLES[page.page]
    : null;
  const openPerson = (id: string) => openPage({ kind: 'person', id });
  const openEmail = (start?: EmailStart) => openPage({ kind: 'email', start, key: Date.now() });
  const backTo = inner?.label ?? (pages.length > 1 ? pageLabel(pages[pages.length - 2]) : page ? TAB_TITLES[tab] : undefined);
  // A card names its person once loaded, so a page opened from it can say "‹ Anjali".
  // Today's second column on a computer: what was chosen, else the first thing waiting.
  const side = deskSide ?? (counts.stories > 0 ? { kind: 'stories' as const }
    : counts.all > 0 ? { kind: 'queue' as const, filter: (['reports', 'hashtags', 'appeals', 'backers'] as QueueFilter[]).find((key) => counts[key as keyof typeof counts] > 0) ?? 'all' }
    : null);
  const deskToday = desk && !page && tab === 'home';
  const deskPeople = desk && !page && tab === 'people';
  const communityPage: CommunityPage = deskCommunity ?? (counts.stories > 0 ? 'stories' : can(role, 'broadcast') ? 'broadcast' : 'hashtags');
  const backers = <AdminBackers pendingClaims={data.pendingBackers} onReviewClaims={() => setBackersOpen(true)} onEmail={openEmail} onOpenPerson={openPerson} />;
  const refreshButton = (
    <button type="button" className="hub-icon-button" disabled={refreshing} onClick={() => void reload()} aria-label="Refresh">
      <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
    </button>
  );
  const home = role ? (
    <AdminHome data={data} onQueue={(filter) => { if (desk) setDeskSide({ kind: 'queue', filter }); else { setQueueFilter(filter); setTab('queue'); } }}
      onStories={() => (desk ? setDeskSide({ kind: 'stories' }) : openPage({ kind: 'community', page: 'stories' }))}
      onBroadcast={() => (can(role, 'broadcast') ? openPage({ kind: 'community', page: 'broadcast' }) : setTab('community'))}
      onOwner={(next) => { setTab('owner'); if (next) openPage({ kind: 'owner', page: next }); }} />
  ) : null;
  const namePerson = (id: string, label: string) => setPages((list) => list.map((item) => (
    item.kind === 'person' && item.id === id && item.label !== label ? { ...item, label } : item)));

  return (
    <Overlay open onClose={goBack} align="full" screen fullWidth={desk ? 'bleed' : undefined}>
      <div className={desk
        ? `community-shell hub ah-apple ah-desk flex h-full w-full overflow-hidden bg-base${!page && !inner ? ' is-top' : ''}`
        : 'community-shell hub ah-apple app-frame mx-auto flex h-full w-full max-w-md flex-col overflow-hidden border-x border-subtle bg-base'}>
        <HubNavBar
          title=""
          subtitle={refreshing ? 'Refreshing…' : undefined}
          onBack={goBack}
          backLabel={backTo ? `Back to ${backTo}` : 'Close Admin Hub'}
          backText={backTo}
          actions={<>
            {role && !page && !desk && <span className="ah-role">{role === 'owner' ? 'Owner' : 'Admin'}</span>}
            {!desk && refreshButton}
          </>}
        />
        {desk && <DeskScene />}
        {error && <p role="status" className="mx-4 mt-2 text-[12px] text-error">{error}</p>}
        {!data.context.isAdmin || !role ? (
          <p className="ah-empty">Admin access is not available for this account.</p>
        ) : (
          <>
            <HubBackContext.Provider value={registerBack}>
            <main ref={body} className="ah-body">
              {pageTitle && <LargeTitle title={pageTitle} />}
              {page?.kind === 'person' && (
                <PersonPage key={page.id} id={page.id} role={role} selfId={userId} onEmail={openEmail}
                  onLoaded={(label) => namePerson(page.id, label)}
                  onChanged={() => { setPeopleKey((key) => key + 1); void reload(); }}
                  onDeleted={() => { closePage(); setPeopleKey((key) => key + 1); void reload(); }} />
              )}
              {page?.kind === 'community' && <AdminCommunity data={data} selfId={userId} page={page.page} onPage={(next) => openPage({ kind: 'community', page: next })} onRefresh={reload} onOpenPerson={openPerson} />}
              {page?.kind === 'email' && <AdminEmail key={page.key} role={role} selfId={userId} start={page.start} />}
              {page?.kind === 'owner' && page.page === 'backers' && backers}
              {page?.kind === 'owner' && page.page !== 'backers' && <AdminOwner data={data} page={page.page} onPage={(next) => openPage({ kind: 'owner', page: next })} onOpenPerson={openPerson} onRefresh={reload} />}
              {!page && tab === 'home' && !deskToday && home}
              {deskToday && (
                <div className="ah-desk-split">
                  <div className="ah-desk-left">{home}</div>
                  <section className="ah-desk-pane" aria-label="Needs you">
                    {side && <p className="ah-desk-eyebrow">Needs you</p>}
                    {!side ? <AllCaughtUp /> : side.kind === 'stories' ? (
                      <>
                        <LargeTitle title="Success stories" />
                        <AdminCommunity data={data} selfId={userId} page="stories" onPage={(next) => openPage({ kind: 'community', page: next })} onRefresh={reload} onOpenPerson={openPerson} />
                      </>
                    ) : (
                      <AdminQueue data={data} filter={side.filter} onFilter={(filter) => setDeskSide({ kind: 'queue', filter })} onRefresh={reload} onOpenBackers={() => setBackersOpen(true)} onOpenPerson={openPerson} onOpenStories={() => setDeskSide({ kind: 'stories' })} />
                    )}
                  </section>
                </div>
              )}
              {!page && tab === 'queue' && desk && <AdminInboxDesk data={data} onRefresh={reload} onOpenBackers={() => setBackersOpen(true)} onOpenPerson={openPerson} />}
              {!page && tab === 'queue' && !desk && <AdminQueue data={data} filter={queueFilter} onFilter={setQueueFilter} onRefresh={reload} onOpenBackers={() => setBackersOpen(true)} onOpenPerson={openPerson} onOpenStories={() => openPage({ kind: 'community', page: 'stories' })} />}
              {!page && tab === 'people' && !deskPeople && <PeopleList key={peopleKey} role={role} onOpen={openPerson} onEmail={() => openEmail()} />}
              {deskPeople && (
                <div className="ah-desk-split is-people">
                  <div className="ah-desk-left"><PeopleList key={peopleKey} role={role} onOpen={setDeskPerson} onEmail={() => openEmail()} selectedId={deskPerson} openFirst /></div>
                  {deskPerson && (
                    <section className="ah-desk-pane" aria-label="Their card">
                      <PersonPage key={deskPerson} id={deskPerson} role={role} selfId={userId} onEmail={openEmail}
                        onChanged={() => { setPeopleKey((key) => key + 1); void reload(); }}
                        onDeleted={() => { setDeskPerson(null); setPeopleKey((key) => key + 1); void reload(); }} />
                    </section>
                  )}
                </div>
              )}
              {!page && tab === 'community' && desk && (
                <div className="ah-desk-split">
                  <div className="ah-desk-left"><AdminCommunity data={data} selfId={userId} page={null} current={communityPage} onPage={setDeskCommunity} onRefresh={reload} /></div>
                  <section key={communityPage} className="ah-desk-pane" aria-label={COMMUNITY_PAGE_TITLES[communityPage]}>
                    <LargeTitle title={COMMUNITY_PAGE_TITLES[communityPage]} />
                    <AdminCommunity data={data} selfId={userId} page={communityPage} onPage={setDeskCommunity} onRefresh={reload} onOpenPerson={openPerson} />
                  </section>
                </div>
              )}
              {!page && tab === 'owner' && desk && (
                <div className="ah-desk-split">
                  <div className="ah-desk-left"><AdminOwner data={data} page={null} current={deskOwner} onPage={setDeskOwner} onOpenPerson={openPerson} onRefresh={reload} /></div>
                  <section key={deskOwner} className="ah-desk-pane" aria-label={OWNER_PAGE_TITLES[deskOwner]}>
                    {deskOwner !== 'growth' && <LargeTitle title={OWNER_PAGE_TITLES[deskOwner]} />}
                    {deskOwner === 'backers' ? backers : <AdminOwner data={data} page={deskOwner} onPage={setDeskOwner} onOpenPerson={openPerson} onRefresh={reload} />}
                  </section>
                </div>
              )}
              {!page && tab === 'community' && !desk && <AdminCommunity data={data} selfId={userId} page={null} onPage={(next) => openPage({ kind: 'community', page: next })} onRefresh={reload} />}
              {!page && tab === 'owner' && !desk && <AdminOwner data={data} page={null} onPage={(next) => openPage({ kind: 'owner', page: next })} onOpenPerson={openPerson} onRefresh={reload} />}
            </main>
            </HubBackContext.Provider>
            <nav className="ah-tabs" role="tablist" aria-label="Admin Hub">
              {desk && <div className="ah-desk-brand"><p>Admin Hub<small>{role === 'owner' ? 'Owner' : 'Admin'}</small></p>{refreshButton}</div>}
              {tabs.map(({ id, label, icon: Icon }) => {
                const count = id === 'queue' ? counts.all : 0;
                return (
                  <button key={id} type="button" role="tab" title={desk ? label : undefined} className="ah-tab" aria-selected={!page && tab === id}
                    aria-label={count ? `${label}, ${count} waiting` : label}
                    onClick={() => { setPages([]); setTab(id); if (id === 'queue') setQueueFilter('all'); }}>
                    <Icon size={20} strokeWidth={tab === id ? 2.3 : 1.8} aria-hidden />
                    {label}
                    {count > 0 && <span className="ah-tab-count" aria-hidden>{count > 99 ? '99+' : count}</span>}
                  </button>
                );
              })}
              {desk && (
                <button type="button" className="ah-desk-leave" title="Back to YouDO" onClick={onClose}>
                  <ChevronLeft size={16} aria-hidden /> Back to YouDO
                </button>
              )}
            </nav>
          </>
        )}
        {can(role, 'money') && <AdminBackersReviewModal open={backersOpen} onClose={() => { setBackersOpen(false); void reload(); }} />}
      </div>
    </Overlay>
  );
}
