import type { Song, SongResult } from './types';

/** Apple previews are 30 s. A snippet plays SNIPPET_MS from the chosen start, which must leave room for it. */
export const PREVIEW_MS = 30_000;
export const SNIPPET_MS = 15_000;
/** Same limit the server checks (backend music/song.ts). */
export const MAX_START_MS = 25_000;

export function clampStart(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.min(MAX_START_MS, Math.max(0, Math.round(ms / 500) * 500));
}

/** "0:12" */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function songFromResult(r: Omit<Song, 'start_ms'> | SongResult, startMs = 0): Song {
  return {
    title: r.title,
    artist: r.artist,
    artwork_url: r.artwork_url,
    preview_url: r.preview_url,
    apple_url: r.apple_url,
    start_ms: clampStart(startMs),
  };
}

/** Only the fields the server stores, so an object read back from the API can be sent again as is. */
export function cleanSong(s: Song): Song {
  return {
    title: s.title,
    artist: s.artist,
    artwork_url: s.artwork_url,
    preview_url: s.preview_url,
    apple_url: s.apple_url,
    start_ms: clampStart(s.start_ms),
  };
}

export interface ListenOption {
  key: 'apple' | 'spotify' | 'youtube-music' | 'youtube';
  label: string;
  url: string;
}

/** Where "Listen on" can open the song: Apple's own link, and a search on the other services. */
export function listenOptions(song: Pick<Song, 'title' | 'artist' | 'apple_url'>): ListenOption[] {
  const q = encodeURIComponent(`${song.title} ${song.artist}`.trim());
  return [
    { key: 'apple', label: 'Apple Music', url: song.apple_url },
    { key: 'spotify', label: 'Spotify', url: `https://open.spotify.com/search/${q}` },
    { key: 'youtube-music', label: 'YouTube Music', url: `https://music.youtube.com/search?q=${q}` },
    { key: 'youtube', label: 'YouTube', url: `https://www.youtube.com/results?search_query=${q}` },
  ];
}
