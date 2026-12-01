import type { Event } from './types';

/**
 * Events already loaded this session (lists and event pages), so an event page opens instantly with what the app
 * already knows and refreshes in the background. Memory only, at most MAX entries.
 */
const MAX = 300;
const cache = new Map<string, Event>();

export function rememberEvents(events: Event[]) {
  for (const e of events) {
    if (!e?.id) continue;
    // A list row never replaces a fuller event page copy (pages carry the series, ticket details etc.)
    const prev = cache.get(e.id);
    cache.delete(e.id);
    cache.set(e.id, prev?.series && !e.series ? { ...prev, ...e, series: prev.series } : e);
  }
  while (cache.size > MAX) cache.delete(cache.keys().next().value as string);
}

export function peekEvent(id: string | undefined): Event | null {
  return id ? cache.get(id) ?? null : null;
}

/** Test helper. */
export function clearEventCache() {
  cache.clear();
}
