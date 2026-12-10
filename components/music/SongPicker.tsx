import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { searchSongs } from '../../lib/api';
import { haptic } from '../../lib/haptics';
import { songFromResult } from '../../lib/music';
import type { Song, SongResult } from '../../lib/types';
import { AppText, BottomSheet, Field, Skeleton, SkeletonGroup } from '../ui';

const DEBOUNCE_MS = 350;

/** Bottom sheet to choose a song: search Apple's catalog and tap a result to add it (cover, title, artist, links). */
export function SongPicker({
  visible,
  onClose,
  onDone,
  title = 'Add a song',
}: {
  visible: boolean;
  onClose: () => void;
  onDone: (song: Song) => void;
  /** Unused since previews were removed; kept so existing call sites compile. */
  initial?: Song | null;
  title?: string;
}) {
  const t = useTheme();
  const { session } = useAuth();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SongResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = session?.access_token;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (visible) setError(null);
  }, [visible]);

  // Debounced search; a newer query cancels the request in flight
  useEffect(() => {
    if (!visible || !token) return;
    if (timer.current) clearTimeout(timer.current);
    const q = query.trim();
    if (q.length < 2) {
      abort.current?.abort();
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(async () => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      try {
        const found = await searchSongs(q, token, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setResults(found);
        setError(null);
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error ? e.message : 'Song search is unavailable right now.');
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query, visible, token]);

  const close = () => {
    abort.current?.abort();
    onClose();
  };

  const choose = (r: SongResult) => {
    haptic.success();
    onDone(songFromResult(r, 0));
    close();
  };

  return (
    <BottomSheet visible={visible} onClose={close} title={title}>
      {
        <View style={{ gap: t.space.sm }}>
          <Field
            value={query}
            onChangeText={setQuery}
            placeholder="Search songs or artists"
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search songs"
            left={<Ionicons name="search-outline" size={18} color={t.c.textMuted} />}
          />
          {!token ? (
            <AppText variant="callout" tone="muted">
              Sign in to search for songs.
            </AppText>
          ) : searching && !results ? (
            <SkeletonGroup label="Searching songs">
              {[0, 1, 2, 3].map(i => (
                <View key={i} style={{ flexDirection: 'row', gap: t.space.sm, alignItems: 'center', paddingVertical: 6 }}>
                  <Skeleton width={48} height={48} radius={t.radius.xs} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <Skeleton width="70%" />
                    <Skeleton width="40%" height={12} />
                  </View>
                </View>
              ))}
            </SkeletonGroup>
          ) : error ? (
            <AppText variant="callout" tone="muted">
              {error}
            </AppText>
          ) : results && results.length === 0 ? (
            <AppText variant="callout" tone="muted">
              No songs found. Try the title and the artist.
            </AppText>
          ) : results ? (
            <View style={{ opacity: searching ? 0.6 : 1 }}>
              {results.map(r => (
                <Pressable
                  key={r.id}
                  onPress={() => choose(r)}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.title} by ${r.artist}`}
                  accessibilityHint="Adds this song"
                  style={({ pressed }) => [styles.result, { gap: t.space.sm, opacity: pressed ? 0.7 : 1 }]}
                >
                  <Image
                    source={{ uri: r.artwork_url }}
                    style={[styles.art, { borderRadius: t.radius.xs, backgroundColor: t.c.surface3 }]}
                    accessibilityIgnoresInvertColors
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText variant="bodyStrong" numberOfLines={1}>
                      {r.title}
                    </AppText>
                    <AppText variant="caption" tone="muted" numberOfLines={1}>
                      {r.album ? `${r.artist} · ${r.album}` : r.artist}
                    </AppText>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : (
            <AppText variant="callout" tone="muted">
              Find a worship song, a hymn or anything on Apple Music.
            </AppText>
          )}
        </View>
      }
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  art: { width: 48, height: 48 },
  result: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingVertical: 6 },
});
