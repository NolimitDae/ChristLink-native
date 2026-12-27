import type { CropRect } from './crop';
import { API_BASE, API_TIMEOUT_MS, API_MAX_RETRIES } from './constants';
import { logger } from './logger';
import { getAccessToken, refreshSession } from './session';
import type {
  EventPoll,
  AppNotification,
  CommunityPost,
  CommunityPostsResponse,
  CommunityReply,
  CouponResult,
  CreateEventPayload,
  Event,
  EventSales,
  EventsResponse,
  ForumMessage,
  HostStats,
  IdentityStatus,
  MyEventsResponse,
  MyRsvpsResponse,
  MyTicketsResponse,
  PaymentIntentResponse,
  PersonSummary,
  PostType,
  Profile,
  RefundRequest,
  RSVP,
  ServerPriceBreakdown,
  Song,
  SongResult,
  Ticket,
  TicketType,
  TicketVerifyResult,
} from './types';
import { rememberEvents } from './eventCache';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryable: boolean,
    public readonly body?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function isRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createCombinedSignal(a: AbortSignal, b: AbortSignal): AbortSignal {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (a.aborted || b.aborted) controller.abort();
  else {
    a.addEventListener('abort', abort, { once: true });
    b.addEventListener('abort', abort, { once: true });
  }
  return controller.signal;
}

export interface FetchOptions extends RequestInit {
  /** Non-idempotent requests (payments, posts) must not be retried automatically. */
  retry?: boolean;
}

/** GETs already on the wire, keyed by path + token: a second caller for the same data shares the first request. */
const inFlight = new Map<string, Promise<unknown>>();

export function apiFetch<T>(path: string, options: FetchOptions = {}, accessToken?: string, signal?: AbortSignal): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  // Only plain GETs without a caller's abort signal are shared (one caller cancelling must not cancel the other)
  if (method !== 'GET' || signal || options.body) return apiFetchOnce<T>(path, options, accessToken, signal);
  const key = `${accessToken ?? ''} ${path}`;
  const pending = inFlight.get(key);
  if (pending) return pending as Promise<T>;
  const request = apiFetchOnce<T>(path, options, accessToken).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

/** Photo uploads carry the full picture, so they get longer on a weak signal. */
const UPLOAD_TIMEOUT_MS = 90_000;
const timeoutFor = (path: string) => (/^\/api\/(upload-|reposts\/flyer|identity\/submit)/.test(path) ? UPLOAD_TIMEOUT_MS : API_TIMEOUT_MS);

async function apiFetchOnce<T>(
  path: string,
  options: FetchOptions = {},
  accessToken?: string,
  signal?: AbortSignal,
): Promise<T> {
  const { retry, ...init } = options;
  const method = (init.method ?? 'GET').toUpperCase();
  const canRetry = retry ?? (method === 'GET' || method === 'HEAD');
  let headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers as Record<string, string>),
  };
  // The stored session's token wins: it is refreshed here, while screens may hold an older copy.
  const token = (await getAccessToken()) ?? accessToken;
  if (token) headers.Authorization = `Bearer ${token}`;

  let attempt = 0;
  let reauthed = false;
  for (;;) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutFor(path));
    const combined = signal ? createCombinedSignal(signal, controller.signal) : controller.signal;

    try {
      const response = await fetch(`${API_BASE}${path}`, { ...init, headers, signal: combined as RequestInit['signal'] });
      clearTimeout(timeoutId);
      const text = await response.text();
      let data: unknown = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = { error: text.slice(0, 200) };
        }
      }

      if (!response.ok) {
        // A 401 means the request was rejected before running, so one retry is safe even for payments.
        if (response.status === 401 && token && !reauthed) {
          reauthed = true;
          const fresh = await refreshSession();
          if (fresh) {
            headers = { ...headers, Authorization: `Bearer ${fresh.accessToken}` };
            continue;
          }
        }
        const body = (data ?? {}) as Record<string, unknown>;
        const message = typeof body.error === 'string' ? body.error : `Request failed (${response.status})`;
        const retryable = isRetryable(response.status);
        if (retryable && canRetry && attempt < API_MAX_RETRIES) {
          const backoff = Math.min(1000 * 2 ** attempt, 8000);
          logger.warn(`API ${response.status}, retrying in ${backoff}ms`, { path, attempt: attempt + 1 });
          attempt++;
          await sleep(backoff);
          continue;
        }
        throw new ApiError(message, response.status, retryable, body);
      }
      return (data ?? {}) as T;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof ApiError) throw err;
      if ((err as Error).name === 'AbortError') {
        if (signal?.aborted) throw new ApiError('Request cancelled', 0, false);
        if (!canRetry || attempt >= API_MAX_RETRIES) throw new ApiError('Request timed out', 0, true);
      } else if (!canRetry || attempt >= API_MAX_RETRIES) {
        logger.error('API request failed', { path, error: String(err) });
        throw new ApiError('Network error. Please check your connection.', 0, true);
      }
      const backoff = Math.min(1000 * 2 ** attempt, 8000);
      attempt++;
      await sleep(backoff);
    }
  }
}

