import { getMyRsvps, getMyTickets } from './api';
import { getMyVisits, getOpenShifts } from './features';
import { logger } from './logger';
import { cancelReminders, notificationPermissionStatus, scheduledReminderKeys, scheduleReminders, wasCancelled } from './notifications';
import { getSession } from './session';
import { visitReminder } from '../components/church/visitReminder';
import { shiftReminder } from '../components/serve/shiftReminder';
import { EVENT_HOURS_BEFORE, eventReminderKey } from '../components/event/reminders';

/** One thing to be reminded of: the arguments of `scheduleReminders`. */
export interface Reminder {
  key: string;
  title: string;
  start: string;
  hoursBefore: number[];
  data: Record<string, string>;
}

/** iOS keeps 64 pending reminders per app, prayer ones included; two for each of the soonest things. */
const MAX_RESTORED = 24;

/** RSVPs and tickets, one entry per event; `off` holds the keys of events that were called off. */
async function events(token: string): Promise<{ on: Reminder[]; off: string[] }> {
  const [{ rsvps }, { tickets }] = await Promise.all([getMyRsvps(token), getMyTickets(token)]);
  const going = [...new Map([...rsvps, ...tickets].filter(x => x.status === 'confirmed').map(x => [x.event_id, x])).values()];
  return {
    off: going.filter(x => x.event_status === 'cancelled').map(x => eventReminderKey(x.event_id)),
    on: going.flatMap(x =>
      x.event_status !== 'cancelled' && x.event_name && x.event_start_date
        ? [{ key: eventReminderKey(x.event_id), title: x.event_name, start: x.event_start_date, hoursBefore: EVENT_HOURS_BEFORE, data: { eventId: x.event_id } }]
        : [],
    ),
  };
}

const shifts = async () => (await getOpenShifts()).filter(x => x.my_status === 'signed_up').map(shiftReminder);

/** A church has one set of reminders, for the next visit planned there. */
async function visits(): Promise<Reminder[]> {
  const next = new Map<string, Reminder>();
  for (const v of await getMyVisits()) {
    const r = visitReminder({ id: v.church_id, name: v.church_name }, v.service_label ?? 'Visit', v.visit_at);
    if (!next.has(r.key)) next.set(r.key, r);
  }
  return [...next.values()];
}

/** One list failing (offline, older server) doesn't stop the others. */
const orElse = <T,>(load: Promise<T>, fallback: T): Promise<T> =>
  load.catch(err => {
    logger.info('Reminders not checked', { error: String(err) });
    return fallback;
  });

/**
 * Sets the reminders missing on this phone for what the member signed up to (events, Serve shifts, church visits): an old
 * bug used them up the moment they were set, and signing out or reinstalling removes them. Leaves pending ones alone and
 * never asks for permission. Resolves to how many things got reminders back.
 */
export async function restoreReminders(userId: string, token: string, want: { events: boolean; serve: boolean }): Promise<number> {
  let restored = 0;
  try {
    if ((await notificationPermissionStatus()) !== 'granted') return 0;
    const [ev, serve, church, pending] = await Promise.all([
      want.events ? orElse(events(token), { on: [], off: [] }) : { on: [], off: [] },
      want.serve ? orElse(shifts(), []) : [],
      want.events ? orElse(visits(), []) : [],
      scheduledReminderKeys(),
    ]);
    const signedIn = () => getSession()?.user.id === userId;
    for (const key of ev.off) if (pending.has(key) && signedIn()) await cancelReminders(key);
    const soonest = [...ev.on, ...serve, ...church]
      .filter(r => Date.parse(r.start) > Date.now() + Math.min(...r.hoursBefore) * 3_600_000)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
      .slice(0, MAX_RESTORED);
    // One at a time: each call rewrites the same stored list of reminder ids
    for (const r of soonest) {
      if (!signedIn()) break; // signed out meanwhile
      if (pending.has(r.key) || wasCancelled(r.key)) continue;
      await scheduleReminders(r.key, r.title, r.start, r.hoursBefore, r.data);
      restored++;
    }
  } catch (err) {
    logger.info('Reminders not restored', { error: String(err) });
  }
  return restored;
}
