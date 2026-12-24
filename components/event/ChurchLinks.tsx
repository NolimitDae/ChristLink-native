import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { getEventChurchLinks, linkEventToChurch, unlinkEventFromChurch, type EventChurchLink } from '../../lib/features';
import { haptic } from '../../lib/haptics';
import { logger } from '../../lib/logger';
import { AppText, Button, Card } from '../ui';
import { ChurchLogo } from '../church/ChurchRow';

/**
 * Host only: for each church the host runs, whether this event shows on that church's page, with a button to add it
 * or take it off. Renders nothing for hosts who don't run a church.
 */
export function ChurchLinks({ eventId, repeating, onChange }: { eventId: string; repeating?: boolean; onChange?: () => void }) {
  const t = useTheme();
  const { showToast } = useToast();
  const [links, setLinks] = useState<EventChurchLink[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLinks(await getEventChurchLinks(eventId));
    } catch (err) {
      logger.info('Church links not loaded', { error: String(err) });
    }
  }, [eventId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!links.length) return null;

  const toggle = async (c: EventChurchLink) => {
    setBusy(c.id);
    try {
      if (c.shown) await unlinkEventFromChurch(c.id, eventId);
      else await linkEventToChurch(c.id, eventId);
      setLinks(prev => prev.map(x => (x.id === c.id ? { ...x, shown: !c.shown } : x)));
      haptic.success();
      onChange?.();
      showToast(c.shown ? `Removed from ${c.name}’s page` : `Added to ${c.name}’s page`, 'success');
    } catch (err) {
      haptic.error();
      showToast(err instanceof Error ? err.message : 'Could not update the church page', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card variant="outline" style={{ gap: t.space.sm }}>
      <AppText variant="label">Church page</AppText>
      {links.map(c => (
        <View key={c.id} style={styles.row}>
          <ChurchLogo church={c} size={36} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong" numberOfLines={1}>
              {c.name}
            </AppText>
            <AppText variant="caption" tone="muted">
              {c.shown ? 'Shown on this church’s page' : 'Not on this church’s page'}
              {repeating ? ' · all dates' : ''}
            </AppText>
          </View>
          <Button
            title={c.shown ? 'Unlink' : 'Link'}
            icon={c.shown ? 'unlink-outline' : 'link-outline'}
            variant="secondary"
            size="sm"
            loading={busy === c.id}
            onPress={() => toggle(c)}
            accessibilityHint={c.shown ? `Takes this event off ${c.name}’s page` : `Shows this event on ${c.name}’s page`}
          />
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