function json(body: unknown, method = 'POST'): FetchOptions {
  return { method, body: JSON.stringify(body) };
}

// ── Auth (email one-time code) ───────────────────────────────
export interface VerifyOtpResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: { id: string; email: string; profile?: Profile | null };
}

/** Sends a 6-digit code. A name is stored for the new profile. */
export function requestSignInCode(email: string, fullName?: string): Promise<{ success: boolean; message?: string }> {
  return fullName ? apiFetch('/api/auth/signup', json({ email, fullName })) : apiFetch('/api/auth/signin', json({ email }));
}

export function verifySignInCode(email: string, token: string): Promise<VerifyOtpResponse> {
  return apiFetch('/api/auth/verify-otp', json({ email, token }));
}

/**
 * Website switch-over: trades the old Supabase site's session (same domain, read from the browser) for a session on
 * this API, so visitors of christlinksocial.com stay signed in. Web only; see lib/legacySession.ts.
 */
export function exchangeLegacySession(refreshToken: string): Promise<VerifyOtpResponse> {
  return apiFetch('/api/auth/legacy-exchange', json({ refreshToken }));
}

export function revokeRefreshToken(refreshToken: string): Promise<unknown> {
  return apiFetch('/api/auth/signout', json({ refreshToken }));
}

// ── Normalizers: the API returns some web-specific field names ────────────
type RawEvent = Partial<Omit<Event, 'ticket_types'>> & {
  host_avatar?: string;
  confirmed_rsvps?: number;
  ticket_types?: (TicketType & { sold?: number })[] | null;
};

export function normalizeEvent(raw: RawEvent): Event {
  const ticketTypes = (raw.ticket_types ?? []).map(tt => ({
    ...tt,
    tickets_sold: tt.tickets_sold ?? tt.sold ?? 0,
  }));
  return {
    ...(raw as Event),
    host_avatar_url: raw.host_avatar_url ?? raw.host_avatar,
    going_count: raw.going_count ?? raw.confirmed_rsvps ?? raw.rsvp_count ?? 0,
    ticket_types: ticketTypes,
    format: raw.format ?? 'in_person',
  };
}

type RawPost = Partial<CommunityPost> & { author_id?: string; body?: string };

export function normalizePost(raw: RawPost): CommunityPost {
  return {
    ...(raw as CommunityPost),
    user_id: raw.user_id ?? raw.author_id ?? '',
    content: raw.content ?? raw.body ?? '',
    amen_count: raw.amen_count ?? 0,
    reply_count: raw.reply_count ?? 0,
  };
}

type RawReply = Partial<CommunityReply> & { author_id?: string; body?: string };

export function normalizeReply(raw: RawReply): CommunityReply {
  return {
    ...(raw as CommunityReply),
    user_id: raw.user_id ?? raw.author_id ?? '',
    content: raw.content ?? raw.body ?? '',
  };
}

// ── Events ───────────────────────────────────────────────────
export interface GetEventsParams {
  type?: string;
  city?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  is_paid?: boolean;
  q?: string;
  format?: string;
  host_id?: string;
  include_past?: boolean;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}

export async function getEvents(params: GetEventsParams = {}): Promise<EventsResponse> {
  const { signal, ...rest } = params;
  const qs = new URLSearchParams();
  if (rest.type && rest.type !== 'All') qs.set('type', rest.type);
  if (rest.city) qs.set('city', rest.city);
  if (rest.lat !== undefined) qs.set('lat', String(rest.lat));
  if (rest.lng !== undefined) qs.set('lng', String(rest.lng));
  if (rest.radius !== undefined) qs.set('radius', String(rest.radius));
  if (rest.is_paid !== undefined) qs.set('is_paid', String(rest.is_paid));
  if (rest.q) qs.set('q', rest.q);
  if (rest.format) qs.set('format', rest.format);
  if (rest.host_id) qs.set('host_id', rest.host_id);
  if (rest.include_past) qs.set('include_past', 'true');
  if (rest.limit !== undefined) qs.set('limit', String(rest.limit));
  if (rest.offset !== undefined) qs.set('offset', String(rest.offset));
  const query = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch<{ events?: RawEvent[] }>(`/api/events${query}`, {}, undefined, signal);
  const events = (res.events ?? []).map(normalizeEvent);
  rememberEvents(events);
  return { events };
}

export async function getEvent(id: string, accessToken?: string, signal?: AbortSignal): Promise<Event> {
  const ev = normalizeEvent(await apiFetch<RawEvent>(`/api/events/${encodeURIComponent(id)}`, {}, accessToken, signal));
  rememberEvents([ev]);
  return ev;
}

/** Events by id in as few requests as possible (50 per request; order kept, missing ones skipped). */
export async function getEventsByIds(ids: string[], accessToken?: string): Promise<Event[]> {
  const unique = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += 50) chunks.push(unique.slice(i, i + 50));
  return (await Promise.all(chunks.map(c => eventsBatch(c, accessToken)))).flat();
}

