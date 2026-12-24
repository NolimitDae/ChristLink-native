import { useEffect } from 'react';
import { useAppData } from '../../contexts/AppDataContext';
import { useAuth } from '../../contexts/AuthContext';
import { getSession } from '../../lib/session';
import { restoreReminders } from '../../lib/restoreReminders';

/** Long enough for the first screen's own requests to go first. */
const DELAY_MS = 4000;

/** Once per launch (and sign-in): puts back missing reminders, except the kinds the member turned off in Settings. */
export function RestoreReminders() {
  const { session } = useAuth();
  const { settings, settingsStatus } = useAppData();
  const userId = session?.user.id;
  const ready = settingsStatus === 'ready';
  const events = ready && settings?.notification_prefs?.reminders !== false;
  const serve = ready && settings?.notification_prefs?.serve !== false;

  useEffect(() => {
    if (!userId || !(events || serve)) return;
    const timer = setTimeout(() => {
      const now = getSession();
      if (now?.user.id === userId) restoreReminders(userId, now.accessToken, { events, serve });
    }, DELAY_MS);
    return () => clearTimeout(timer);
  }, [userId, events, serve]);

  return null;
}
