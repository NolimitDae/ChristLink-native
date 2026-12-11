import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { getEvent } from '../../lib/api';
import { getChurch, getChurchEventIds, getChurchRecurring, getOpenShifts, isFollowingChurch } from '../../lib/features';
import { logger } from '../../lib/logger';
import type { Church, ChurchRecurringEvent, Event, ServeShift } from '../../lib/types';
import { errorMessage, isNotSetUp } from './churchFormat';

export type ChurchLoad =
  | { kind: 'loading' }
  | { kind: 'ready'; church: Church }
  | { kind: 'notFound' }
  | { kind: 'notSetUp' }
  | { kind: 'error'; message: string };

const HOUR = 3_600_000;

/** The server decides what's on the page (linked events and the owner's own, minus ones taken off; series once). */
async function churchEvents(church: Church): Promise<Event[]> {
  const ids = await getChurchEventIds(church.id).catch(() => [] as string[]);
  const loaded = await Promise.allSettled(ids.slice(0, 20).map(id => getEvent(id)));
  const cutoff = Date.now() - 2 * HOUR;
  return loaded
    .flatMap(r => (r.status === 'fulfilled' ? [r.value] : []))
    .filter(e => e.status !== 'cancelled' && e.status !== 'draft' && (!e.start_date || new Date(e.start_date).getTime() > cutoff))
    .sort((a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'));
}

export function useChurchPage(id: string | undefined) {
  const { session } = useAuth();
  const [state, setState] = useState<ChurchLoad>({ kind: 'loading' });
  const [recurring, setRecurring] = useState<ChurchRecurringEvent[]>([]);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [shifts, setShifts] = useState<ServeShift[]>([]);
  const [following, setFollowing] = useState(false);

  const load = useCallback(async () => {
    if (!id) {
      setState({ kind: 'notFound' });
      return;
    }
    try {
      // The header (follow state, service times, gatherings) arrives with the church; events and shifts fill in after.
      const [church, rec, fol] = await Promise.all([
        getChurch(id),
        getChurchRecurring(id).catch(() => [] as ChurchRecurringEvent[]),
        session ? isFollowingChurch(id).catch(() => false) : Promise.resolve(false),
      ]);
      if (!church) {
        setState({ kind: 'notFound' });
        return;
      }
      setRecurring(rec);
      setFollowing(fol);
      setState({ kind: 'ready', church });
      const [evs, sh] = await Promise.allSettled([churchEvents(church), getOpenShifts({ churchId: id })]);
      setEvents(evs.status === 'fulfilled' ? evs.value : []);
      setShifts(sh.status === 'fulfilled' ? sh.value.filter(s => new Date(s.ends_at).getTime() > Date.now()) : []);
    } catch (err) {
      if (isNotSetUp(err)) setState({ kind: 'notSetUp' });
      else {
        logger.warn('Church page failed', { error: String(err) });
        setState({ kind: 'error', message: errorMessage(err) });
      }
    }
  }, [id, session]);

  useEffect(() => {
    load();
  }, [load]);

  return { state, recurring, events, shifts, following, setFollowing, reload: load };
}
