import { lazy, Suspense, useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import BoardView from './BoardView';
import type { PaceRow, PaceWindow } from '../lib/paceBoard';
import UserProfileSheet from './UserProfileSheet';
import HubAuthGate from './HubAuthGate';
import PrivateHubView from './PrivateHubView';
import { requestOpenDm } from './hub/openDm';
import { OPEN_STORIES_EVENT, requestOpenStories } from './stories/openStories';
import { useUiPrefs } from '../hooks/useUiPrefs';

const StoriesHub = lazy(() => import('./stories/StoriesHub'));

export default function HubView({
  onOpenBoardSettings,
  activeTab = 'social',
  personalPace,
  onSwitchToPrivate,
  onSwitchToPublic,
  pendingCount,
  refreshPendingCount,
  refreshDmInbox,
  refreshSquadChat,
  dmsTabAttention,
  roomsTabAttention,
  desk = false,
}: {
  onOpenBoardSettings: () => void;
  activeTab?: 'social' | 'private';
  personalPace?: number;
  onSwitchToPrivate?: () => void;
  onSwitchToPublic?: () => void;
  pendingCount?: number;
  refreshPendingCount?: () => void;
  refreshDmInbox?: () => void;
  refreshSquadChat?: () => void;
  dmsTabAttention?: boolean;
  roomsTabAttention?: boolean;
  /** The computer layout (website, wide window, mouse). */
  desk?: boolean;
}) {
  const { user } = useAuth();
  const [{ legacyStyle }] = useUiPrefs();
  const [storiesOpen, setStoriesOpen] = useState(false);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  const [profileBoardPreview, setProfileBoardPreview] = useState<PaceRow | null>(null);
  const [profileBoardWindow, setProfileBoardWindow] = useState<PaceWindow>('week');
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });

  // The Hub header's Success stories button.
  useEffect(() => {
    const open = () => setStoriesOpen(true);
    window.addEventListener(OPEN_STORIES_EVENT, open);
    return () => window.removeEventListener(OPEN_STORIES_EVENT, open);
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const storiesButton = legacyStyle ? (
    <div className="flex justify-end mb-2">
      <button type="button" onClick={requestOpenStories} className="h-9 px-3 rounded-full bg-surface border border-subtle text-[12.5px] font-semibold text-content-primary">
        <span aria-hidden>🏆</span> Success stories
      </button>
    </div>
  ) : null;
  const storiesPage = storiesOpen ? (
    <Suspense fallback={null}><StoriesHub signedIn={Boolean(user)} onClose={() => setStoriesOpen(false)} /></Suspense>
  ) : null;

  if (!user) {
    return (
      <div className="w-full">
        {storiesButton}
        {storiesPage}
        <div key={activeTab} className="hub-screen-transition overflow-x-hidden">
          <HubAuthGate
            tab={activeTab}
            isOffline={!isOnline}
            onSwitchTab={(target) => {
              if (target === 'private') onSwitchToPrivate?.();
              else onSwitchToPublic?.();
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full">
      {storiesButton}
      {storiesPage}
      <div key={activeTab} className="hub-screen-transition overflow-x-hidden">
        {activeTab === 'social' ? (
          <BoardView
            desk={desk}
            onOpenBoardSettings={onOpenBoardSettings}
            onOpenProfile={(id, row, paceWindow) => {
              setProfileUserId(id);
              setProfileBoardPreview(row ?? null);
              if (paceWindow) setProfileBoardWindow(paceWindow);
            }}
            onMessage={(id) => {
              onSwitchToPrivate?.();
              requestOpenDm(id);
            }}
          />
        ) : (
          <PrivateHubView
            personalPace={personalPace}
            onSwitchToPublic={onSwitchToPublic}
            pendingCount={pendingCount}
            refreshPendingCount={refreshPendingCount}
            refreshDmInbox={refreshDmInbox}
            refreshSquadChat={refreshSquadChat}
            dmsTabAttention={dmsTabAttention}
            roomsTabAttention={roomsTabAttention}
            desk={desk}
          />
        )}
      </div>

      <UserProfileSheet
        userId={profileUserId}
        boardPreview={profileBoardPreview}
        boardPaceWindow={profileBoardWindow}
        onClose={() => {
          setProfileUserId(null);
          setProfileBoardPreview(null);
        }}
        onMessage={() => {
          const target = profileUserId;
          setProfileUserId(null);
          onSwitchToPrivate?.();
          if (target) requestOpenDm(target);
        }}
      />
    </div>
  );
}
