/**
 * Exam-day notifications, kept out of the first screen's JavaScript: App loads
 * this file while an exam goal exists (and once more after, to clear them).
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { GoalNode } from '../types';
import { ensureNotificationChannels, getNotificationPreferences, NOTIFICATION_CHANNELS, notificationAccentColor, stringToNotificationId } from './notifications';
import { examAlarms } from './exam';

const EXAM_IDS_KEY = 'youdo-exam-notification-ids-v1';
let lastFingerprint = '';

/**
 * Keeps every exam goal's notifications booked on the phone (the evening
 * before, exam morning, that evening, result day): replaces the earlier set
 * whenever goals change. Notifications switched off in Settings book nothing.
 */
export async function scheduleExamNotifications(goals: GoalNode[]): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const alarms = getNotificationPreferences().enabled ? examAlarms(goals, new Date()) : [];
  const fingerprint = alarms.map((a) => `${a.key}@${a.at.getTime()}:${a.title}`).join('|');
  if (fingerprint === lastFingerprint) return;
  try {
    await ensureNotificationChannels();
    let previous: number[] = [];
    try {
      previous = JSON.parse(localStorage.getItem(EXAM_IDS_KEY) || '[]');
    } catch {
      previous = [];
    }
    if (previous.length) await LocalNotifications.cancel({ notifications: previous.map((id) => ({ id })) });
    const notifications = alarms.map((a) => ({
      id: stringToNotificationId(`exam:${a.key}`, 90000, 9000),
      title: a.title,
      body: a.body,
      iconColor: notificationAccentColor(),
      schedule: { at: a.at, allowWhileIdle: true },
      channelId: NOTIFICATION_CHANNELS.REMINDERS,
      extra: { type: 'exam', route: 'today' },
    }));
    if (notifications.length) await LocalNotifications.schedule({ notifications });
    if (notifications.length) localStorage.setItem(EXAM_IDS_KEY, JSON.stringify(notifications.map((n) => n.id)));
    else localStorage.removeItem(EXAM_IDS_KEY);
    lastFingerprint = fingerprint;
  } catch (err) {
    console.warn('Could not schedule exam notifications:', err);
  }
}
