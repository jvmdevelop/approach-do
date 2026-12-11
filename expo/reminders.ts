import * as Notifications from "expo-notifications";

export type Reminder = { key: string; at: number; title: string; body: string };

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let queue: Promise<void> = Promise.resolve();

async function apply(reminders: Reminder[]) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  const future = reminders.filter((reminder) => reminder.at * 1000 > Date.now() + 5000);
  if (!future.length) return;
  const allowed =
    (await Notifications.getPermissionsAsync()).granted || (await Notifications.requestPermissionsAsync()).granted;
  if (!allowed) return;
  for (const { key, at, title, body } of future) {
    await Notifications.scheduleNotificationAsync({
      identifier: key,
      content: { title, body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at * 1000) },
    });
  }
}

export function setReminders(reminders: Reminder[]) {
  queue = queue.then(() => apply(reminders)).catch(() => undefined);
}
