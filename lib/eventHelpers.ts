import type { Event } from './types';
import { formatCents } from './fees';

export function minTicketPrice(event: Pick<Event, 'is_paid' | 'ticket_types'>): number | null {
  if (!event.is_paid || !event.ticket_types?.length) return null;
  return Math.min(...event.ticket_types.map(t => t.price_cents));
}

export function priceLabel(event: Pick<Event, 'is_paid' | 'ticket_types' | 'is_repost'>): string {
  // A repost's price lives on the original listing; the chip says what kind of post this is instead
  if (event.is_repost) return 'Repost';
  if (!event.is_paid) return 'Free';
  const min = minTicketPrice(event);
  if (min === null) return 'Tickets';
  const multiple = (event.ticket_types?.length ?? 0) > 1;
  return `${multiple ? 'From ' : ''}${formatCents(min)}`;
}

export function locationLabel(event: Pick<Event, 'format' | 'venue_name' | 'city' | 'state'>): string {
  if (event.format === 'online') return 'Online';
  const place = event.venue_name || event.city || 'Location TBA';
  return event.format === 'hybrid' ? `${place} · Online` : place;
}

export function isSoldOut(event: Pick<Event, 'max_capacity' | 'going_count' | 'ticket_types' | 'is_paid'>): boolean {
  if (event.is_paid && event.ticket_types.length > 0) {
    return event.ticket_types.every(tt => tt.quantity !== null && tt.quantity !== undefined && (tt.tickets_sold ?? 0) >= tt.quantity);
  }
  return !!event.max_capacity && event.going_count >= event.max_capacity;
}

export const EVENT_URL_BASE = 'https://christlinksocial.com';

/** "DW Bible Study!" → "dw-bible-study": plain letters and digits only, at most 40 characters. */
export function slugify(text: string | null | undefined): string {
  return (text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
}

/**
 * Share link. With the name: a short link that reads well, christlinksocial.com/e/dw-bible-study-ffeabba5 (the server
 * resolves the last 8 characters, the start of the event id, so renaming an event never breaks a link). Without it:
 * the full /event/<id> address.
 */
export function eventShareUrl(eventId: string, name?: string | null): string {
  if (name === undefined || !/^[0-9a-f]{8}/i.test(eventId)) return `${EVENT_URL_BASE}/event/${eventId}`;
  const code = eventId.slice(0, 8).toLowerCase();
  const slug = slugify(name);
  return `${EVENT_URL_BASE}/e/${slug ? `${slug}-` : ''}${code}`;
}

/** The 8-character code at the end of a /e/ link ("dw-bible-study-ffeabba5" → "ffeabba5"), or null. */
export function shortCodeFrom(segment: string | null | undefined): string | null {
  const m = /(?:^|-)([0-9a-f]{8})$/i.exec(segment ?? '');
  return m ? m[1].toLowerCase() : null;
}

/** Emoji fallback per event type when there is no cover photo. */
export function eventGlyph(event: Pick<Event, 'emoji' | 'event_type'>): string {
  if (event.emoji) return event.emoji;
  const map: Record<string, string> = {
    worship: '🎶',
    'bible study': '📖',
    retreat: '⛰️',
    youth: '🔥',
    concert: '🎤',
    prayer: '🙏',
    conference: '🎙️',
    community: '🤝',
    fellowship: '🍞',
    outreach: '💛',
  };
  return map[(event.event_type ?? '').toLowerCase()] ?? '✝️';
}

/** Where "edit" goes: reposts have their own short form, hosted events the full editor. */
export function editEventPath(event: Pick<Event, 'id' | 'is_repost'>): string {
  return event.is_repost ? `/event/repost?id=${event.id}` : `/event/create?id=${event.id}`;
}

/** The link to open for tickets or RSVP on a repost's original listing, and the original post if it's a different page. */
export function repostLinks(event: Pick<Event, 'source_url' | 'ticket_url'>): { tickets: string | null; original: string | null } {
  const tickets = event.ticket_url || event.source_url || null;
  const original = event.source_url && event.source_url !== tickets ? event.source_url : null;
  return { tickets, original };
}

/** "eventbrite.com" from a listing link, for button captions. Empty when the link can't be read. */
export function linkHost(link?: string | null): string {
  const m = /^https?:\/\/([^/?#]+)/i.exec(link ?? '');
  return m ? m[1].replace(/^www\./i, '').toLowerCase() : '';
}
