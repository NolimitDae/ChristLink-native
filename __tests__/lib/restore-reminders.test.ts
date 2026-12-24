/** Reminders put back for people who already RSVP'd, on phones where the "send now" bug used the first ones up. */
let mockPermission = 'granted';
let mockMap: Record<string, string[]> = {};
let mockPending: { identifier: string; at: number }[] = [];
let mockUser: string | null = 'me';
let mockId = 0;
const mockScheduled = jest.fn();
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: async () => ({ status: mockPermission }),
  SchedulableTriggerInputTypes: { DATE: 'date' },
  getAllScheduledNotificationsAsync: async () => mockPending,
  cancelScheduledNotificationAsync: async (id: string) => {
    mockPending = mockPending.filter(p => p.identifier !== id);
  },
  scheduleNotificationAsync: async (r: { content: { title: string }; trigger: { date: Date } }) => {
    const identifier = `n${++mockId}`;
    mockPending.push({ identifier, at: r.trigger.date.getTime() });
    mockScheduled(r.content.title, r.trigger.date.getTime());
    return identifier;
  },
}));
jest.mock('../../lib/features', () => ({ savePushToken: jest.fn() }));
jest.mock('../../lib/storage', () => ({
  storage: { getReminderMap: async () => ({ ...mockMap }), setReminderMap: async (m: Record<string, string[]>) => void (mockMap = m) },
}));
jest.mock('../../lib/session', () => ({ getSession: () => (mockUser ? { user: { id: mockUser } } : null) }));
const mockRsvps = jest.fn();
const mockTickets = jest.fn();
jest.mock('../../lib/api', () => ({ getMyRsvps: () => mockRsvps(), getMyTickets: () => mockTickets() }));

import { clearEventReminders, restoreEventReminders } from '../../components/event/reminders';

const HOUR = 3_600_000;
const going = (id: string, hours: number, o: object = {}) => ({
  event_id: id, status: 'confirmed', event_name: id, event_start_date: new Date(Date.now() + hours * HOUR).toISOString(), event_status: 'published', ...o,
});
const run = (rsvps: object[], tickets: object[] = []) => {
  mockRsvps.mockResolvedValue({ rsvps });
  mockTickets.mockResolvedValue({ tickets });
  return restoreEventReminders('me', 'token');
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPermission = 'granted';
  mockMap = {};
  mockPending = [];
  mockUser = 'me';
});

it('sets both reminders again when the old ones already went off, and only once', async () => {
  mockMap = { 'event:a': ['fired1', 'fired2'] };
  const a = going('a', 72);
  const start = Date.parse(a.event_start_date);
  expect(await run([a])).toBe(1);
  expect(mockScheduled.mock.calls).toEqual([['a', start - 24 * HOUR], ['a', start - HOUR]]);
  expect(await run([a])).toBe(0);
  expect(mockPending).toHaveLength(2);
});

it('sets only what is still ahead', async () => {
  await run([going('soon', 5), going('starting', 0.5), going('past', -3)]);
  expect(mockScheduled.mock.calls.map(c => c[0])).toEqual(['soon']);
});

it('covers tickets, with one set for an event that has both', async () => {
  expect(await run([going('a', 72)], [going('a', 72), going('b', 48)])).toBe(2);
  expect(mockScheduled).toHaveBeenCalledTimes(4);
  expect(Object.keys(mockMap).sort()).toEqual(['event:a', 'event:b']);
});

it('skips cancelled events and refunded tickets, and drops reminders of an event called off', async () => {
  await run([going('a', 72)]);
  expect(await run([going('a', 72, { event_status: 'cancelled' })], [going('b', 72, { status: 'refunded' })])).toBe(0);
  expect(mockPending).toHaveLength(0);
});

it('does nothing without permission, and asks the server for nothing', async () => {
  mockPermission = 'undetermined';
  expect(await run([going('a', 72)])).toBe(0);
  expect(mockRsvps).not.toHaveBeenCalled();
});

it('stops when the member signs out, and leaves an RSVP cancelled meanwhile alone', async () => {
  mockScheduled.mockImplementationOnce(() => (mockUser = null));
  expect(await run([going('a', 48), going('b', 72)])).toBe(1);
  mockUser = 'me';
  await clearEventReminders('c');
  expect(await run([going('c', 72)])).toBe(0);
});

it('keeps to the soonest 20 events', async () => {
  expect(await run(Array.from({ length: 30 }, (_, i) => going(`e${i}`, 100 - i)))).toBe(20);
  expect(mockScheduled.mock.calls[0][0]).toBe('e29');
});
