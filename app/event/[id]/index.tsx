import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Animated, Linking, Platform, Pressable, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';
import { shareLink as shareUrlOnce } from '../../../lib/share';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { makeStyles, useTheme } from '../../../contexts/ThemeContext';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useGettingStarted } from '../../../contexts/GettingStartedContext';
import { ApiError, cancelEvent, cancelRsvp, getEvent, getEventAttendees, getForum, getWaitlist, joinWaitlist, leaveWaitlist, rsvpToEvent, type WaitlistStatus } from '../../../lib/api';
import { FeatureError, getOpenShifts } from '../../../lib/features';
import { eventFormatLabel, eventTiming, formatDateShort, formatTimeRange, pluralize } from '../../../lib/format';
import { editEventPath, eventShareUrl, isSoldOut, linkHost, locationLabel, priceLabel, repostLinks } from '../../../lib/eventHelpers';
import { confirmAction } from '../../../components/admin/confirm';
import { haptic } from '../../../lib/haptics';
import { addToCalendar } from '../../../lib/calendar';
import { openInMaps } from '../../../lib/maps';
import { logger } from '../../../lib/logger';
import type { Event, ForumMessage, PersonSummary, ServeShift } from '../../../lib/types';
import { useFriendsGoing } from '../../../hooks/useFriendsGoing';
import { useReport } from '../../../components/ReportSheet';
import { useShareCard } from '../../../components/ShareCard';
import { Avatar } from '../../../components/Avatar';
import {
  AppText,
  Badge,
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  Glass,
  IconButton,
  ListGroup,
  ListRow,
  Screen,
  SectionHeader,
  TimingBadge,
} from '../../../components/ui';
import { EventHero } from '../../../components/event/EventHero';
import { GalleryStrip } from '../../../components/event/GalleryStrip';
import {
  AboutSection,
  AttendeesSheet,
  EventDetailSkeleton,
  ForumPreview,
  InfoGrid,
  InfoTile,
  ServeCard,
  WhoGoingRow,
} from '../../../components/event/EventSections';
import { ACTION_BAR_HEIGHT, EventActionBar } from '../../../components/event/EventActionBar';
import { CheckoutSheet } from '../../../components/event/CheckoutSheet';
import { InviteSheet } from '../../../components/event/InviteSheet';
import { RsvpCelebration } from '../../../components/event/RsvpCelebration';
import { peekEvent } from '../../../lib/eventCache';
import { SeriesDates } from '../../../components/event/SeriesDates';
import { EventPolls } from '../../../components/event/EventPolls';
import { SongCard } from '../../../components/music/SongCard';
import { ChurchLinks } from '../../../components/event/ChurchLinks';
import { useAttendance } from '../../../components/event/useAttendance';
import { LIVE, useLive } from '../../../hooks/useLive';
import { clearEventReminders, setupEventReminders } from '../../../components/event/reminders';
import { LoadError } from '../../../components/LoadError';
import { loadFailure, type LoadFailure } from '../../../lib/loadFailure';

type LoadState = 'loading' | 'ready' | 'notFound' | 'error';
type SheetName = 'menu' | 'attendees' | 'checkout' | 'invite' | null;

