import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  fetchBackupData,
  fetchLiveBackupMeta,
  fetchVisitSnapshotData,
  listVisitSnapshots,
  resetVisitSnapshotFreeze,
  saveSafetyCopy,
  upsertLiveBackup,
  deleteLiveBackup,
  type VisitSnapshotMeta,
} from '../lib/cloudBackup';
import { fetchLiveRevision } from '../lib/cloudBackup';
import { clearSyncBases } from '../lib/syncBase';
import { supabase } from '../lib/supabase';
import { changeVerifiedCredentials } from '../lib/accountCredentials';
import { resolveAuthRedirectUrl } from '../lib/authRedirect';
import { assertWorkspaceUnchanged, finishAccountSignOut, prepareAccountSignOut, type WorkspaceSnapshot } from '../lib/workspaceReplacement';
import { matchesRecoveryGrant, nextRecoveryGrant, updatePasswordWithRecoveryToken, type RecoveryGrant } from '../lib/passwordRecovery';
import { isAuthRecoveryUrl } from '../lib/authRedirect';
import { requestAccountDeletion } from '../lib/accountDeletion';
import { updateAccountProfile } from '../lib/accountProfile';
import { keepCachedWorkspaceOffline, readCachedWorkspaceUser } from '../lib/offlineAuth';
import { checkAccountAvailability, type AccountAvailability } from '../lib/accountAvailability';
import { releasePushToken } from '../lib/pushNotifications';

interface AuthActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

type SignOutOptions = { clearWorkspace?: false } | { clearWorkspace: true; syncedWorkspace: WorkspaceSnapshot };

interface AuthContextType {
  user: User | null;
  loading: boolean;
  recoveryAuthorizedUserId: string | null;
  accountNotice: string | null;
  changeRecoveredPassword: (password: string) => Promise<AuthActionResult>;
  cancelPasswordRecovery: () => void;
  signOut: (options?: SignOutOptions) => Promise<AuthActionResult>;
  verifyAccount: () => Promise<AccountAvailability>;
  deleteAccount: () => Promise<AuthActionResult>;
  updateProfile: (profile: { fullName?: string; avatarUrl?: string }) => Promise<boolean>;
  changeEmail: (currentPassword: string, nextEmail: string) => Promise<AuthActionResult>;
  changePassword: (currentPassword: string, nextPassword: string) => Promise<AuthActionResult>;
  deleteCloudBackup: () => Promise<boolean>;
  updateCloudBackup: (
    backupData: unknown,
    options: { expectedRevision: number; expectedUserId?: string; requireSafetyCopy?: boolean },
  ) => Promise<{ ok: boolean; error?: string; revision?: number }>;
  fetchCloudBackup: () => Promise<string | null>;
  fetchLiveBackupRevision: (expectedUserId: string) => Promise<number | null>;
  fetchLiveBackupInfo: (expectedUserId?: string) => Promise<{ backupData: string; updatedAt: string; revision: number } | null>;
  listVisitSnapshots: () => Promise<VisitSnapshotMeta[]>;
  fetchVisitSnapshot: (snapshotId: string) => Promise<string | null>;
  /** Save a copy as a cloud restore point (e.g. this device before a combine). */
  saveSafetyCopy: (backupData: unknown, expectedUserId: string) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: false,
  recoveryAuthorizedUserId: null,
  accountNotice: null,
  changeRecoveredPassword: async () => ({ ok: false, error: 'Not initialized' }),
  cancelPasswordRecovery: () => undefined,
  signOut: async () => ({ ok: false, error: 'Not initialized' }),
  verifyAccount: async () => 'unknown',
  deleteAccount: async () => ({ ok: false, error: 'Not initialized' }),
  updateProfile: async () => false,
  changeEmail: async () => ({ ok: false, error: 'Not initialized' }),
  changePassword: async () => ({ ok: false, error: 'Not initialized' }),
  deleteCloudBackup: async () => false,
  updateCloudBackup: async () => ({ ok: false, error: 'Not initialized' }),
  fetchCloudBackup: async () => null,
  fetchLiveBackupInfo: async () => null,
  fetchLiveBackupRevision: async () => null,
  listVisitSnapshots: async () => [],
  fetchVisitSnapshot: async () => null,
  saveSafetyCopy: async () => false,
});

