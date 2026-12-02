import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { ApiError, getEvent } from '../../lib/api';
import { shortCodeFrom } from '../../lib/eventHelpers';
import { EmptyState, Screen } from '../../components/ui';

/**
 * Short share links: christlinksocial.com/e/dw-bible-study-ffeabba5. The name is for people; the last 8 characters
 * (the start of the event id) find the event, then the event page takes over.
 */
export default function ShortEventLink() {
  const t = useTheme();
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code: string }>();
  const [state, setState] = useState<'loading' | 'notFound' | 'error'>('loading');

  const resolve = useCallback(async () => {
    const short = shortCodeFrom(code);
    if (!short) {
      setState('notFound');
      return;
    }
    setState('loading');
    try {
      const ev = await getEvent(short);
      router.replace(`/event/${ev.id}` as never);
    } catch (err) {
      setState(err instanceof ApiError && err.status === 404 ? 'notFound' : 'error');
    }
  }, [code, router]);

  useEffect(() => {
    resolve();
  }, [resolve]);

  if (state === 'loading') return <View style={{ flex: 1, backgroundColor: t.c.bg }} />;
  const notFound = state === 'notFound';
  return (
    <Screen back>
      <EmptyState
        art={notFound ? 'calendar' : 'offline'}
        title={notFound ? 'Event not found' : 'Couldn’t load this event'}
        body={notFound ? 'It may have been removed or the link is wrong.' : 'Check your connection and try again.'}
        actionLabel={notFound ? 'Explore events' : 'Try again'}
        onAction={notFound ? () => router.replace('/(tabs)/explore') : resolve}
      />
    </Screen>
  );
}