const SHEET_SWAP_DELAY = 320;

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const heroHeight = Math.round(Math.min(height * 0.58, width));
  const { session, user } = useAuth();
  const token = session?.access_token;
  const { showToast } = useToast();
  const { refresh: refreshSetup } = useGettingStarted();
  const report = useReport();
  const shareCard = useShareCard();
  const attendance = useAttendance(id);
  const friendsMap = useFriendsGoing(id ? [id] : []);

  // Seen in a list already: show it at once, then refresh from the server (lib/eventCache.ts)
  const [event, setEvent] = useState<Event | null>(() => peekEvent(id));
  const [loadState, setLoadState] = useState<LoadState>(() => (peekEvent(id) ? 'ready' : 'loading'));
  const [loadFailed, setLoadFailed] = useState<LoadFailure>('server');
  const [refreshing, setRefreshing] = useState(false);
  const [people, setPeople] = useState<{ attendees: PersonSummary[]; total: number }>({ attendees: [], total: 0 });
  const [forum, setForum] = useState<ForumMessage[]>([]);
  const [forumLoading, setForumLoading] = useState(true);
  const [shifts, setShifts] = useState<ServeShift[]>([]);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [waitlist, setWaitlist] = useState<WaitlistStatus | null>(null);
  const [waitBusy, setWaitBusy] = useState(false);
  const [celebration, setCelebration] = useState({ play: 0, title: 'You’re going!' });
  const reminderPending = useRef(false);
  const scrollY = useRef(new Animated.Value(0)).current;

  const isHost = !!user && !!event && user.id === event.host_id;
  const canSeePrivate = isHost || attendance.attending;

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const ev = await getEvent(id, token);
      setEvent(ev);
      setLoadState('ready');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setLoadState('notFound');
      else {
        logger.warn('Event load failed', { error: String(err) });
        setLoadState(prev => (prev === 'ready' ? 'ready' : 'error'));
        setLoadFailed(loadFailure(err));
        showToast(err instanceof Error ? err.message : 'Could not load event', 'error');
      }
    }
  }, [id, token, showToast]);

  const loadPeople = useCallback(async () => {
    if (!id) return;
    try {
      setPeople(await getEventAttendees(id, token));
    } catch (err) {
      logger.info('Attendees hidden or unavailable', { error: String(err) });
    }
  }, [id, token]);

  const loadShifts = useCallback(async () => {
    if (!id) return;
    try {
      setShifts(await getOpenShifts({ eventId: id }));
    } catch (err) {
      if (!(err instanceof FeatureError && err.notSetUp)) logger.info('Serve shifts unavailable', { error: String(err) });
      setShifts([]);
    }
  }, [id]);

  useEffect(() => {
    load();
    loadPeople();
    loadShifts();
  }, [load, loadPeople, loadShifts]);

  const forumEnabled = !!event?.forum_enabled;
  useEffect(() => {
    if (!id || !forumEnabled || !canSeePrivate) return;
    let cancelled = false;
    setForumLoading(true);
    getForum(id, token)
      .then(msgs => {
        if (!cancelled) setForum(msgs);
      })
      .catch(err => logger.info('Forum preview unavailable', { error: String(err) }))
      .finally(() => {
        if (!cancelled) setForumLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, token, forumEnabled, canSeePrivate]);

  const fullNow = !!event && isSoldOut(event);
  useEffect(() => {
    if (!id || !token || !fullNow || attendance.attending) {
      setWaitlist(null);
      return;
    }
    let cancelled = false;
    getWaitlist(id, token)
      .then(w => {
        if (!cancelled) setWaitlist(w);
      })
      .catch(err => logger.info('Waitlist unavailable', { error: String(err) }));
    return () => {
      cancelled = true;
    };
  }, [id, token, fullNow, attendance.attending]);

  const joinLine = async () => {
    const tk = requireAuth();
    if (!tk || !event || waitBusy) return;
    setWaitBusy(true);
    try {
      const w = await joinWaitlist(event.id, tk);
      setWaitlist(w);
      haptic.success();
      showToast(
        event.is_paid ? 'You’re on the waitlist. We’ll tell you if a ticket opens up.' : 'You’re on the waitlist. If a spot opens, we’ll RSVP you automatically.',
        'success',
      );
    } catch (err) {
      showToast(err instanceof ApiError && err.status === 404 ? 'Waitlists aren’t available yet' : err instanceof Error ? err.message : 'Could not join the waitlist', 'error');
      if (err instanceof ApiError && err.status === 400) load();
    } finally {
      setWaitBusy(false);
    }
  };

  /** Alert.alert shows nothing in a browser, so the website asks with the browser's own confirm. */
  const confirmDestructive = (title: string, body: string, keep: string, go: string, onConfirm: () => void) => {
    if (Platform.OS === 'web') {
      confirmAction(title, body, go).then(ok => {
        if (ok) onConfirm();
      });
      return;
    }
    Alert.alert(title, body, [
      { text: keep, style: 'cancel' },
      { text: go, style: 'destructive', onPress: onConfirm },
    ]);
  };

  /** Host of a repeating event: cancel just this date, or this one and every later date (and stop repeating). */
  const confirmCancelDates = (scope?: 'following') => {
    const tk = requireAuth();
    if (!tk || !event) return;
    const following = scope === 'following';
    confirmDestructive(
      following ? 'Cancel this and later dates?' : 'Cancel this date?',
      following
        ? 'This date and every one after it will show as cancelled, and no new dates will be added. Earlier dates stay.'
        : 'Only this date is cancelled; the other dates stay on.',
      'Keep',
      following ? 'Cancel dates' : 'Cancel date',
      async () => {
        try {
          const res = await cancelEvent(event.id, tk, scope);
          haptic.success();
          showToast(following ? `Cancelled ${pluralize(res.dates ?? 1, 'date')}` : 'Date cancelled', 'info');
          load();
        } catch (err) {
          haptic.error();
          showToast(err instanceof Error ? err.message : 'Could not cancel', 'error');
        }
      },
    );
  };

  const confirmLeaveLine = () => {
    const tk = requireAuth();
    if (!tk || !event) return;
    confirmDestructive('Leave the waitlist?', 'If you join again later, you’ll go to the back of the line.', 'Stay in line', 'Leave', async () => {
      try {
        await leaveWaitlist(event.id, tk);
        setWaitlist(w => (w ? { ...w, joined: false, status: null, position: null } : w));
        showToast('You left the waitlist', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not leave the waitlist', 'error');
      }
    });
  };

  const taps = useRef(0);
  const sheetOpen = useRef(false);
  useEffect(() => {
    sheetOpen.current = sheet !== null;
  }, [sheet]);
  // Live: who's going, spots and tickets left, and any change the host makes
  useLive(async () => {
    if (!id || loadState !== 'ready' || rsvpBusy || sheet) return;
    const before = taps.current;
    const [ev, ppl, sh] = await Promise.allSettled([getEvent(id, token), getEventAttendees(id, token), getOpenShifts({ eventId: id })]);
    // RSVP'd or bought meanwhile (this answer may predate it), or a sheet such as checkout is open: leave it alone
    if (taps.current !== before || sheetOpen.current) return;
    if (ev.status === 'fulfilled') setEvent(ev.value);
    if (ppl.status === 'fulfilled') setPeople(ppl.value);
    if (sh.status === 'fulfilled') setShifts(sh.value);
  }, LIVE.fast);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), loadPeople(), loadShifts(), attendance.refresh()]);
    setRefreshing(false);
  };

  const requireAuth = (): string | null => {
    if (!token) {
      router.push('/auth');
      return null;
    }
    return token;
  };

  const celebrate = (title: string) => {
    reminderPending.current = true;
    setCelebration(c => ({ play: c.play + 1, title }));
  };

  const onCelebrationDone = useCallback(() => {
    if (!reminderPending.current || !event) return;
    reminderPending.current = false;
    setupEventReminders(event, msg => showToast(msg, 'info'));
  }, [event, showToast]);

  const rsvp = async () => {
    const tk = requireAuth();
    if (!tk || !event || rsvpBusy) return;
    taps.current += 1;
    setRsvpBusy(true);
    try {
      const res = await rsvpToEvent(event.id, tk);
      attendance.setRsvp(true);
      attendance.setPassId(res.rsvp?.code ? res.rsvp.id : null);
      setEvent(e => (e ? { ...e, going_count: e.going_count + 1 } : e));
      celebrate('You’re going!');
      loadPeople();
      refreshSetup();
    } catch (err) {
      haptic.error();
      showToast(err instanceof Error ? err.message : 'Could not RSVP', 'error');
    } finally {
      setRsvpBusy(false);
    }
  };

  const confirmCancel = () => {
    const tk = requireAuth();
    if (!tk || !event) return;
    const repost = !!event.is_repost;
    confirmDestructive(
      repost ? 'Not going any more?' : 'Cancel your RSVP?',
      repost ? 'You can mark yourself as going again any time.' : 'You can RSVP again any time while spots are open.',
      repost ? 'Still going' : 'Keep RSVP',
      repost ? 'Not going' : 'Cancel RSVP',
      async () => {
        taps.current += 1;
        setRsvpBusy(true);
        try {
          await cancelRsvp(event.id, tk);
          attendance.setRsvp(false);
          attendance.setPassId(null);
          setEvent(e => (e ? { ...e, going_count: Math.max(0, e.going_count - 1) } : e));
          await clearEventReminders(event.id);
          haptic.light();
          showToast(repost ? 'Marked as not going' : 'RSVP cancelled', 'info');
          loadPeople();
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Could not cancel', 'error');
        } finally {
          setRsvpBusy(false);
        }
      },
    );
  };

  const onPurchased = (_code: string | undefined, qty: number) => {
    taps.current += 1;
    setEvent(e => (e ? { ...e, going_count: e.going_count + qty } : e));
    attendance.refresh();
    celebrate('Ticket purchased');
    refreshSetup();
  };

  const afterMenu = (fn: () => void) => {
    setSheet(null);
    setTimeout(fn, SHEET_SWAP_DELAY);
  };

  if (loadState === 'loading' && !event) {
    return (
      <View style={[s.root]}>
        <EventDetailSkeleton heroHeight={heroHeight} />
        <View style={[s.floatRow, { top: insets.top + 6 }]}>
          <IconButton icon="chevron-back" label="Back" tone="glass" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
        </View>
      </View>
    );
  }

  if (!event) {
    const notFound = loadState === 'notFound';
    if (!notFound && loadState === 'error') {
      return (
        <Screen back>
          <LoadError
            failure={loadFailed}
            what="this event"
            art="calendar"
            onRetry={() => {
              setLoadState('loading');
              load();
            }}
          />
        </Screen>
      );
    }
    return (
      <Screen back>
        <EmptyState
          art={notFound ? 'calendar' : 'offline'}
          title={notFound ? 'Event not found' : 'Couldn’t load this event'}
          body={notFound ? 'It may have been removed or the link is wrong.' : 'Check your connection and try again.'}
          actionLabel={notFound ? 'Explore events' : 'Try again'}
          onAction={
            notFound
              ? () => router.replace('/(tabs)/explore')
              : () => {
                  setLoadState('loading');
                  load();
                }
          }
        />
      </Screen>
    );
  }

  const url = eventShareUrl(event.id, event.name);
  const timing = eventTiming(event.start_date, event.end_date);
  const ended = timing.kind === 'past';
  const cancelled = event.status === 'cancelled';
  const published = event.status === 'published';
  const soldOut = isSoldOut(event);
  const myTickets = attendance.tickets;
  const ticketQty = myTickets.reduce((n, tk) => n + tk.quantity, 0);
  const friends = friendsMap[event.id];
  const showBar = !cancelled && (published || isHost);
  const hostVerified = event.host_role === 'verified' || event.host_role === 'admin';
  // Shared from another platform: the "host" is the member who shared it; tickets and sign-ups stay on the original
  const repost = !!event.is_repost;
  const links = repostLinks(event);
  const openLink = (link: string) => Linking.openURL(link).catch(() => showToast('Could not open link', 'error'));
  const place = [event.address, event.city, event.state].filter(Boolean).join(', ');

  const mapPlace = { parts: [event.venue_name, event.address, event.city, event.state, event.zip], lat: event.lat, lng: event.lng };
  const openMaps = (directions = false) => {
    openInMaps(mapPlace, { directions }).catch(() => showToast('Could not open maps', 'error'));
  };

  const saveToCalendar = async () => {
    if (!event.start_date) return;
    try {
      const result = await addToCalendar({
        title: event.name,
        start: event.start_date,
        end: event.end_date,
        location: event.format === 'online' ? event.online_url : [event.venue_name, place].filter(Boolean).join(', '),
        notes: event.description,
        url,
      });
      if (result === 'saved') {
        haptic.success();
        showToast('Added to your calendar', 'success');
      }
    } catch {
      showToast('Could not open your calendar', 'error');
    }
  };

  const openJoinLink = () => {
    if (!event.online_url) return;
    Linking.openURL(event.online_url).catch(() => showToast('Could not open link', 'error'));
  };

  const shareLink = async () => {
    try {
      await shareUrlOnce(event.name, url);
    } catch (err) {
      logger.warn('Share failed', { error: String(err) });
    }
  };

  const topBarOpacity = scrollY.interpolate({ inputRange: [heroHeight - 170, heroHeight - 100], outputRange: [0, 1], extrapolate: 'clamp' });
  const online = event.format === 'online';
  const hybrid = event.format === 'hybrid';
  const placeSub = online
    ? canSeePrivate
      ? event.online_url
        ? 'Tap to join'
        : 'The host will share how to join'
      : 'Join details shared with guests'
    : [place, hybrid ? 'Also streaming online' : null].filter(Boolean).join(' · ') || eventFormatLabel(event.format);
  const canOpenPlace = online ? canSeePrivate && !!event.online_url : !!(event.venue_name || event.address || event.city || typeof event.lat === 'number');

  const onLine = !!waitlist?.joined;
  const waitlistButton = onLine ? (
    <Button title="On the waitlist" icon="hourglass-outline" variant="secondary" onPress={confirmLeaveLine} accessibilityHint="Opens a prompt to leave the waitlist" />
  ) : (
    <Button title="Join waitlist" icon="hourglass-outline" onPress={joinLine} loading={waitBusy} />
  );

  const renderActions = () => {
    const invite =
      token && published && !ended ? <IconButton icon="person-add-outline" label="Invite friends" onPress={() => setSheet('invite')} size={44} /> : null;
    if (repost) {
      if (ended) return <Button title="Event ended" variant="secondary" disabled />;
      return (
        <>
          {invite}
          {attendance.rsvp ? (
            <Button title="Going" icon="checkmark-circle" variant="secondary" onPress={confirmCancel} loading={rsvpBusy} accessibilityHint="Opens a prompt to mark yourself as not going" />
          ) : (
            <Button title="I’m going" icon="checkmark" onPress={rsvp} loading={rsvpBusy} haptics={false} />
          )}
        </>
      );
    }
    if (isHost) {
      return (
        <>
          {invite}
          <Button title="Manage" variant="secondary" size="md" onPress={() => router.push(`/event/create?id=${event.id}`)} />
          <Button title="Sales" icon="stats-chart" size="md" onPress={() => router.push(`/event/${event.id}/sales`)} />
        </>
      );
    }
    if (ended) return <Button title="Event ended" variant="secondary" disabled />;
    if (!event.is_paid) {
      if (attendance.rsvp) {
        const passId = attendance.passId;
        return (
          <>
            {invite}
            <Button
              title="Going"
              icon="checkmark-circle"
              variant="secondary"
              size={passId ? 'md' : undefined}
              onPress={confirmCancel}
              loading={rsvpBusy}
              accessibilityHint="Opens a prompt to cancel your RSVP"
            />
            {passId ? <Button title="Pass" icon="qr-code-outline" size="md" onPress={() => router.push(`/ticket/${passId}?rsvp=1`)} accessibilityHint="Opens your RSVP QR code for check-in" /> : null}
          </>
        );
      }
      if (soldOut) return waitlistButton;
      return (
        <>
          {invite}
          <Button title="RSVP" icon="checkmark" onPress={rsvp} loading={rsvpBusy} haptics={false} />
        </>
      );
    }
    if (myTickets.length > 0) {
      return (
        <>
          {invite}
          <Button title="View ticket" icon="qr-code-outline" onPress={() => router.push(`/ticket/${myTickets[0].id}`)} />
        </>
      );
    }
    if (soldOut) return waitlistButton;
    return (
      <>
        {invite}
        <Button
          title="Get tickets"
          icon="ticket-outline"
          onPress={() => {
            if (requireAuth()) setSheet('checkout');
          }}
        />
      </>
    );
  };

  const barTitle = repost
    ? attendance.rsvp
      ? 'You’re going'
      : event.going_count > 0
        ? `${pluralize(event.going_count, 'person', 'people')} going`
        : 'Going?'
    : isHost
    ? 'Your event'
    : soldOut && !attendance.attending && !ended
      ? event.is_paid
        ? 'Sold out'
        : 'Full'
    : event.is_paid && myTickets.length > 0
      ? 'You’re going'
      : !event.is_paid && attendance.rsvp
        ? 'You’re going'
        : priceLabel(event);
  const barCaption = repost
    ? attendance.rsvp
      ? 'Saved to your Tickets'
      : links.tickets
        ? `Details on ${linkHost(links.tickets)}`
        : 'Shared by a member'
    : isHost
    ? `${pluralize(event.going_count, 'guest')}${event.status !== 'published' ? ` · ${event.status}` : ''}`
    : soldOut && !attendance.attending && !ended
      ? onLine && waitlist?.position
        ? `You’re #${waitlist.position} in line`
        : waitlist && waitlist.waiting > 0
          ? `${pluralize(waitlist.waiting, 'person', 'people')} waiting`
          : 'Join the waitlist for a spot'
    : event.is_paid && myTickets.length > 0
      ? pluralize(ticketQty, 'ticket')
      : !event.is_paid && attendance.rsvp
        ? 'Saved to your Tickets'
        : event.is_paid
          ? 'plus service fee'
          : 'Free RSVP';

  return (
    <View style={s.root}>
      <Animated.ScrollView
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        contentContainerStyle={{ paddingBottom: (showBar ? ACTION_BAR_HEIGHT : 0) + insets.bottom + t.space.xl }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.c.gold} progressViewOffset={insets.top + 40} />}
      >
        <EventHero event={event} height={heroHeight} scrollY={scrollY} />

        <View style={s.titleBlock}>
          {cancelled ? (
            <View style={[s.banner, { backgroundColor: t.c.dangerDim, borderColor: t.c.danger }]} accessibilityRole="alert">
              <Ionicons name="close-circle" size={18} color={t.c.danger} />
              <AppText variant="callout" tone="danger" style={{ flex: 1 }}>
                This event has been cancelled.{event.is_paid ? ' Ticket holders are refunded automatically.' : ''}
              </AppText>
            </View>
          ) : !published && isHost ? (
            <View style={[s.banner, { backgroundColor: t.c.goldDim, borderColor: t.c.goldHairline }]}>
              <Ionicons name="eye-off-outline" size={18} color={t.c.goldText} />
              <AppText variant="callout" tone="gold" style={{ flex: 1 }}>
                {event.status === 'draft' ? 'Draft — only you can see this event.' : `This event is ${event.status}.`}
              </AppText>
            </View>
          ) : null}
          <View style={s.overlineRow}>
            <AppText variant="overline" tone="gold">
              {event.event_type ?? 'Gathering'}
            </AppText>
            {event.age_group && !repost ? (
              <AppText variant="overline" tone="faint">
                · {event.age_group}
              </AppText>
            ) : null}
            {repost ? <Badge label="Repost" tone="neutral" style={{ marginLeft: 4 }} /> : null}
          </View>
          <AppText variant="title1" style={{ marginTop: t.space.xxs }}>
            {event.name}
          </AppText>
          {!cancelled ? <TimingBadge start={event.start_date} end={event.end_date} style={{ marginTop: t.space.xs }} /> : null}
          <Pressable
            onPress={() => router.push(`/user/${event.host_id}`)}
            accessibilityRole="button"
            accessibilityLabel={`${repost ? 'Shared' : 'Hosted'} by ${event.host_name ?? (repost ? 'a member' : 'host')}${hostVerified && !repost ? ', verified host' : ''}. View profile`}
            style={({ pressed }) => [s.hostRow, { opacity: pressed ? 0.7 : 1 }]}
          >
            <Avatar uri={event.host_avatar_url} name={event.host_name} color={event.host_avatar_color} size={36} />
            <AppText variant="callout" tone="muted" style={{ flexShrink: 1 }} numberOfLines={1}>
              {repost ? 'Shared by' : 'Hosted by'}{' '}
              <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
                {event.host_name ?? (repost ? 'a member' : 'a Christ Link host')}
              </AppText>
            </AppText>
            {hostVerified && !repost ? <Ionicons name="checkmark-circle" size={16} color={t.c.goldText} accessibilityLabel="Verified" /> : null}
            <Ionicons name="chevron-forward" size={16} color={t.c.textFaint} />
          </Pressable>
          {repost && event.organizer_name ? (
            <AppText variant="callout" tone="muted" style={{ marginTop: t.space.xs }}>
              Hosted by{' '}
              <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
                {event.organizer_name}
              </AppText>
            </AppText>
          ) : null}
          {attendance.attending && !isHost && !ended && !cancelled && event.start_date ? (
            <View style={s.planRow}>
              <Chip label="Add to calendar" icon="calendar-outline" onPress={saveToCalendar} />
              {!online && canOpenPlace ? <Chip label="Directions" icon="navigate-outline" onPress={() => openMaps(true)} /> : null}
            </View>
          ) : null}
        </View>

        <InfoGrid>
          <InfoTile icon="calendar-outline" label="Date" value={formatDateShort(event.start_date)} sub={formatTimeRange(event.start_date, event.end_date) || 'Time TBA'} />
          <InfoTile
            icon={online ? 'videocam-outline' : 'location-outline'}
            label="Place"
            value={online ? 'Online' : locationLabel({ ...event, format: 'in_person' })}
            sub={placeSub}
            subTone={online && canSeePrivate && event.online_url ? 'gold' : 'muted'}
            onPress={canOpenPlace ? (online ? openJoinLink : () => openMaps()) : undefined}
            hint={online ? 'Opens the join link' : 'Opens maps'}
          />
          {repost ? (
            <InfoTile
              icon="pricetag-outline"
              label="Tickets"
              value={links.tickets ? 'Original listing' : 'Ask the host'}
              sub={links.tickets ? linkHost(links.tickets) : 'No link was shared'}
              subTone={links.tickets ? 'gold' : 'muted'}
              onPress={links.tickets ? () => openLink(links.tickets as string) : undefined}
              hint="Opens the organizer’s page"
            />
          ) : (
            <InfoTile
              icon="pricetag-outline"
              label="Price"
              value={priceLabel(event)}
              sub={event.is_paid ? (soldOut ? 'Sold out' : '+ 7% service fee') : 'No ticket needed'}
              subTone={soldOut ? 'gold' : 'muted'}
            />
          )}
          <InfoTile
            icon="people-outline"
            label="Going"
            value={String(event.going_count)}
            sub={event.max_capacity ? `of ${event.max_capacity} spots` : event.going_count === 1 ? 'person' : 'people'}
          />
        </InfoGrid>

        {event.song ? (
          <View style={s.section}>
            <SongCard song={event.song} playKey={`event:${event.id}`} />
          </View>
        ) : null}

        {!repost ? (
          <View style={s.section}>
            <EventPolls eventId={event.id} isHost={isHost} token={token} requireAuth={requireAuth} />
          </View>
        ) : null}

        {isHost && !repost && event.status !== 'draft' ? (
          <View style={s.section}>
            <ChurchLinks eventId={event.id} repeating={!!event.series_id} />
          </View>
        ) : null}

        {event.series ? (
          <View style={s.section}>
            <SeriesDates event={event} onOpen={id => router.replace(`/event/${id}`)} />
          </View>
        ) : null}

        {repost ? (
          <View style={s.section}>
            <Card style={{ gap: t.space.sm }}>
              <AppText variant="callout" tone="muted">
                {event.host_name ?? 'A member'} shared this event from another site. It’s run by {event.organizer_name ?? 'its organizer'}, not by Christ Link Social.
                {links.tickets ? ' Tickets and official sign-ups are on the organizer’s page.' : ''}
              </AppText>
              {links.tickets ? <Button title={links.original ? 'Tickets or RSVP' : 'Open the original listing'} onPress={() => openLink(links.tickets as string)} fullWidth /> : null}
              {links.original ? <Button title="Original post" variant="secondary" onPress={() => openLink(links.original as string)} fullWidth /> : null}
            </Card>
          </View>
        ) : null}

        {online || hybrid ? (
          canSeePrivate && event.online_url ? (
            <Pressable onPress={openJoinLink} accessibilityRole="link" accessibilityLabel="Open join link" style={s.joinLink}>
              <Ionicons name="link-outline" size={16} color={t.c.goldText} />
              <AppText variant="callout" tone="gold" numberOfLines={1} style={{ flex: 1 }}>
                {event.online_url}
              </AppText>
            </Pressable>
          ) : null
        ) : null}

        <View style={s.section}>
          <WhoGoingRow
            attendees={people.attendees}
            total={people.total}
            friends={friends}
            goingCount={event.going_count}
            onPress={() => setSheet('attendees')}
          />
        </View>

        {event.gallery_urls && event.gallery_urls.length > 0 ? (
          <View style={s.section}>
            <SectionHeader title="Gallery" />
            <GalleryStrip urls={event.gallery_urls} />
          </View>
        ) : null}

        {event.description ? (
          <View style={s.section}>
            <SectionHeader title="About" />
            <AboutSection text={event.description} />
          </View>
        ) : null}

        {event.forum_enabled && !cancelled ? (
          <View style={s.section}>
            <SectionHeader title="Discussion" actionLabel={canSeePrivate ? 'Open' : undefined} onAction={() => router.push(`/event/${event.id}/forum`)} />
            <ForumPreview messages={forum} loading={forumLoading} canJoin={canSeePrivate} onOpen={() => router.push(`/event/${event.id}/forum`)} />
          </View>
        ) : null}

        {shifts.length > 0 && !cancelled && !ended ? (
          <View style={s.section}>
            <ServeCard shifts={shifts} onPress={() => router.push('/explore?tab=serve')} />
          </View>
        ) : null}
      </Animated.ScrollView>

      <Animated.View style={[s.topBar, { opacity: topBarOpacity }]} pointerEvents="none">
        <Glass intensity={70} style={[s.topBarInner, { paddingTop: insets.top, height: insets.top + 52, borderBottomColor: t.c.border }]}>
          <AppText variant="headline" numberOfLines={1} align="center" style={{ fontFamily: t.fonts.display, fontSize: 18 }}>
            {event.name}
          </AppText>
        </Glass>
      </Animated.View>

      <View style={[s.floatRow, { top: insets.top + 6 }]} pointerEvents="box-none">
        <IconButton icon="chevron-back" label="Back" tone="glass" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
        <View style={{ flexDirection: 'row', gap: t.space.xs }}>
          <IconButton icon="share-outline" label="Share event" tone="glass" onPress={shareLink} />
          <IconButton icon="ellipsis-horizontal" label="More options" tone="glass" onPress={() => setSheet('menu')} />
        </View>
      </View>

      {showBar ? (
        <EventActionBar title={barTitle} caption={barCaption} captionTone={barTitle === 'You’re going' ? 'gold' : 'muted'}>
          {renderActions()}
        </EventActionBar>
      ) : null}

      <BottomSheet visible={sheet === 'menu'} onClose={() => setSheet(null)} title="Event options">
        <ListGroup>
          {repost && isHost ? (
            <ListRow icon="create-outline" title="Edit or take down" subtitle="You shared this event" onPress={() => afterMenu(() => router.push(editEventPath(event) as never))} />
          ) : null}
          {!ended && !cancelled && event.start_date ? (
            <ListRow icon="calendar-outline" title="Add to calendar" onPress={() => afterMenu(saveToCalendar)} />
          ) : null}
          {isHost && event.series_id && published && !ended ? (
            <>
              <ListRow icon="close-circle-outline" title="Cancel this date" subtitle="The other dates stay on" destructive onPress={() => afterMenu(() => confirmCancelDates())} />
              {event.series && !event.series.ended ? (
                <ListRow
                  icon="stop-circle-outline"
                  title="Cancel this and later dates"
                  subtitle="Stops it repeating"
                  destructive
                  onPress={() => afterMenu(() => confirmCancelDates('following'))}
                />
              ) : null}
            </>
          ) : null}
          <ListRow icon="share-outline" title="Share link" onPress={() => afterMenu(shareLink)} />
          <ListRow
            icon="image-outline"
            title="Share card"
            subtitle="Sized for Instagram Stories"
            onPress={() =>
              afterMenu(() =>
                shareCard.open({ kind: 'event', name: event.name, start: event.start_date, place: locationLabel(event), coverUrl: event.cover_url, url }),
              )
            }
          />
          <ListRow
            icon="copy-outline"
            title="Copy link"
            onPress={async () => {
              setSheet(null);
              await Clipboard.setStringAsync(url);
              haptic.success();
              showToast('Link copied', 'success');
            }}
            last={isHost && !(event.is_paid && myTickets.length > 0)}
          />
          {event.is_paid && myTickets.length > 0 && published && !ended ? (
            <ListRow icon="add-circle-outline" title="Buy more tickets" onPress={() => afterMenu(() => setSheet('checkout'))} last={isHost} />
          ) : null}
          {!isHost ? (
            <ListRow
              icon="flag-outline"
              title="Report event"
              destructive
              last
              onPress={() => afterMenu(() => report.open({ type: 'event', id: event.id, authorId: event.host_id, authorName: event.host_name }))}
            />
          ) : null}
        </ListGroup>
      </BottomSheet>

      <AttendeesSheet visible={sheet === 'attendees'} onClose={() => setSheet(null)} attendees={people.attendees} total={Math.max(people.total, event.going_count)} />
      {event.is_paid ? <CheckoutSheet visible={sheet === 'checkout'} onClose={() => setSheet(null)} event={event} onPurchased={onPurchased} /> : null}
      {token ? <InviteSheet visible={sheet === 'invite'} onClose={() => setSheet(null)} eventId={event.id} eventName={event.name} /> : null}
      {report.sheet}
      {shareCard.sheet}

      <RsvpCelebration
        play={celebration.play}
        title={celebration.title}
        eventName={event.name}
        start={event.start_date}
        onDone={onCelebrationDone}
      />
    </View>
  );
}

const useStyles = makeStyles(t => ({
  root: { flex: 1, backgroundColor: t.c.bg },
  titleBlock: { paddingHorizontal: t.space.md, marginTop: -t.space.xxl, marginBottom: t.space.lg },
  overlineRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.xxs },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.xs,
    padding: t.space.sm,
    borderRadius: t.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: t.space.md,
  },
  planRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs, marginTop: t.space.sm },
  hostRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs, marginTop: t.space.md, minHeight: 44, alignSelf: 'flex-start' },
  section: { marginTop: t.space.lg },
  joinLink: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs, marginHorizontal: t.space.md, marginTop: t.space.sm, minHeight: 44 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0 },
  topBarInner: { paddingHorizontal: 112, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  floatRow: { position: 'absolute', left: t.space.md, right: t.space.md, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
}));
