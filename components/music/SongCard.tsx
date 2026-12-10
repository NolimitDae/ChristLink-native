import React, { useState } from 'react';
import { Image, Linking, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { listenOptions } from '../../lib/music';
import type { Song } from '../../lib/types';
import { AppText, Button, IconButton } from '../ui';
import { ActionMenu } from '../community/ActionMenu';

const LISTEN_ICON = { apple: 'logo-apple', spotify: 'musical-notes-outline', 'youtube-music': 'musical-notes-outline', youtube: 'logo-youtube' } as const;

/** A song on a post, profile or event: cover, title and artist, and "Listen on" to open it in a music app. */
export function SongCard({
  song,
  onRemove,
  style,
}: {
  song: Song;
  /** Unused since previews were removed; kept so existing call sites compile. */
  playKey?: string;
  /** Shows a remove button (composer, edit forms) instead of "Listen on". */
  onRemove?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const { showToast } = useToast();
  const [listenOpen, setListenOpen] = useState(false);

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
        </AppText>
      </View>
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
});
