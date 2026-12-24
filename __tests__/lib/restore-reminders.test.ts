/** Reminders put back for people who already RSVP'd or signed up, on phones where the "send now" bug used the first ones up. */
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
const mockShifts = jest.fn();
const mockVisits = jest.fn();
jest.mock('../../lib/features', () => ({ savePushToken: jest.fn(), getOpenShifts: () => mockShifts(), getMyVisits: () => mockVisits() }));
jest.mock('../../lib/storage', () => ({
  storage: { getReminderMap: async () => ({ ...mockMap }), setReminderMap: async (m: Record<string, string[]>) => void (mockMap = m) },
}));
jest.mock('../../lib/session', () => ({ getSession: () => (mockUser ? { user: { id: mockUser } } : null) }));
const mockRsvps = jest.fn();
const mockTickets = jest.fn();
jest.mock('../../lib/api', () => ({ getMyRsvps: () => mockRsvps(), getMyTickets: () => mockTickets() }));

import { clearEventReminders } from '../../components/event/reminders';
import { cancelReminders } from '../../lib/notifications';
import { restoreReminders } from '../../lib/restoreReminders';

const HOUR = 3_600_000;
const going = (id: string, hours: number, o: object = {}) => ({
  event_id: id, status: 'confirmed', event_name: id, event_start_date: new Date(Date.now() + hours * HOUR).toISOString(), event_status: 'published', ...o,
});
const run = (rsvps: object[], tickets: object[] = []) => {
  mockRsvps.mockResolvedValue({ rsvps });
  mockTickets.mockResolvedValue({ tickets });
  return restoreReminders('me', 'token', { events: true, serve: true });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPermission = 'granted';
  mockMap = {};
  mockPending = [];
  mockUser = 'me';
  mockShifts.mockResolvedValue([]);
  mockVisits.mockResolvedValue([]);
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

it('keeps to the soonest 24', async () => {
  expect(await run(Array.from({ length: 30 }, (_, i) => going(`e${i}`, 100 - i)))).toBe(24);
  expect(mockScheduled.mock.calls[0][0]).toBe('e29');
});

const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const shift = (id: string, hours: number, my_status: string | null = 'signed_up') => ({ shift_id: id, role_name: 'Greeter', starts_at: at(hours), my_status });
const visit = (id: string, hours: number) => ({ id, church_id: 'c1', church_name: 'Hope', service_label: 'Sunday Service', visit_at: at(hours) });

it('restores my Serve shifts, not others’ or cancelled ones', async () => {
  const mine = shift('s1', 72);
  mockShifts.mockResolvedValue([mine, shift('s2', 72, null), shift('s3', 72, 'cancelled')]);
  expect(await run([])).toBe(1);
  const start = Date.parse(mine.starts_at);
  expect(mockScheduled.mock.calls).toEqual([['Greeter shift', start - 24 * HOUR], ['Greeter shift', start - 2 * HOUR]]);
  await cancelReminders('serve:s1');
  expect(await run([])).toBe(0);
});

it('restores the next visit to a church', async () => {
  const next = visit('v1', 48);
  mockVisits.mockResolvedValue([next, visit('v2', 200)]);
  expect(await run([])).toBe(1);
  const start = Date.parse(next.visit_at);
  expect(mockScheduled.mock.calls).toEqual([['Sunday Service at Hope', start - 24 * HOUR], ['Sunday Service at Hope', start - 2 * HOUR]]);
  expect(await run([])).toBe(0);
});

it('skips the kinds turned off, and one list failing keeps the rest', async () => {
  mockShifts.mockResolvedValue([shift('s1', 72)]);
  mockVisits.mockRejectedValue(new Error('old server'));
  mockRsvps.mockResolvedValue({ rsvps: [going('other', 72)] });
  mockTickets.mockResolvedValue({ tickets: [] });
  expect(await restoreReminders('me', 'token', { events: true, serve: false })).toBe(1);
  expect(Object.keys(mockMap)).toEqual(['event:other']);
});
