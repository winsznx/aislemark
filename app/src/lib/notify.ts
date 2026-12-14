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

/** Schedules a local notification at the next NYSE open. Returns the Lagos time it will fire, or throws with a plain reason. */
export async function remindAtOpen(nextOpenIso: string, reminder: OpenReminder): Promise<string> {
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Notifications are off for Aislemark. Turn them on in Settings to get the market-open reminder.');
  await ensureChannel();
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    existing
      .filter((n) => (n.content.data as Partial<OpenReminder> | undefined)?.itemId === reminder.itemId)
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
  return lagosTime(nextOpenIso);
}

export function reminderFrom(response: Notifications.NotificationResponse | null): OpenReminder | null {
  const data = response?.notification.request.content.data as Partial<OpenReminder> | undefined;
  if (!data?.rwaId || !data.itemId || !data.ticker) return null;
  return { rwaId: data.rwaId, itemId: data.itemId, ticker: data.ticker, productName: data.productName ?? data.ticker };
}
