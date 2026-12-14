import * as Notifications from 'expo-notifications';
import { lagosTime } from '../../../shared/nyse';

export interface OpenReminder {
  rwaId: string;
  itemId: string;
  ticker: string;
  productName: string;
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const CHANNEL = 'market-open';

async function ensureChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'US market open',
    importance: Notifications.AndroidImportance.HIGH,
  });
}

export interface ScheduledReminder {
  /** Lagos wall-clock time of the open. */
  at: string;
  /** False when Android may deliver it late because exact alarms aren't allowed. */
  exact: boolean;
}

/** Android 14+ denies exact alarms by default; ask once the user has asked for a reminder. */
async function allowExactAlarm(): Promise<boolean> {
  const current = await Notifications.getExactAlarmPermissionsAsync();
  if (current.granted) return true;
  const requested = await Notifications.requestExactAlarmPermissionsAsync();
  return requested.granted;
}

/** Schedules a local notification at the next NYSE open, or throws with a plain reason. */
export async function remindAtOpen(nextOpenIso: string, reminder: OpenReminder): Promise<ScheduledReminder> {
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Notifications are off for Aislemark. Turn them on in Settings to get the market-open reminder.');
  const exact = await allowExactAlarm();
  await ensureChannel();
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    existing
      .filter((n) => (n.content.data as Partial<OpenReminder> | undefined)?.rwaId === reminder.rwaId)
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
  await Notifications.scheduleNotificationAsync({
    content: {
      title: `${reminder.ticker} is trading in New York now`,
      body: `The market just opened. Check the price on your ${reminder.productName} and buy at the open.`,
      data: { ...reminder },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(nextOpenIso), channelId: CHANNEL },
  });
  return { at: lagosTime(nextOpenIso), exact };
}

export function reminderFrom(response: Notifications.NotificationResponse | null): OpenReminder | null {
  const data = response?.notification.request.content.data as Partial<OpenReminder> | undefined;
  if (!data?.rwaId || !data.itemId || !data.ticker) return null;
  return { rwaId: data.rwaId, itemId: data.itemId, ticker: data.ticker, productName: data.productName ?? data.ticker };
}
