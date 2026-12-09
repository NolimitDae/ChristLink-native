import React, { useCallback, useState } from 'react';
import { Image, Linking, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { formatClock, listenOptions } from '../../lib/music';
import { stopSnippet, toggleSnippet, useSnippet } from '../../lib/songPlayer';
import type { Song } from '../../lib/types';
import { AppText, Button, IconButton, PressScale } from '../ui';
import { ActionMenu } from '../community/ActionMenu';

const LISTEN_ICON = { apple: 'logo-apple', spotify: 'musical-notes-outline', 'youtube-music': 'musical-notes-outline', youtube: 'logo-youtube' } as const;

/**
 * A song on a post, profile or event: cover, title and artist, a play/pause chip for the snippet (never autoplays)
 * and "Listen on" for the full song. `playKey` is unique per place it's shown; leaving the screen stops it.
 */
export function SongCard({
  song,
  playKey,
  onRemove,
  style,
}: {
  song: Song;
  playKey: string;
  /** Shows a remove button (composer, edit forms) instead of "Listen on". */
  onRemove?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const { showToast } = useToast();
  const snippet = useSnippet();
  const [listenOpen, setListenOpen] = useState(false);
  const mine = snippet.key === playKey;
  const playing = mine && snippet.status === 'playing';
  const loading = mine && snippet.status === 'loading';

  useFocusEffect(useCallback(() => () => stopSnippet(playKey), [playKey]));

  const toggle = () => {
    toggleSnippet(playKey, song).catch(() => showToast('Could not play this preview.', 'error'));
  };

  const open = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      showToast('Could not open that app or website.', 'error');
    }
  };

  const label = `${song.title} by ${song.artist}`;

  return (
    <View
      style={[styles.row, { gap: t.space.sm, padding: t.space.xs, borderRadius: t.radius.md, borderColor: t.c.border, backgroundColor: t.c.surface2 }, style]}
    >
      <Image
        source={{ uri: song.artwork_url }}
        style={[styles.art, { borderRadius: t.radius.xs, backgroundColor: t.c.surface3 }]}
        accessibilityIgnoresInvertColors
        accessible
        accessibilityLabel={`Cover of ${song.title}`}
      />
      <View style={{ flex: 1, minWidth: 0 }} accessible accessibilityLabel={`Song: ${label}`}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {song.title}
        </AppText>
        <AppText variant="caption" tone="muted" numberOfLines={1}>
          {song.artist}
          {song.start_ms > 0 ? ` · from ${formatClock(song.start_ms)}` : ''}
        </AppText>
      </View>
      <PressScale
        onPress={toggle}
        scaleTo={0.94}
        accessibilityRole="button"
        accessibilityLabel={playing || loading ? `Stop ${song.title}` : `Play a preview of ${song.title}`}
        accessibilityState={{ busy: loading, selected: playing }}
        hitSlop={4}
        style={[styles.play, { backgroundColor: playing ? t.c.gold : t.c.surface, borderColor: playing ? t.c.gold : t.c.borderStrong, opacity: loading ? 0.6 : 1 }]}
      >
        <Ionicons name={playing || loading ? 'pause' : 'play'} size={18} color={playing ? t.c.onGold : t.c.text} />
      </PressScale>
      {onRemove ? (
        <IconButton icon="close" label={`Remove ${song.title}`} tone="plain" size={36} color={t.c.textMuted} onPress={onRemove} />
      ) : (
        <Button title="Listen on" variant="ghost" size="sm" onPress={() => setListenOpen(true)} accessibilityHint="Choose an app to play the full song" />
      )}
      {onRemove ? null : (
        <ActionMenu
          visible={listenOpen}
          onClose={() => setListenOpen(false)}
          title="Listen on"
          actions={listenOptions(song).map(o => ({ label: o.label, icon: LISTEN_ICON[o.key], onPress: () => open(o.url) }))}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth },
  art: { width: 52, height: 52 },
  play: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
});
