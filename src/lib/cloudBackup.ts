import { supabase } from './supabase';
import { backupContentFingerprint } from './backup';

export const MAX_VISIT_SNAPSHOTS = 10;

export type VisitSnapshotMeta = {
  id: string;
  createdAt: string;
};

let freezeState: { userId: string; done: boolean } | null = null;

export function resetVisitSnapshotFreeze(userId?: string): void {
  if (!userId) {
    freezeState = null;
    return;
  }
  freezeState = { userId, done: false };
}

async function pruneVisitSnapshots(userId: string): Promise<void> {
  const { data, error } = await supabase
    .from('user_backup_snapshots')
    .select('id, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error || !data || data.length <= MAX_VISIT_SNAPSHOTS) return;

  const extraIds = data.slice(MAX_VISIT_SNAPSHOTS).map((row) => row.id);
  if (extraIds.length === 0) return;
  await supabase.from('user_backup_snapshots').delete().in('id', extraIds);
}

/** Ordinary writes freeze once per visit; destructive writes require a fresh confirmed safety copy. */
export async function freezeLiveBackupForVisit(userId: string, force = false): Promise<boolean> {
  if (!freezeState || freezeState.userId !== userId) {
    freezeState = { userId, done: false };
  }
  if (freezeState.done && !force) return true;
  const visit = freezeState;

  const { data: live, error: liveErr } = await supabase
    .from('user_backups')
    .select('backup_data')
    .eq('user_id', userId)
    .maybeSingle();

  if (liveErr) return false;
  if (!live?.backup_data) {
    visit.done = true;
    return true;
  }

  const { data: latest } = await supabase
    .from('user_backup_snapshots')
    .select('backup_data')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const latestFingerprint = latest?.backup_data ? backupContentFingerprint(latest.backup_data) : null;
  const liveFingerprint = backupContentFingerprint(live.backup_data);
  if (latestFingerprint && liveFingerprint && latestFingerprint === liveFingerprint) {
    visit.done = true;
    return true;
  }

  const { error: insertErr } = await supabase.from('user_backup_snapshots').insert({
    user_id: userId,
    backup_data: live.backup_data,
  });

  if (insertErr) {
    const missing = /does not exist|schema cache/i.test(insertErr.message);
    if (missing) {
      console.warn('[YouDO] user_backup_snapshots table not found — visit snapshots unavailable.');
      visit.done = true;
    }
    return false;
  }
  await pruneVisitSnapshots(userId);
  visit.done = true;
  return true;
}

export const MAX_BACKUP_BYTES = 4 * 1024 * 1024;

/**
 * Keep a copy as a restore point on purpose (for example this device's copy
 * before two copies are combined). It appears in Cloud Restore Points.
 */
export async function saveSafetyCopy(userId: string, backupData: string): Promise<boolean> {
  const { error } = await supabase.from('user_backup_snapshots').insert({ user_id: userId, backup_data: backupData });
  if (error) return false;
  await pruneVisitSnapshots(userId);
  return true;
}

export async function upsertLiveBackup(
  userId: string,
  jsonStr: string,
  options: { expectedRevision: number; requireSafetyCopy?: boolean },
): Promise<{ ok: boolean; revision?: number; updatedAt?: string; error?: string }> {
  const bytes = new TextEncoder().encode(jsonStr).byteLength;
  if (bytes > MAX_BACKUP_BYTES) {
    return {
      ok: false,
      error: `Backup is too large (${(bytes / 1024 / 1024).toFixed(1)} MB). Everything is still on this phone. Use Export Backup in Settings → Backup and data to keep a copy, and tell YouDO.`,
    };
  }

  const matchesAccount = async () => {
    const { data, error } = await supabase.auth.getSession();
    return !error && data.session?.user.id === userId;
  };
  if (!await matchesAccount()) return { ok: false, error: 'Account changed. Sync stopped before uploading this workspace.' };
  const frozen = await freezeLiveBackupForVisit(userId, options.requireSafetyCopy);
  if (!frozen && options.requireSafetyCopy) return { ok: false, error: 'Could not save a cloud safety copy. Nothing was overwritten; reconnect and retry.' };
  if (!await matchesAccount()) return { ok: false, error: 'Account changed. Sync stopped before uploading this workspace.' };
  if (!Number.isSafeInteger(options.expectedRevision) || options.expectedRevision < 0) {
    return { ok: false, error: 'Cloud revision is invalid. Nothing was uploaded.' };
  }
  const { data, error } = await supabase.rpc('cas_user_backup', {
    p_expected_revision: options.expectedRevision,
    p_backup_data: jsonStr,
  });
  if (error) {
    const migrationMissing = error.code === 'PGRST202' || error.code === '42883'
      || /could not find the function|does not exist/i.test(error.message);
    return { ok: false, error: migrationMissing
      ? 'Cloud revision migration is not applied yet. This device copy was preserved; ask the maintainer to apply it before syncing.'
      : error.message || 'Database update failed' };
  }
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return { ok: false, error: 'Cloud changed on another device. Nothing was overwritten; sync again to review it.' };
  return { ok: true, revision: row.new_revision as number, updatedAt: row.new_updated_at as string };
}

export async function fetchBackupData(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('user_backups')
    .select('backup_data')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error('fetchBackupData:', error.message);
    return null;
  }
  return data?.backup_data ?? null;
}

export async function listVisitSnapshots(userId: string): Promise<VisitSnapshotMeta[]> {
  const { data, error } = await supabase
    .from('user_backup_snapshots')
    .select('id, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(MAX_VISIT_SNAPSHOTS);

  if (error || !data) return [];
  return data.map((row) => ({ id: row.id as string, createdAt: row.created_at as string }));
}

export async function fetchVisitSnapshotData(userId: string, snapshotId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('user_backup_snapshots')
    .select('backup_data')
    .eq('user_id', userId)
    .eq('id', snapshotId)
    .maybeSingle();

  if (error) return null;
  return data?.backup_data ?? null;
}

export async function fetchLiveBackupMeta(
  userId: string,
): Promise<{ backupData: string; updatedAt: string; revision: number } | null> {
  const { data, error } = await supabase
    .from('user_backups')
    .select('backup_data, updated_at, revision')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw new Error(/revision|column .* does not exist/i.test(error.message)
    ? 'Cloud revision migration is not applied yet. Your device copy was preserved.'
    : 'Could not read the cloud backup. Reconnect and try again; the device copy was preserved.');
  if (!data?.backup_data) return null;
  if (!Number.isSafeInteger(data.revision) || data.revision < 1) throw new Error('Cloud revision is unreadable. Your device copy was preserved.');
  return { backupData: data.backup_data as string, updatedAt: data.updated_at as string, revision: data.revision as number };
}

/** Just the revision number, so an unchanged cloud copy is not downloaded again. */
export async function fetchLiveRevision(userId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('user_backups')
    .select('revision')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error('Could not reach the cloud copy. Reconnect and try again; the device copy was preserved.');
  return (data?.revision as number | undefined) ?? null;
}

export function visitSnapshotLabel(indexFromNewest: number): string {
  if (indexFromNewest === 0) return 'Most recent safety copy';
  if (indexFromNewest === 1) return 'Previous safety copy';
  return `Safety copy ${indexFromNewest + 1}`;
}

export async function deleteLiveBackup(userId: string): Promise<boolean> {
  const { error } = await supabase.from('user_backups').delete().eq('user_id', userId);
  if (error) {
    console.error('Failed to delete live backup:', error);
    return false;
  }
  return true;
}