async function eventsBatch(ids: string[], accessToken?: string): Promise<Event[]> {
  try {
    const res = await apiFetch<{ events?: RawEvent[] }>(`/api/events/batch?ids=${ids.map(encodeURIComponent).join(',')}`, {}, accessToken);
    const events = (res.events ?? []).map(normalizeEvent);
    rememberEvents(events);
    return events;
  } catch (err) {
    // An API without the batch route answers 404 ("batch" isn't an event id): load them one by one
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
    const loaded = await Promise.allSettled(ids.map(id => getEvent(id, accessToken)));
    return loaded.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
  }
}

export async function createEvent(payload: CreateEventPayload, accessToken: string): Promise<Event> {
  const res = await apiFetch<RawEvent & { event?: RawEvent }>('/api/events', json(payload), accessToken);
  return normalizeEvent(res.event ?? res);
}

export async function updateEvent(id: string, payload: Partial<CreateEventPayload>, accessToken: string): Promise<Event> {
  const res = await apiFetch<RawEvent & { event?: RawEvent }>(`/api/events/${id}`, json(payload, 'PATCH'), accessToken);
  return normalizeEvent(res.event ?? res);
}

/**
 * A host cancels their event (deleted instead while it is still a draft). For a repeating event, `following` cancels
 * this date and every later one and stops new dates being added.
 */
export function cancelEvent(
  id: string,
  accessToken: string,
  scope?: 'following',
): Promise<{ success: boolean; action: 'cancelled' | 'deleted' | 'series_ended'; dates?: number }> {
  return apiFetch(`/api/events/${id}${scope ? `?scope=${scope}` : ''}`, { method: 'DELETE' }, accessToken);
}

// ── Event polls ──────────────────────────────────────────────
export async function getEventPolls(eventId: string, accessToken?: string): Promise<EventPoll[]> {
  return (await apiFetch<{ polls: EventPoll[] }>(`/api/events/${encodeURIComponent(eventId)}/polls`, {}, accessToken)).polls ?? [];
}

/** Host only: a question with 2-6 choices. */
export function createEventPoll(eventId: string, poll: { question: string; options: string[] }, accessToken: string): Promise<EventPoll> {
  return apiFetch(`/api/events/${encodeURIComponent(eventId)}/polls`, json(poll), accessToken);
}

export function votePoll(pollId: string, optionId: string, accessToken: string): Promise<EventPoll> {
  return apiFetch(`/api/polls/${pollId}/vote`, json({ optionId }), accessToken);
}

export function unvotePoll(pollId: string, accessToken: string): Promise<EventPoll> {
  return apiFetch(`/api/polls/${pollId}/vote`, { method: 'DELETE' }, accessToken);
}

/** Host only: stop (or reopen) voting. */
export function setPollClosed(pollId: string, closed: boolean, accessToken: string): Promise<EventPoll> {
  return apiFetch(`/api/polls/${pollId}`, json({ closed }, 'PATCH'), accessToken);
}

