import { useEffect } from 'react';
import { useAppData } from '../../contexts/AppDataContext';
import { useAuth } from '../../contexts/AuthContext';
import { getSession } from '../../lib/session';
import { restoreEventReminders } from './reminders';

/** Long enough for the first screen's own requests to go first. */
const DELAY_MS = 4000;

/** Once per launch (and sign-in): puts back missing event reminders, unless the member turned event reminders off. */
export function RestoreReminders() {
  const { session } = useAuth();
  const { settings, settingsStatus } = useAppData();
  const userId = session?.user.id;
  const wanted = settingsStatus === 'ready' && settings?.notification_prefs?.reminders !== false;

  useEffect(() => {
    if (!userId || !wanted) return;
    const timer = setTimeout(() => {
      const now = getSession();
      if (now?.user.id === userId) restoreEventReminders(userId, now.accessToken);
    }, DELAY_MS);
    return () => clearTimeout(timer);
  }, [userId, wanted]);

  return null;
}
