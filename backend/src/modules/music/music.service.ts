import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import Redis from 'ioredis';
import { InjectRedis } from '../../redis';
import { CacheService } from '../../cache/cache.service';
import { isAppleUrl, PREVIEW_MS } from './song';

export interface SongResult {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  artwork_url: string;
  preview_url: string;
  apple_url: string;
  /** Length of the preview clip (Apple's trackTimeMillis is the whole song, so this is a constant). */
  preview_ms: number;
}

interface ITunesTrack {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackViewUrl?: string;
}

const SEARCH_URL = 'https://itunes.apple.com/search';
const TIMEOUT_MS = 6000;
/** Same words give the same songs for hours; caching keeps us well inside Apple's per-IP allowance. */
const CACHE_SECONDS = 6 * 60 * 60;
/**
 * Apple allows roughly 20 search calls a minute per IP, and every app user shares the API's address. Past this many
 * uncached calls in a minute we say "try again" rather than get the server blocked.
 */
const UPSTREAM_PER_MINUTE = 18;
const MAX_QUERY = 100;
const UNAVAILABLE = 'Song search is unavailable right now. Please try again in a minute.';

export function normalizeQuery(q: unknown): string {
  return typeof q === 'string' ? q.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, MAX_QUERY) : '';
}

/** Keeps the fields the app needs, with large artwork, and drops anything without an Apple-hosted preview. */
export function trimResults(tracks: ITunesTrack[]): SongResult[] {
  const out: SongResult[] = [];
  for (const t of tracks) {
    const artwork = t.artworkUrl100?.replace(/\/100x100(bb)?\./, '/600x600$1.');
    if (!t.trackName || !t.artistName || !isAppleUrl(t.previewUrl) || !isAppleUrl(artwork) || !isAppleUrl(t.trackViewUrl)) continue;
    out.push({
      id: String(t.trackId ?? t.previewUrl),
      title: t.trackName.slice(0, 200),
      artist: t.artistName.slice(0, 200),
      album: t.collectionName?.slice(0, 200) ?? null,
      artwork_url: artwork!,
      preview_url: t.previewUrl!,
      apple_url: t.trackViewUrl!,
      preview_ms: PREVIEW_MS,
    });
  }
  return out;
}

/** Song search through Apple's free iTunes Search API (no key). */
@Injectable()
export class MusicService {
  private readonly log = new Logger('Music');

  constructor(
    private readonly cache: CacheService,
    @InjectRedis() private readonly redis: Redis,
  ) {}

  async search(q: unknown): Promise<{ results: SongResult[] }> {
    const term = normalizeQuery(q);
    if (term.length < 2) return { results: [] };
    return this.cache.getOrSet('music', term, CACHE_SECONDS, async () => ({ results: await this.fetchSongs(term) }));
  }

  private async underUpstreamLimit(): Promise<boolean> {
    try {
      const key = `music:itunes:${Math.floor(Date.now() / 60_000)}`;
      const n = await this.redis.incr(key);
      if (n === 1) await this.redis.expire(key, 120);
      return n <= UPSTREAM_PER_MINUTE;
    } catch {
      return true; // Redis down: fail open
    }
  }

  private async fetchSongs(term: string): Promise<SongResult[]> {
    if (!(await this.underUpstreamLimit())) throw new ServiceUnavailableException(UNAVAILABLE);
    const params = new URLSearchParams({ term, entity: 'song', media: 'music', limit: '20', explicit: 'No' });
    let res: Response;
    try {
      res = await fetch(`${SEARCH_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
    } catch (e) {
      this.log.warn(`iTunes search failed: ${(e as Error).message}`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    if (!res.ok) {
      this.log.warn(`iTunes search returned ${res.status}`);
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    const body = (await res.json().catch(() => null)) as { results?: ITunesTrack[] } | null;
    return trimResults(Array.isArray(body?.results) ? body!.results : []);
  }
}