export function deletePoll(pollId: string, accessToken: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/polls/${pollId}`, { method: 'DELETE' }, accessToken);
}

export function publishEvent(id: string, accessToken: string): Promise<unknown> {
  return apiFetch(`/api/events/${id}/publish`, { method: 'PATCH' }, accessToken);
}

export function scheduleEvent(id: string, publishAt: string, accessToken: string): Promise<unknown> {
  return apiFetch(`/api/events/${id}/schedule`, json({ publish_at: publishAt }, 'PATCH'), accessToken);
}

export function duplicateEvent(id: string, accessToken: string): Promise<{ event?: Event; id?: string }> {
  return apiFetch(`/api/events/${id}/duplicate`, { method: 'POST' }, accessToken);
}

export function toggleEventVisibility(id: string, accessToken: string): Promise<unknown> {
  return apiFetch(`/api/events/${id}/toggle-visibility`, { method: 'PATCH' }, accessToken);
}

export async function getMyEvents(accessToken: string): Promise<MyEventsResponse> {
  const res = await apiFetch<{ events?: RawEvent[] }>('/api/my-events', {}, accessToken);
  return { events: (res.events ?? []).map(normalizeEvent) };
}

export async function getMyRsvps(accessToken: string): Promise<MyRsvpsResponse> {
  const res = await apiFetch<{ rsvps?: RSVP[] }>('/api/my-rsvps', {}, accessToken);
  return { rsvps: res.rsvps ?? [] };
}

export async function getMyTickets(accessToken: string): Promise<MyTicketsResponse> {
  const res = await apiFetch<{ tickets?: Ticket[] }>('/api/my-tickets', {}, accessToken);
  const tickets = (res.tickets ?? [])
    .filter(t => t.status !== 'pending' && t.status !== 'failed')
    .map(t => ({ ...t, ticket_type_name: t.ticket_type_name ?? t.ticket_types?.name ?? undefined }));
  return { tickets };
}

// ── RSVP ────────────────────────────────────────────────────
export function rsvpToEvent(eventId: string, accessToken: string): Promise<{ success?: boolean; rsvp?: RSVP }> {
  return apiFetch('/api/rsvp', json({ eventId }), accessToken);
}

export function cancelRsvp(eventId: string, accessToken: string): Promise<{ success?: boolean }> {
  return apiFetch(`/api/rsvp/${eventId}`, { method: 'DELETE' }, accessToken);
}

export function getRsvp(eventId: string, accessToken: string): Promise<{ rsvp: RSVP | null }> {
  return apiFetch(`/api/rsvp/${eventId}`, {}, accessToken);
}

/** Waitlist for a full free event or a sold-out paid one. `position` is 1-based while waiting; null once notified. */
export interface WaitlistStatus {
  joined: boolean;
  status: 'waiting' | 'notified' | null;
  position: number | null;
  waiting: number;
}

export function getWaitlist(eventId: string, accessToken: string): Promise<WaitlistStatus> {
  return apiFetch(`/api/events/${eventId}/waitlist`, {}, accessToken);
}

export function joinWaitlist(eventId: string, accessToken: string): Promise<WaitlistStatus> {
  return apiFetch(`/api/events/${eventId}/waitlist`, { method: 'POST' }, accessToken);
}

export function leaveWaitlist(eventId: string, accessToken: string): Promise<{ success?: boolean }> {
  return apiFetch(`/api/events/${eventId}/waitlist`, { method: 'DELETE' }, accessToken);
}

export async function getEventAttendees(
  eventId: string,
  accessToken?: string,
  signal?: AbortSignal,
): Promise<{ attendees: PersonSummary[]; total: number }> {
  const res = await apiFetch<{ attendees?: PersonSummary[]; total?: number }>(
    `/api/events/${eventId}/attendees`,
    {},
    accessToken,
    signal,
  );
  const attendees = res.attendees ?? [];
  return { attendees, total: res.total ?? attendees.length };
}

export function inviteFollowers(eventId: string, followerIds: string[], accessToken: string): Promise<{ sent: number }> {
  return apiFetch(`/api/events/${eventId}/invite`, json({ followerIds }), accessToken);
}

// ── Payments (Stripe test mode until launch; see docs/PAYMENTS.md) ─────────
export function getPriceBreakdown(priceCents: number, qty: number, absorb: boolean): Promise<ServerPriceBreakdown> {
  return apiFetch(`/api/price-breakdown?price=${priceCents}&qty=${qty}&absorb=${absorb}`);
}

export async function getTaxEstimate(amountCents: number, accessToken: string): Promise<number> {
  const res = await apiFetch<{ taxAmountCents?: number }>('/api/tax-estimate', json({ amountCents }), accessToken);
  return res.taxAmountCents ?? 0;
}

export function validateCoupon(eventId: string, code: string, ticketPriceCents: number, qty: number): Promise<CouponResult> {
  return apiFetch(`/api/events/${eventId}/validate-coupon`, json({ code, ticketPriceCents, qty }));
}

export function createPaymentIntent(
  payload: { eventId: string; ticketTypeId?: string; qty: number; buyerEmail?: string; couponCode?: string | null },
  accessToken: string,
): Promise<PaymentIntentResponse> {
  return apiFetch('/api/create-payment-intent', json(payload), accessToken);
}

/** Confirm-by-intent fallback: confirms the ticket immediately instead of waiting for the webhook. */
export function confirmTicketByIntent(paymentIntentId: string, accessToken: string): Promise<unknown> {
  return apiFetch('/api/tickets/confirm-by-intent', json({ paymentIntentId }), accessToken);
}

export function requestRefund(ticketId: string, reason: string, accessToken: string): Promise<unknown> {
  return apiFetch(`/api/tickets/${ticketId}/request-refund`, json({ reason }), accessToken);
}

export function hostRefundTicket(ticketId: string, accessToken: string): Promise<unknown> {
  return apiFetch(`/api/tickets/${ticketId}/refund`, { method: 'POST' }, accessToken);
}

/** A short-lived signed .pkpass URL that Safari / Wallet can open without a bearer header. */
export function getWalletLink(ticketId: string, accessToken: string): Promise<{ url: string }> {
  return apiFetch(`/api/tickets/${ticketId}/wallet-link`, {}, accessToken);
}

/** Apple Wallet link for an RSVP pass (free events); QR {"rsvpId","code","eventId"}. */
export function getRsvpWalletLink(rsvpId: string, accessToken: string): Promise<{ url: string }> {
  return apiFetch(`/api/rsvps/${rsvpId}/wallet-link`, {}, accessToken);
}

/** Google Wallet save link for an RSVP pass. */
export function getRsvpGoogleWalletLink(rsvpId: string, accessToken: string): Promise<{ url: string }> {
  return apiFetch(`/api/rsvps/${rsvpId}/google-wallet-link`, {}, accessToken);
}

/** "Add to Google Wallet" save link (pay.google.com). 503 until the server has Google Wallet keys. */
export function getGoogleWalletLink(ticketId: string, accessToken: string): Promise<{ url: string }> {
  return apiFetch(`/api/tickets/${ticketId}/google-wallet-link`, {}, accessToken);
}

export function validateListingPromo(
  code: string,
  accessToken: string,
): Promise<{ promo_id: string; discount_cents: number; final_cents: number; discount_type: string; discount_value: number }> {
  return apiFetch('/api/validate-listing-promo', json({ code }), accessToken);
}

/**
 * The listing fee comes out of the event's first ticket sales instead of a card payment. The iOS app always uses this
 * (a card payment for a listing inside the app could count as a digital purchase under App Store Guideline 3.1.1).
 */
export function listingFeeFromSales(eventId: string, promoCode: string | undefined, accessToken: string): Promise<{ success: boolean; owed_cents: number }> {
  return apiFetch('/api/listing-fee-from-sales', json({ eventId, promoCode }), accessToken);
}

/** Which optional features the server has switched on (Wallet passes, flyer reading) and the listing fee price. */
export interface AppConfig {
  apple_wallet: boolean;
  google_wallet: boolean;
  flyer_reading: boolean;
  listing_fee_cents: number;
}

export function getAppConfig(): Promise<AppConfig> {
  return apiFetch('/api/app-config');
}

export function chargeListingFee(
  payload: { paymentMethodId?: string; eventId: string; hostEmail?: string; promoCode?: string },
  accessToken: string,
): Promise<{ success: boolean; error?: string; resetCard?: boolean }> {
  return apiFetch('/api/charge-listing-fee', json(payload), accessToken);
}

// ── Host: sales, refunds, payouts, check-in ─────────────────
export async function getEventSales(eventId: string, accessToken: string): Promise<EventSales> {
  const res = await apiFetch<EventSales & { event: RawEvent }>(`/api/events/${eventId}/sales`, {}, accessToken);
  return { ...res, event: normalizeEvent(res.event), tickets: res.tickets ?? [], rsvps: res.rsvps ?? [] };
}

export async function getRefundRequests(eventId: string, accessToken: string): Promise<RefundRequest[]> {
  const res = await apiFetch<{ requests?: RefundRequest[] }>(`/api/refund-requests?eventId=${eventId}`, {}, accessToken);
  return res.requests ?? [];
}

export function decideRefundRequest(requestId: string, action: 'approve' | 'deny', accessToken: string): Promise<unknown> {
  return apiFetch(`/api/refund-requests/${requestId}/${action}`, { method: 'POST' }, accessToken);
}

export function verifyTicket(
  payload: { ticketId?: string; rsvpId?: string; code?: string; eventId: string },
  accessToken: string,
): Promise<TicketVerifyResult> {
  return apiFetch('/api/tickets/verify', json(payload), accessToken);
}

export function getAttendance(eventId: string, accessToken: string): Promise<{ checked_in: number; total: number }> {
  return apiFetch(`/api/events/${eventId}/attendance`, {}, accessToken);
}

export function startConnectOnboarding(accessToken: string): Promise<{ url?: string; error?: string; platformSetup?: boolean }> {
  return apiFetch('/api/connect-onboard', { method: 'POST' }, accessToken);
}

/** Client secret for Stripe's embedded Connect components (payout setup and payouts shown inside Christ Link). */
export function createConnectSession(accessToken: string): Promise<{ client_secret: string; accountId: string }> {
  return apiFetch('/api/connect/account-session', { method: 'POST' }, accessToken);
}

export function syncConnectStatus(accessToken: string): Promise<unknown> {
  return apiFetch('/api/connect-sync', { method: 'POST' }, accessToken);
}

export function getHostStats(userId: string): Promise<HostStats> {
  return apiFetch(`/api/profiles/${userId}/stats`);
}

export function submitIdentity(legalName: string, idDocBase64: string, accessToken: string): Promise<unknown> {
  return apiFetch('/api/identity/submit', json({ legal_name: legalName, id_doc_base64: idDocBase64 }), accessToken);
}

export function getIdentityStatus(accessToken: string): Promise<IdentityStatus> {
  return apiFetch('/api/identity/status', {}, accessToken);
}

// ── Community ────────────────────────────────────────────────
export const FEED_PAGE = 30;

/** Newest posts first; `offset` loads the next page (the server's default page is FEED_PAGE). */
export async function getCommunityPosts(accessToken?: string, signal?: AbortSignal, offset = 0): Promise<CommunityPostsResponse> {
  const path = offset > 0 ? `/api/community-posts?limit=${FEED_PAGE}&offset=${offset}` : '/api/community-posts';
  const res = await apiFetch<{ posts?: RawPost[] }>(path, {}, accessToken, signal);
  return { posts: (res.posts ?? []).map(normalizePost) };
}

/** `image_url` comes from uploadPostImage; text may be empty when a photo or song is attached. */
export async function createCommunityPost(
  content: string,
  accessToken: string,
  extra: { image_url?: string; song?: Song | null } = {},
): Promise<CommunityPost> {
  const body: Record<string, unknown> = { content, body: content };
  if (extra.image_url) body.image_url = extra.image_url;
  if (extra.song) body.song = extra.song;
  const res = await apiFetch<RawPost & { post?: RawPost }>('/api/community-posts', json(body), accessToken);
  return normalizePost(res.post ?? res);
}

/** Stores one Community post photo (a base64 data URL, max 10 MB); returns its public URL for createCommunityPost. */
export function uploadPostImage(dataUrl: string, accessToken: string, crop?: CropRect): Promise<{ url: string }> {
  return apiFetch('/api/upload-post-image', json({ dataUrl, crop }), accessToken);
}

export function deleteCommunityPost(postId: string, accessToken: string): Promise<unknown> {
  return apiFetch(`/api/community-posts/${postId}`, { method: 'DELETE' }, accessToken);
}

export function amenPost(postId: string, accessToken: string): Promise<{ amened: boolean; amen_count: number }> {
  return apiFetch(`/api/community-posts/${postId}/amen`, { method: 'POST' }, accessToken);
}

export async function getCommunityReplies(postId: string, accessToken?: string, signal?: AbortSignal): Promise<{ replies: CommunityReply[] }> {
  const res = await apiFetch<{ replies?: RawReply[] }>(`/api/community-posts/${postId}/replies`, {}, accessToken, signal);
  return { replies: (res.replies ?? []).map(normalizeReply) };
}

export async function createCommunityReply(postId: string, content: string, accessToken: string): Promise<CommunityReply> {
  const res = await apiFetch<RawReply & { reply?: RawReply }>(
    `/api/community-posts/${postId}/replies`,
    json({ content, body: content }),
    accessToken,
  );
  return normalizeReply(res.reply ?? res);
}

export function amenReply(replyId: string, accessToken: string): Promise<{ amened: boolean; amen_count: number }> {
  return apiFetch(`/api/community-replies/${replyId}/amen`, { method: 'POST' }, accessToken);
}

export type { PostType };

// ── Event forum ──────────────────────────────────────────────
export async function getForum(eventId: string, accessToken?: string): Promise<ForumMessage[]> {
  const res = await apiFetch<{ posts?: ForumMessage[] } | ForumMessage[]>(`/api/events/${eventId}/forum`, {}, accessToken);
  return Array.isArray(res) ? res : res.posts ?? [];
}

export function postForum(eventId: string, content: string, accessToken: string): Promise<ForumMessage> {
  return apiFetch(`/api/events/${eventId}/forum`, json({ content }), accessToken);
}

// ── Profile & social ─────────────────────────────────────────
export function getProfile(accessToken: string, signal?: AbortSignal): Promise<Profile> {
  return apiFetch('/api/profile', {}, accessToken, signal);
}

export function updateProfile(updates: Partial<Profile>, accessToken: string): Promise<Profile> {
  return apiFetch('/api/profile', json(updates, 'PATCH'), accessToken);
}

export function getPublicProfile(userId: string, accessToken?: string): Promise<Profile> {
  return apiFetch(`/api/profile/public/${userId}`, {}, accessToken);
}

export function supportPrayerRequest(userId: string, accessToken: string): Promise<unknown> {
  return apiFetch('/api/profile/prayer-support', json({ userId }), accessToken);
}

export async function getFollowers(accessToken: string): Promise<PersonSummary[]> {
  const res = await apiFetch<{ followers?: PersonSummary[] }>('/api/followers', {}, accessToken);
  return res.followers ?? [];
}

/** People who follow `userId` (public, newest first, up to 200). */
export async function getFollowersOf(userId: string): Promise<PersonSummary[]> {
  const res = await apiFetch<{ users?: PersonSummary[] }>(`/api/followers/${encodeURIComponent(userId)}`);
  return res.users ?? [];
}

/** People `userId` follows (public, newest first, up to 200). */
export async function getFollowingOf(userId: string): Promise<PersonSummary[]> {
  const res = await apiFetch<{ users?: PersonSummary[] }>(`/api/following/${encodeURIComponent(userId)}`);
  return res.users ?? [];
}

export function followUser(userId: string, accessToken: string): Promise<{ following: boolean }> {
  return apiFetch(`/api/follow/${userId}`, { method: 'POST' }, accessToken);
}

export function unfollowUser(userId: string, accessToken: string): Promise<{ following: boolean }> {
  return apiFetch(`/api/follow/${userId}`, { method: 'DELETE' }, accessToken);
}

// ── Notifications inbox ──────────────────────────────────────
export async function getNotifications(accessToken: string): Promise<AppNotification[]> {
  const res = await apiFetch<{ notifications?: AppNotification[] }>('/api/notifications', {}, accessToken);
  return res.notifications ?? [];
}

export function markAllNotificationsRead(accessToken: string): Promise<unknown> {
  return apiFetch('/api/notifications/read-all', { method: 'POST' }, accessToken);
}

// ── Music ────────────────────────────────────────────────────
/** Song search (Apple's catalog through the API, signed in). Fewer than 2 characters returns nothing. */
export async function searchSongs(query: string, accessToken: string, signal?: AbortSignal): Promise<SongResult[]> {
  const res = await apiFetch<{ results?: SongResult[] }>(`/api/music/search?q=${encodeURIComponent(query.trim())}`, {}, accessToken, signal);
  return res.results ?? [];
}

// `crop` is the part of the photo to keep (lib/crop.ts); the server cuts it out.
// ── Uploads ──────────────────────────────────────────────────
export function uploadAvatar(dataUrl: string, accessToken: string, crop?: CropRect): Promise<{ url: string }> {
  return apiFetch('/api/upload-avatar', json({ dataUrl, crop }), accessToken);
}

export function uploadBanner(dataUrl: string, accessToken: string, crop?: CropRect): Promise<{ url: string }> {
  return apiFetch('/api/upload-banner', json({ dataUrl, crop }), accessToken);
}

export function uploadEventImage(dataUrl: string, type: 'cover' | 'gallery', accessToken: string, crop?: CropRect): Promise<{ url: string }> {
  return apiFetch('/api/upload-event-image', json({ dataUrl, type, crop }), accessToken);
}

// ── Reposts: sharing an event that's listed on another platform ──
export interface RepostInput {
  name: string;
  organizer_name: string;
  start_date: string;
  end_date?: string | null;
  format: 'in_person' | 'online' | 'hybrid';
  description?: string | null;
  event_type?: string | null;
  venue_name?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  country?: string | null;
  online_url?: string | null;
  cover_url?: string | null;
  source_url?: string | null;
  ticket_url?: string | null;
}

/** What a listing link gave us. Dates are as the page wrote them (no time zone means the visitor's local time). */
export type RepostPreview = Partial<Omit<RepostInput, 'start_date' | 'end_date'>> & { start_date?: string; end_date?: string; source_url: string };

export async function createRepost(payload: RepostInput, accessToken: string): Promise<Event> {
  const res = await apiFetch<{ event: RawEvent }>('/api/reposts', json(payload), accessToken);
  return normalizeEvent(res.event);
}

export async function updateRepost(id: string, payload: Partial<RepostInput>, accessToken: string): Promise<Event> {
  const res = await apiFetch<{ event: RawEvent }>(`/api/reposts/${id}`, json(payload, 'PATCH'), accessToken);
  return normalizeEvent(res.event);
}

/**
 * A flyer photo for the share form: stored as the event's picture and, when flyer reading is set up on the server,
 * read for its details (`read` is false when nothing could be filled in).
 */
export function uploadRepostFlyer(dataUrl: string, accessToken: string, crop?: CropRect): Promise<{ preview: Partial<RepostPreview> & { cover_url: string }; read: boolean }> {
  return apiFetch('/api/reposts/flyer', json({ dataUrl, crop }), accessToken);
}

/** Takes a repost down (the member who shared it). Nothing was sold, so it is simply removed. */
export function removeRepost(id: string, accessToken: string): Promise<{ success: boolean; action: string }> {
  return apiFetch(`/api/events/${id}`, { method: 'DELETE' }, accessToken);
}

export async function previewRepostLink(url: string, accessToken: string): Promise<RepostPreview> {
  const res = await apiFetch<{ preview: RepostPreview }>('/api/reposts/preview', json({ url }), accessToken);
  return res.preview;
}

export function createTicketType(
  payload: { event_id: string; name: string; price_cents: number; quantity?: number },
  accessToken: string,
): Promise<TicketType> {
  return apiFetch('/api/ticket-types', json(payload), accessToken);
}

/** New backend only (PATCH /api/ticket-types/:id); the old Railway API has no update route. */
export function updateTicketType(
  id: string,
  payload: {
    name?: string;
    price_cents?: number;
    quantity?: number | null;
    sales_start?: string | null;
    sales_end?: string | null;
    sort_order?: number;
  },
  accessToken: string,
): Promise<TicketType> {
  return apiFetch(`/api/ticket-types/${id}`, json(payload, 'PATCH'), accessToken);
}

// ── Admin (role checked on the server) ───────────────────────
export function adminListVerifications(accessToken: string, status = 'pending'): Promise<{ verifications?: unknown[] }> {
  return apiFetch(`/api/admin/verifications?status=${status}`, {}, accessToken);
}

export function adminDecideVerification(id: string, approve: boolean, accessToken: string, reason?: string): Promise<unknown> {
  return apiFetch(
    `/api/admin/verifications/${id}/${approve ? 'approve' : 'reject'}`,
    json(approve ? {} : { reason }),
    accessToken,
  );
}

export function adminVerificationDocUrl(id: string, accessToken: string): Promise<{ url?: string }> {
  return apiFetch(`/api/admin/verifications/${id}/id-doc`, {}, accessToken);
}

export function adminDeletePost(postId: string, accessToken: string): Promise<unknown> {
  return apiFetch(`/api/admin/posts/${postId}`, { method: 'DELETE' }, accessToken);
}

const qs = (params: Record<string, string | number | undefined>) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

export interface AdminOverview {
  total_users: number;
  new_users_7d: number;
  published_events: number;
  total_events: number;
  total_revenue_cents: number;
  total_platform_fee_cents: number;
  total_tickets_sold: number;
  total_rsvps: number;
  open_reports: number;
  pending_verifications: number;
}

export function adminOverview(accessToken: string): Promise<AdminOverview> {
  return apiFetch('/api/admin/overview', {}, accessToken);
}

export function adminSignups(accessToken: string): Promise<{ data: { day: string; signups: number }[] }> {
  return apiFetch('/api/admin/signups', {}, accessToken);
}

export function adminRevenue(accessToken: string): Promise<{ data: { day: string; tickets_sold: number; revenue_cents: number; platform_fee_cents: number }[] }> {
  return apiFetch('/api/admin/revenue', {}, accessToken);
}

export interface AdminActivity {
  type: 'signup' | 'event' | 'ticket';
  time: string | null;
  text: string;
  sub?: string;
}

export function adminActivity(accessToken: string): Promise<{ activity: AdminActivity[] }> {
  return apiFetch('/api/admin/activity', {}, accessToken);
}

export type AdminRole = 'attendee' | 'host' | 'admin';

export interface AdminUser {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  city: string | null;
  created_at: string | null;
  avatar_url: string | null;
  avatar_color: string | null;
  stripe_account_id: string | null;
}

export function adminUsers(accessToken: string, opts: { q?: string; role?: string; offset?: number } = {}): Promise<{ users: AdminUser[] }> {
  return apiFetch(`/api/admin/users${qs({ q: opts.q, role: opts.role, offset: opts.offset, limit: 30 })}`, {}, accessToken);
}

export function adminSetRole(userId: string, role: AdminRole, accessToken: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/admin/users/${userId}/role`, json({ role }, 'PATCH'), accessToken);
}

