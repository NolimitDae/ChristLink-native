import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { searchSongs } from '../../lib/api';
import { haptic } from '../../lib/haptics';
import { clampStart, songFromResult } from '../../lib/music';
import { playSnippet, stopSnippet, useSnippet } from '../../lib/songPlayer';
import type { Song, SongResult } from '../../lib/types';
import { AppText, BottomSheet, Button, Field, Skeleton, SkeletonGroup } from '../ui';
import { StartScrubber } from './StartScrubber';

const PLAY_KEY = 'song-picker';
const DEBOUNCE_MS = 350;

type Chosen = Pick<SongResult, 'title' | 'artist' | 'artwork_url' | 'preview_url' | 'apple_url'>;

/**
 * Bottom sheet to choose a song: search Apple's catalog, tap a result to hear it, choose where the snippet starts,
 * then Done. `initial` opens straight on the start control for a song that's already set.
 */
export function SongPicker({
  visible,
  onClose,
  onDone,
  initial,
  title = 'Add a song',
}: {
  visible: boolean;
  onClose: () => void;
  onDone: (song: Song) => void;
  initial?: Song | null;
  title?: string;
}) {
  const t = useTheme();
  const { session } = useAuth();
  const { showToast } = useToast();
  const snippet = useSnippet();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SongResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [startMs, setStartMs] = useState(0);
  const token = session?.access_token;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!visible) return;
    setChosen(initial ?? null);
    setStartMs(initial?.start_ms ?? 0);
    setError(null);
  }, [visible, initial]);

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
    stopSnippet(PLAY_KEY);
    abort.current?.abort();
    onClose();
  };

  const preview = (song: Chosen, from: number) => {
    playSnippet(PLAY_KEY, { preview_url: song.preview_url, start_ms: from }).catch(() => showToast('Could not play this preview.', 'error'));
  };

  const choose = (r: SongResult) => {
    haptic.tap();
    setChosen(r);
    setStartMs(0);
    preview(r, 0);
  };

  const done = () => {
    if (!chosen) return;
    stopSnippet(PLAY_KEY);
    haptic.success();
    onDone(songFromResult(chosen, startMs));
    onClose();
  };

  const playingHere = snippet.key === PLAY_KEY && snippet.status !== 'idle';

  const footer = chosen ? (
    <View style={{ flexDirection: 'row', gap: t.space.sm }}>
      <Button
        title="Choose another"
        variant="secondary"
        onPress={() => {
          stopSnippet(PLAY_KEY);
          setChosen(null);
        }}
        style={{ flex: 1 }}
      />
      <Button title="Done" onPress={done} style={{ flex: 1 }} />
    </View>
  ) : undefined;

  return (
    <BottomSheet visible={visible} onClose={close} title={title} footer={footer}>
      {chosen ? (
        <View style={{ gap: t.space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
            <Image
              source={{ uri: chosen.artwork_url }}
              style={[styles.bigArt, { borderRadius: t.radius.sm, backgroundColor: t.c.surface3 }]}
              accessibilityIgnoresInvertColors
              accessible
              accessibilityLabel={`Cover of ${chosen.title}`}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText variant="title3" numberOfLines={2}>
                {chosen.title}
              </AppText>
              <AppText variant="callout" tone="muted" numberOfLines={1}>
                {chosen.artist}
              </AppText>
            </View>
          </View>
          <StartScrubber
            value={startMs}
            onChange={ms => setStartMs(clampStart(ms))}
            onCommit={ms => preview(chosen, ms)}
            positionMs={playingHere && snippet.status === 'playing' ? snippet.positionMs : null}
          />
          <Button
            title={playingHere ? 'Stop' : 'Play from here'}
            icon={playingHere ? 'pause' : 'play'}
            variant="ghost"
            onPress={() => (playingHere ? stopSnippet(PLAY_KEY) : preview(chosen, startMs))}
            style={{ alignSelf: 'flex-start' }}
          />
          <AppText variant="caption" tone="faint">
            About 15 seconds play from the start you choose. Previews courtesy of Apple Music.
          </AppText>
        </View>
      ) : (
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
                  accessibilityHint="Plays a preview and lets you choose where it starts"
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
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  art: { width: 48, height: 48 },
  bigArt: { width: 88, height: 88 },
  result: { flexDirection: 'row', alignItems: 'center', minHeight: 60, paddingVertical: 6 },
});
