import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import type { AudioPlayer, AudioStatus } from 'expo-audio';
import { logger } from './logger';
import { SNIPPET_MS, clampStart } from './music';
import type { Song } from './types';

/**
 * One song snippet at a time, app-wide. A card asks to play with its own `key` (e.g. `post:<id>`); starting another
 * card stops the first. Plays SNIPPET_MS from the song's start, then fades out. Nothing ever plays without a tap.
 *
 * expo-audio is loaded on the first play (`import()`), so it adds nothing to app start or to the website's first
 * script. Audio mode: plays with the silent switch on (the person tapped play, like any music app), pauses other
 * audio while it plays, and never in the background.
 */

export type SnippetStatus = 'idle' | 'loading' | 'playing';

export interface SnippetState {
  key: string | null;
  status: SnippetStatus;
  /** Where the preview is now (ms from its start), for the start scrubber. */
  positionMs: number;
}

const IDLE: SnippetState = { key: null, status: 'idle', positionMs: 0 };
const FADE_MS = 700;
const FADE_STEPS = 7;
const LOAD_TIMEOUT_MS = 10_000;

let state: SnippetState = IDLE;
const listeners = new Set<() => void>();
let player: AudioPlayer | null = null;
let loading: Promise<AudioPlayer> | null = null;
/** Bumped by every play/stop so a late callback from an earlier one does nothing. */
let generation = 0;
let stopTimer: ReturnType<typeof setTimeout> | null = null;
let fadeTimer: ReturnType<typeof setInterval> | null = null;
let loadedResolve: (() => void) | null = null;

type AudioModule = typeof import('expo-audio');
let loadAudio: () => Promise<AudioModule> = () => import('expo-audio');
/** Tests swap the lazy import for a mock (jest can't run `import()` here). */
export function setAudioLoaderForTests(loader: () => Promise<AudioModule>) {
  loadAudio = loader;
}

function set(next: Partial<SnippetState>) {
  state = { ...state, ...next };
  listeners.forEach(l => l());
}

export function getSnippetState(): SnippetState {
  return state;
}

export function subscribeSnippet(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The shared state; re-renders when any snippet starts, stops or moves. */
export function useSnippet(): SnippetState {
  return useSyncExternalStore(subscribeSnippet, getSnippetState, getSnippetState);
}

function onStatus(s: AudioStatus) {
  if (s.isLoaded && loadedResolve) {
    loadedResolve();
    loadedResolve = null;
  }
  if (state.key && state.status === 'playing') set({ positionMs: Math.round(s.currentTime * 1000) });
  if (s.didJustFinish && state.key) stopNow();
}

async function getPlayer(): Promise<AudioPlayer> {
  if (player) return player;
  loading ??= (async () => {
    const audio = await loadAudio();
    await audio
      .setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix', shouldPlayInBackground: false, allowsRecording: false })
      .catch(e => logger.warn('audio mode', { error: String(e) }));
    const p = audio.createAudioPlayer(null, { updateInterval: 250 });
    p.addListener('playbackStatusUpdate', onStatus);
    // Never plays on after the app leaves the screen
    AppState.addEventListener('change', s => {
      if (s !== 'active') stopSnippet();
    });
    player = p;
    return p;
  })();
  try {
    return await loading;
  } catch (e) {
    loading = null;
    throw e;
  }
}

function clearTimers() {
  if (stopTimer) clearTimeout(stopTimer);
  if (fadeTimer) clearInterval(fadeTimer);
  stopTimer = null;
  fadeTimer = null;
}

function stopNow() {
  generation++;
  clearTimers();
  loadedResolve = null;
  try {
    player?.pause();
  } catch {
    // already released
  }
  set(IDLE);
}

function fadeOut(gen: number) {
  const p = player;
  if (!p) return stopNow();
  let step = 0;
  fadeTimer = setInterval(() => {
    if (gen !== generation) return;
    step++;
    p.volume = Math.max(0, 1 - step / FADE_STEPS);
    if (step >= FADE_STEPS) stopNow();
  }, FADE_MS / FADE_STEPS);
}

/** Plays `song` from `startMs` (default: its saved start) under `key`; stops whatever else was playing. */
export async function playSnippet(key: string, song: Pick<Song, 'preview_url' | 'start_ms'>, startMs = song.start_ms): Promise<void> {
  stopNow();
  const gen = generation;
  set({ key, status: 'loading', positionMs: clampStart(startMs) });
  try {
    const p = await getPlayer();
    if (gen !== generation) return;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    const loaded = new Promise<void>(resolve => {
      loadedResolve = resolve;
      // Some players report "loaded" late (or not at all on web); try to play anyway after a while
      giveUp = setTimeout(resolve, LOAD_TIMEOUT_MS);
    });
    p.volume = 1;
    p.replace({ uri: song.preview_url });
    // Browsers (Safari especially) only load after play() and refuse play() long after the tap: start at once there;
    // an HTML audio element applies a seek made before it has loaded
    if (Platform.OS !== 'web') await loaded;
    clearTimeout(giveUp);
    if (gen !== generation) return;
    await p.seekTo(clampStart(startMs) / 1000);
    if (gen !== generation) return;
    p.play();
    set({ status: 'playing' });
    stopTimer = setTimeout(() => fadeOut(gen), SNIPPET_MS - FADE_MS);
  } catch (e) {
    logger.warn('snippet failed', { error: String(e) });
    if (gen === generation) stopNow();
    throw e;
  }
}

/** Stops the snippet (only if it is `key`'s, when given). */
export function stopSnippet(key?: string) {
  if (key && state.key !== key) return;
  if (state.status !== 'idle') stopNow();
}

/** Play/pause for a song card. */
export function toggleSnippet(key: string, song: Pick<Song, 'preview_url' | 'start_ms'>): Promise<void> {
  if (state.key === key && state.status !== 'idle') {
    stopNow();
    return Promise.resolve();
  }
  return playSnippet(key, song);
}