export function adminDisconnectStripe(userId: string, accessToken: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/admin/connect-disconnect/${userId}`, { method: 'DELETE' }, accessToken);
}

export interface AdminEvent {
  id: string;
  name: string;
  status: string | null;
  start_date: string | null;
  city: string | null;
  state: string | null;
  is_paid: boolean | null;
  cover_url: string | null;
  created_at: string | null;
  host: { id: string; full_name: string | null; email: string | null } | null;
  tickets_sold: number;
  rsvps: number;
}

export function adminEvents(accessToken: string, opts: { q?: string; status?: string; offset?: number } = {}): Promise<{ events: AdminEvent[] }> {
  return apiFetch(`/api/admin/events${qs({ q: opts.q, status: opts.status, offset: opts.offset, limit: 30 })}`, {}, accessToken);
}

export function adminCancelEvent(eventId: string, accessToken: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/admin/events/${eventId}/cancel`, { method: 'PATCH' }, accessToken);
}

export function adminDeleteEvent(eventId: string, accessToken: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/admin/events/${eventId}`, { method: 'DELETE' }, accessToken);
}

export interface AdminPost {
  id: string;
  body?: string | null;
  content?: string | null;
  created_at: string | null;
  profiles?: { full_name?: string | null } | null;
}

export function adminPosts(accessToken: string, offset = 0): Promise<{ posts: AdminPost[] }> {
  return apiFetch(`/api/admin/posts${qs({ offset, limit: 50 })}`, {}, accessToken);
}

export interface PromoCode {
  id: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  max_uses: number | null;
  uses_count: number;
  active: boolean;
  expires_at: string | null;
  created_at: string | null;
}

export function adminPromoCodes(accessToken: string): Promise<{ codes: PromoCode[] }> {
  return apiFetch('/api/admin/listing-promo-codes', {}, accessToken);
}

export function adminCreatePromo(
  input: { code: string; discount_type: 'percent' | 'fixed'; discount_value: number; max_uses?: number | null; expires_at?: string | null },
  accessToken: string,
): Promise<{ code: PromoCode }> {
  return apiFetch('/api/admin/listing-promo-codes', json(input), accessToken);
}

export function adminSetPromoActive(id: string, active: boolean, accessToken: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/admin/listing-promo-codes/${id}`, json({ active }, 'PATCH'), accessToken);
}

export interface AdminPayout {
  id: string;
  user_id: string;
  amount_cents: number;
  status: string;
  error: string | null;
  stripe_payout_id: string | null;
  created_at: string;
  host: { id: string; full_name: string | null; email: string | null } | null;
}

export function adminPayouts(accessToken: string): Promise<{ payouts: AdminPayout[]; held_cents: number; due_cents: number }> {
  return apiFetch('/api/admin/payouts', {}, accessToken);
}
