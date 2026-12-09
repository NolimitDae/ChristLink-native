import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../../prisma/generated/client';
import { sanitizeText } from '../community/text';
import { assertAllowed } from '../../common/content-filter';

/** A song attached to a post, profile or event: Apple's preview metadata plus where the snippet starts. */
export interface Song {
  title: string;
  artist: string;
  artwork_url: string;
  preview_url: string;
  apple_url: string;
  start_ms: number;
}

/** Apple previews are 30 s; the app plays about 15 s from start_ms, so the start must leave room for it. */
export const PREVIEW_MS = 30_000;
export const MAX_START_MS = 25_000;
const MAX_TEXT = 200;
const MAX_URL = 1000;
/** Only Apple's own hosts (the iTunes Search API's preview, artwork and store links), matched on a dot boundary. */
const APPLE_DOMAINS = ['apple.com', 'mzstatic.com'];

export function isAppleUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > MAX_URL) return false;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return APPLE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

const invalid = (what: string) => new BadRequestException(`Invalid song: ${what}.`);

function text(v: unknown, what: string): string {
  const s = sanitizeText(v);
  if (!s) throw invalid(`${what} is required`);
  if (s.length > MAX_TEXT) throw invalid(`${what} is too long`);
  return s;
}

/**
 * Trust boundary for a song in a request body. `undefined` = leave unchanged, `Prisma.DbNull` = remove it,
 * otherwise a clean Song with only the known keys.
 */
export function parseSong(v: unknown): Song | typeof Prisma.DbNull | undefined {
  if (v === undefined) return undefined;
  if (v === null) return Prisma.DbNull;
  if (typeof v !== 'object' || Array.isArray(v)) throw invalid('expected an object');
  const o = v as Record<string, unknown>;
  for (const k of ['artwork_url', 'preview_url', 'apple_url'] as const) {
    if (!isAppleUrl(o[k])) throw invalid(`${k} must be an Apple Music link`);
  }
  const start = o.start_ms ?? 0;
  if (typeof start !== 'number' || !Number.isInteger(start) || start < 0 || start > MAX_START_MS) {
    throw invalid(`start_ms must be a whole number from 0 to ${MAX_START_MS}`);
  }
  const title = text(o.title, 'title');
  const artist = text(o.artist, 'artist');
  // The app sends what Apple returned, but the body is the client's: same word filter as other public text
  assertAllowed(title, artist);
  return {
    title,
    artist,
    artwork_url: o.artwork_url as string,
    preview_url: o.preview_url as string,
    apple_url: o.apple_url as string,
    start_ms: start,
  };
}