// Supabase may finish processing a redirect before React effects subscribe.
// Register during module loading so a genuine recovery callback is not lost.
let earlyRecoveryGrant: RecoveryGrant | null = null;
if (typeof window !== 'undefined') {
  supabase.auth.onAuthStateChange((event, session) => {
    earlyRecoveryGrant = nextRecoveryGrant(earlyRecoveryGrant, event, session, isAuthRecoveryUrl(window.location.search));
  });
}

const SIGN_IN_NEEDED = 'Your sign-in needs renewing. Nothing was changed; reconnect and try again.';

async function currentUserId(): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user?.id ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [cachedAtBoot] = useState(readCachedWorkspaceUser);
  const [user, setUser] = useState<User | null>(cachedAtBoot);
  const [loading, setLoading] = useState(!cachedAtBoot);
  const [recoveryAuthorizedUserId, setRecoveryAuthorizedUserId] = useState<string | null>(null);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const recoveryGrant = useRef<RecoveryGrant | null>(null);
  const recoveryRequestPending = useRef(false);
  const currentAuthUserId = useRef<string | null>(null);
  const lastSeenAccountId = useRef<string | null>(cachedAtBoot?.id ?? null);
  const accountSwitchVersion = useRef(0);
  const accountCheckInFlight = useRef<{ accountId: string; promise: Promise<AccountAvailability> } | null>(null);
  const deletionInProgress = useRef(false);

  useEffect(() => {
    let authEventSeen = false;
    recoveryGrant.current = earlyRecoveryGrant;
    setRecoveryAuthorizedUserId(earlyRecoveryGrant?.userId ?? null);
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!authEventSeen) {
        currentAuthUserId.current = session?.user?.id ?? null;
        if (session?.user?.id) lastSeenAccountId.current = session.user.id;
        setUser(current => keepCachedWorkspaceOffline('INITIAL_SESSION', session?.user ?? null,
          readCachedWorkspaceUser(), navigator.onLine) ? current : session?.user ?? null);
      }
      setLoading(false);
    }).catch(() => setLoading(false));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      authEventSeen = true;
      const nextId = session?.user?.id ?? null;
      if (nextId && lastSeenAccountId.current && nextId !== lastSeenAccountId.current) accountSwitchVersion.current += 1;
      if (nextId) lastSeenAccountId.current = nextId;
      recoveryGrant.current = earlyRecoveryGrant ?? nextRecoveryGrant(recoveryGrant.current, event, session, isAuthRecoveryUrl(window.location.search));
      setRecoveryAuthorizedUserId(recoveryGrant.current?.userId ?? null);
      currentAuthUserId.current = nextId;
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') {
        resetVisitSnapshotFreeze(session?.user?.id);
      }
      if (event === 'SIGNED_IN') setAccountNotice(null);
      const shouldKeepCachedUser = keepCachedWorkspaceOffline(event, session?.user ?? null,
        readCachedWorkspaceUser(), navigator.onLine);
      if (event === 'USER_UPDATED' && session?.user) {
        setUser(session.user);
      } else {
        setUser(current => (shouldKeepCachedUser ? current : session?.user ?? null));
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const cancelPasswordRecovery = () => {
    earlyRecoveryGrant = null;
    recoveryGrant.current = null;
    setRecoveryAuthorizedUserId(null);
  };

  const changeRecoveredPassword = async (password: string): Promise<AuthActionResult> => {
    if (password.length < 10) return { ok: false, error: 'Use at least 10 characters.' };
    if (recoveryRequestPending.current) return { ok: false, error: 'Password recovery is already in progress.' };
    const grant = recoveryGrant.current;
    if (!grant || currentAuthUserId.current !== grant.userId || !isAuthRecoveryUrl(window.location.search)) {
      return { ok: false, error: 'This reset link is invalid or has expired. Request a new one.' };
    }
    recoveryRequestPending.current = true;
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || recoveryGrant.current !== grant || !matchesRecoveryGrant(grant, session) || currentAuthUserId.current !== grant.userId) {
        return { ok: false, error: 'The account changed or this reset link expired. Request a new one.' };
      }
      await updatePasswordWithRecoveryToken(grant.accessToken, password);
      if (recoveryGrant.current !== grant || currentAuthUserId.current !== grant.userId) {
        return { ok: false, error: 'Password changed for the recovery account, but this device switched accounts. Sign in again.' };
      }
      cancelPasswordRecovery();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Unable to change password.' };
    } finally {
      recoveryRequestPending.current = false;
    }
  };

  const signOut = useCallback(async (options?: SignOutOptions): Promise<AuthActionResult> => {
    try {
      const accountId = user?.id ?? null;
      const switchVersion = accountSwitchVersion.current;
      if (options?.clearWorkspace) assertWorkspaceUnchanged(options.syncedWorkspace);
      const before = options?.clearWorkspace ? prepareAccountSignOut(accountId ?? '') : null;
      if (before) {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error || session?.user.id !== accountId || currentAuthUserId.current !== accountId || accountSwitchVersion.current !== switchVersion) {
          throw new Error('Account changed. The device workspace was not cleared.');
        }
      }
      resetVisitSnapshotFreeze();
      // Stop this account's pushes reaching the device while the session can still delete its row.
      await releasePushToken(accountId);
      // The same for the widgets' key, which lets a widget session light this account's room dot.
      const widgets = await import('../lib/homeWidgets').catch(() => null);
      await widgets?.forgetWidgetKey().catch(() => undefined);
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) {
        // Still signed in: the widgets keep their key.
        void widgets?.syncWidgetKey(accountId).catch(() => undefined);
        throw error;
      }
      if (accountSwitchVersion.current !== switchVersion) throw new Error('Account changed during sign-out. The device workspace was kept for safety.');
      setUser(null);
      // The home-screen widgets stop showing this account's plan, focus and rooms.
      void widgets?.clearWidgets().catch(() => undefined);
      if (before) {
        try {
          finishAccountSignOut(before);
          void clearSyncBases();
        } catch (failure) {
          return { ok: false, error: `Signed out, but the device workspace was kept for safety. ${failure instanceof Error ? failure.message : 'Open YouDO again before switching accounts.'}` };
        }
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to sign out.' };
    }
  }, [user?.id]);

  const verifyAccount = useCallback((): Promise<AccountAvailability> => {
    const accountId = user?.id;
    if (!accountId || !navigator.onLine || deletionInProgress.current) return Promise.resolve('unknown');
    if (accountCheckInFlight.current?.accountId === accountId) return accountCheckInFlight.current.promise;
    const switchVersion = accountSwitchVersion.current;
    const promise = (async (): Promise<AccountAvailability> => {
      const availability = await checkAccountAvailability(supabase.auth, accountId);
      if (availability !== 'gone' || deletionInProgress.current || accountSwitchVersion.current !== switchVersion
        || (currentAuthUserId.current !== null && currentAuthUserId.current !== accountId)) return availability === 'gone' ? 'unknown' : availability;
      // A vanished backup is not proof of deletion. Only the Auth server can
      // close this session, and the device workspace stays bound to its owner.
      const result = await signOut({ clearWorkspace: false });
      if (!result.ok) return 'unknown';
      setAccountNotice('This account is no longer available. YouDO signed out and kept its device copy separate from other accounts.');
      return 'gone';
    })();
    accountCheckInFlight.current = { accountId, promise };
    void promise.finally(() => {
      if (accountCheckInFlight.current?.promise === promise) accountCheckInFlight.current = null;
    });
    return promise;
  }, [user?.id, signOut]);

  useEffect(() => {
    if (!user?.id) return;
    let lastAttemptAt = 0;
    const check = () => {
      if (!navigator.onLine || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastAttemptAt < 1_500) return;
      lastAttemptAt = now;
      void verifyAccount();
    };
    check();
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    const interval = window.setInterval(check, 60_000);
    return () => {
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(interval);
    };
  }, [user?.id, verifyAccount]);

  const deleteAccount = async (): Promise<AuthActionResult> => {
    let serverDeleted = false;
    deletionInProgress.current = true;
    try {
      if (!user) throw new Error('Sign in before deleting an account.');
      const accountId = user.id;
      const switchVersion = accountSwitchVersion.current;
      const before = prepareAccountSignOut(accountId);
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || !session || session.user.id !== accountId || currentAuthUserId.current !== accountId || accountSwitchVersion.current !== switchVersion) {
        throw new Error('The account changed. Nothing was deleted. Reopen account settings.');
      }
      await requestAccountDeletion(accountId, session.access_token);
      serverDeleted = true;
      const { data: { session: latest } } = await supabase.auth.getSession();
      if ((latest && latest.user.id !== accountId) || (currentAuthUserId.current && currentAuthUserId.current !== accountId) || accountSwitchVersion.current !== switchVersion) {
        throw new Error('The confirmed account was deleted, but this device switched accounts. Its workspace was kept for safety.');
      }
      resetVisitSnapshotFreeze();
      if (latest) {
        const signedOut = await supabase.auth.signOut({ scope: 'local' });
        if (signedOut.error) throw new Error('The deleted account could not be signed out on this device. Reopen YouDO before switching accounts.');
      }
      if (accountSwitchVersion.current !== switchVersion) throw new Error('Account changed during deletion cleanup. The device workspace was kept for safety.');
      finishAccountSignOut(before);
      void clearSyncBases();
      setUser(null);
      // The widgets forget the deleted account's key (the server's copy went with it) and its plan.
      void import('../lib/homeWidgets').then((widgets) => widgets.forgetWidgetKey().finally(() => widgets.clearWidgets())).catch(() => undefined);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: `${serverDeleted ? 'The account was deleted, but this device copy was kept for safety. ' : ''}${err instanceof Error ? err.message : 'Unable to delete the account.'}`,
      };
    } finally {
      deletionInProgress.current = false;
    }
  };

  const updateProfile = async ({ fullName, avatarUrl }: { fullName?: string; avatarUrl?: string }): Promise<boolean> => {
    try {
      if (!user) throw new Error('Sign in before changing your profile.');
      const accountId = user.id;
      const data: Record<string, string> = {};
      if (fullName !== undefined) data.full_name = fullName;
      if (avatarUrl !== undefined) data.avatar_url = avatarUrl;
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || !session || session.user.id !== accountId || currentAuthUserId.current !== accountId) {
        throw new Error('Account changed. Profile edit cancelled.');
      }
      const updated = await updateAccountProfile(accountId, session.access_token, data);
      const { data: { session: latest } } = await supabase.auth.getSession();
      if (latest?.user.id === accountId && latest.access_token === session.access_token) {
        await supabase.auth.refreshSession().catch(() => undefined);
      }
      setUser(current => current?.id === accountId ? updated : current);
      return true;
    } catch (err) {
      console.error('Failed to update profile:', err);
      return false;
    }
  };

  const changeEmail = async (currentPassword: string, nextEmail: string): Promise<AuthActionResult> => {
    try {
      const cleanEmail = nextEmail.trim().toLowerCase();
      if (!cleanEmail || !/^\S+@\S+\.\S+$/.test(cleanEmail)) {
        return { ok: false, error: 'Enter a valid new email address.' };
      }
      if (cleanEmail === user?.email?.toLowerCase()) {
        return { ok: false, error: 'That is already your account email.' };
      }
      if (!user) return { ok: false, error: 'Sign in before changing your email.' };
      const emailRedirectTo = resolveAuthRedirectUrl(import.meta.env.VITE_AUTH_REDIRECT_URL);
      const result = await changeVerifiedCredentials(user, currentPassword, { email: cleanEmail }, { emailRedirectTo });
      if (!result.ok) return result;
      const updated = result.user;
      if (updated) setUser(current => current?.id === updated.id ? updated : current);
      return {
        ok: true,
        message: (updated?.new_email
          ? 'Email change requested. Check both your current and new inboxes.'
          : 'Account email changed.') + (result.cleanupWarning ? ' The temporary security session could not be closed; review your account sessions when connected.' : ''),
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to change email.' };
    }
  };

  const changePassword = async (currentPassword: string, nextPassword: string): Promise<AuthActionResult> => {
    try {
      if (nextPassword.length < 10) return { ok: false, error: 'Use at least 10 characters.' };
      if (nextPassword === currentPassword) return { ok: false, error: 'Choose a different password.' };
      if (!user) return { ok: false, error: 'Sign in before changing your password.' };
      const result = await changeVerifiedCredentials(user, currentPassword, { password: nextPassword });
      if (!result.ok) return result;
      const updated = result.user;
      if (updated) setUser(current => current?.id === updated.id ? updated : current);
      return { ok: true, message: 'Password changed. Use your new password when asked to sign in again.' + (result.cleanupWarning ? ' The temporary security session could not be closed; review your account sessions when connected.' : '') };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to change password.' };
    }
  };

  const deleteCloudBackup = async (): Promise<boolean> => {
    try {
      const userId = await currentUserId();
      if (!userId) return false;
      return await deleteLiveBackup(userId);
    } catch (err) {
      console.error('deleteCloudBackup failed:', err);
      return false;
    }
  };

  const updateCloudBackup = async (
    backupData: unknown,
    options: { expectedRevision: number; expectedUserId?: string; requireSafetyCopy?: boolean },
  ): Promise<{ ok: boolean; error?: string; revision?: number }> => {
    try {
      const userId = await currentUserId();
      if (!userId) return { ok: false, error: 'No active user session found. Please sign in again.' };
      if (userId !== (options.expectedUserId ?? user?.id)) return { ok: false, error: 'Account changed. This workspace was not uploaded.' };
      const jsonStr = typeof backupData === 'string' ? backupData : JSON.stringify(backupData);
      return await upsertLiveBackup(userId, jsonStr, { expectedRevision: options.expectedRevision, requireSafetyCopy: options.requireSafetyCopy });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown network error';
      console.error('updateCloudBackup failed:', err);
      return { ok: false, error: message };
    }
  };

  const fetchCloudBackup = async (): Promise<string | null> => {
    try {
      const userId = await currentUserId();
      if (!userId) return null;
      return await fetchBackupData(userId);
    } catch (err) {
      console.error('fetchCloudBackup failed:', err);
      return null;
    }
  };

  const fetchLiveBackupInfo = async (expectedUserId?: string) => {
    const userId = await currentUserId();
    // No session says nothing about the cloud copy: it must not look like a missing one.
    if (expectedUserId && !userId) throw new Error(SIGN_IN_NEEDED);
    if (expectedUserId && userId !== expectedUserId) throw new Error('Account changed. Cloud inspection stopped.');
    if (!userId) return null;
    const result = await fetchLiveBackupMeta(userId);
    if (await currentUserId() !== userId) throw new Error('Account changed. Cloud inspection stopped.');
    return result;
  };

  const fetchLiveBackupRevision = async (expectedUserId: string) => {
    const userId = await currentUserId();
    if (!userId) throw new Error(SIGN_IN_NEEDED);
    if (userId !== expectedUserId) throw new Error('Account changed. Cloud inspection stopped.');
    return fetchLiveRevision(userId);
  };

  const listVisitSnapshotsForUser = async () => {
    const userId = await currentUserId();
    if (!userId) return [];
    return listVisitSnapshots(userId);
  };

  const fetchVisitSnapshot = async (snapshotId: string) => {
    const userId = await currentUserId();
    if (!userId) return null;
    return fetchVisitSnapshotData(userId, snapshotId);
  };

  const saveSafetyCopyForUser = async (backupData: unknown, expectedUserId: string) => {
    const userId = await currentUserId();
    if (!userId || userId !== expectedUserId) return false;
    return saveSafetyCopy(userId, JSON.stringify(backupData));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        recoveryAuthorizedUserId,
        accountNotice,
        changeRecoveredPassword,
        cancelPasswordRecovery,
        signOut,
        verifyAccount,
        deleteAccount,
        updateProfile,
        changeEmail,
        changePassword,
        deleteCloudBackup,
        updateCloudBackup,
        fetchCloudBackup,
        fetchLiveBackupInfo,
        fetchLiveBackupRevision,
        listVisitSnapshots: listVisitSnapshotsForUser,
        fetchVisitSnapshot,
        saveSafetyCopy: saveSafetyCopyForUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
