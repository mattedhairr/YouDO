/**
 * What someone who hasn't seen the guide on this device gets when YouDO opens.
 * An empty device says nothing about a signed-in account: its plan may still be
 * on its way from the cloud, so the welcome tour waits for the first sync.
 */
export type FirstRun = 'wait' | 'tour' | 'guide' | 'skip';

export function firstRun(input: {
  authLoading: boolean;
  userId: string | null;
  /** The account whose cloud copy a sync has checked since YouDO opened. */
  cloudCheckedFor: string | null;
  /** No goals, tasks or recorded focus on this device now. */
  empty: boolean;
  /** The same, when YouDO opened. */
  startedEmpty: boolean;
}): FirstRun {
  if (input.authLoading) return 'wait';
  if (!input.empty) {
    // The plan came with the account: someone who already uses YouDO, on a new device.
    return input.startedEmpty && input.userId ? 'skip' : 'guide';
  }
  // Offline or a failed sync: nobody knows yet whether the account is new.
  if (input.userId && input.cloudCheckedFor !== input.userId) return 'wait';
  return 'tour';
}
