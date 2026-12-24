/** Reminders must reach the phone with a date. Uses Expo's own trigger parsing, which turns an untyped trigger into "send now". */
const mockNative = jest.fn(async (..._args: unknown[]) => 'id');
jest.mock('expo-notifications/build/NotificationScheduler', () => ({ __esModule: true, default: { scheduleNotificationAsync: (...a: unknown[]) => mockNative(...a) } }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: async () => ({ status: 'granted' }),
  cancelScheduledNotificationAsync: async () => undefined,
  SchedulableTriggerInputTypes: jest.requireActual('expo-notifications/build/Notifications.types').SchedulableTriggerInputTypes,
  scheduleNotificationAsync: jest.requireActual('expo-notifications/build/scheduleNotificationAsync').scheduleNotificationAsync,
}));
jest.mock('../../lib/features', () => ({ savePushToken: jest.fn() }));
jest.mock('../../lib/storage', () => ({ storage: { getReminderMap: async () => ({}), setReminderMap: async () => undefined } }));

import { schedulePrayerReminders, scheduleReminders } from '../../lib/notifications';

const HOUR = 3_600_000;
const sent = () => mockNative.mock.calls.map(c => c[2] as { type: string; timestamp: number } | null);

beforeEach(() => mockNative.mockClear());

describe('scheduled reminders', () => {
  it('spreads a week of prayer reminders over seven days, none sent now', async () => {
    expect(await schedulePrayerReminders({ id: 'p1', body: 'Healing' }, 7)).toBe('scheduled');
    const triggers = sent();
    expect(triggers).toHaveLength(7);
    expect(triggers.every(t => t?.type === 'date' && t.timestamp > Date.now())).toBe(true);
    expect(new Set(triggers.map(t => new Date(t!.timestamp).toDateString())).size).toBe(7);
    expect(triggers.every(t => new Date(t!.timestamp).getHours() === 9)).toBe(true);
  });

  it('sets event reminders a day and an hour before the start', async () => {
    const start = Date.now() + 72 * HOUR;
    await scheduleReminders('event:e1', 'Night of Worship', new Date(start).toISOString(), [24, 1], { eventId: 'e1' });
    expect(sent().map(t => t && [t.type, t.timestamp])).toEqual([['date', start - 24 * HOUR], ['date', start - HOUR]]);
  });
});
