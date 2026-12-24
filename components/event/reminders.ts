import {
  cancelReminders,
  notificationPermissionStatus,
  requestNotificationPermissions,
  scheduledReminderKeys,
  scheduleReminders,
} from '../../lib/notifications';
import { getMyRsvps, getMyTickets } from '../../lib/api';
import { logger } from '../../lib/logger';
import { getSession } from '../../lib/session';
import type { Event } from '../../lib/types';

const key = (eventId: string) => `event:${eventId}`;
const HOURS_BEFORE = [24, 1];
/** iOS keeps 64 pending reminders per app, prayer and Serve ones included; two for each of the soonest events. */
const MAX_RESTORED = 20;
/** Events whose reminders were just cancelled here, so a restore already running doesn't set them again. */
const cleared = new Set<string>();

/** Asks for permission only when undetermined (after a one-line explanation), then schedules 24h + 1h reminders. */
export async function setupEventReminders(event: Pick<Event, 'id' | 'name' | 'start_date'>, explain: (msg: string) => void): Promise<void> {
  if (!event.start_date) return;
  cleared.delete(event.id);
  try {
    if ((await notificationPermissionStatus()) === 'undetermined') {
      explain('We’ll remind you a day and an hour before it starts.');
      await requestNotificationPermissions();
    }
    await scheduleReminders(key(event.id), event.name, event.start_date, HOURS_BEFORE, { eventId: event.id });
  } catch (err) {
    logger.warn('Event reminders not set', { error: String(err) });
  }
}

export function clearEventReminders(eventId: string): Promise<void> {
  cleared.add(eventId);
  return cancelReminders(key(eventId)).catch(err => logger.warn('Cancel reminders failed', { error: String(err) }));
}

/**
 * Sets the reminders missing on this phone for events the member is going to (RSVP or ticket): an old bug used them up
 * the moment they were set, and signing out or reinstalling removes them. Leaves pending ones alone and never asks for
 * permission. Resolves to how many events got reminders back.
 */
export async function restoreEventReminders(userId: string, token: string): Promise<number> {
  let restored = 0;
  try {
    if ((await notificationPermissionStatus()) !== 'granted') return 0;
    const [{ rsvps }, { tickets }, pending] = await Promise.all([getMyRsvps(token), getMyTickets(token), scheduledReminderKeys()]);
    const going = new Map([...rsvps, ...tickets].filter(x => x.status === 'confirmed').map(x => [x.event_id, x]));
    const soonest = [...going.values()]
      .flatMap(x => (x.event_name && x.event_start_date ? [{ id: x.event_id, name: x.event_name, start: x.event_start_date, off: x.event_status === 'cancelled' }] : []))
      .filter(e => Date.parse(e.start) > Date.now() + 3_600_000)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    for (const e of soonest.filter(x => x.off && pending.has(key(x.id)))) await cancelReminders(key(e.id));
    // One at a time: each call rewrites the same stored list of reminder ids
    for (const e of soonest.filter(x => !x.off).slice(0, MAX_RESTORED)) {
      if (getSession()?.user.id !== userId) break; // signed out meanwhile
      if (pending.has(key(e.id)) || cleared.has(e.id)) continue;
      await scheduleReminders(key(e.id), e.name, e.start, HOURS_BEFORE, { eventId: e.id });
      restored++;
    }
  } catch (err) {
    logger.info('Event reminders not restored', { error: String(err) });
  }
  return restored;
}
