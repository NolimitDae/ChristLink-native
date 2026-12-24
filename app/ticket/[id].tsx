import React, { useCallback, useEffect, useState } from 'react';
import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform, ScrollView, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import QRCode from 'react-native-qrcode-svg';
import { makeStyles, useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  ApiError,
  getGoogleWalletLink,
  getMyRsvps,
  getMyTickets,
  getRsvpGoogleWalletLink,
  getRsvpWalletLink,
  getWalletLink,
  requestRefund,
} from '../../lib/api';
import { LIVE, useLive } from '../../hooks/useLive';
import { storage } from '../../lib/storage';
import { logger } from '../../lib/logger';
import { buildRsvpQr, buildTicketQr, ticketShortCode } from '../../lib/qr';
import { formatCents } from '../../lib/fees';
import { formatDateLong, formatTimeRange } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { addToCalendar } from '../../lib/calendar';
import { openInMaps } from '../../lib/maps';
import { eventShareUrl } from '../../lib/eventHelpers';
import { shadow } from '../../lib/theme';
import type { RSVP, Ticket } from '../../lib/types';
import { AppText, Badge, BottomSheet, Button, EmptyState, Field, IconButton, Skeleton, SkeletonGroup, TicketPerforation } from '../../components/ui';
import { MONO_FONT } from '../../components/tickets/WalletTicketCard';
import { useAppConfig, walletAvailable } from '../../lib/appConfig';

const QR_SIZE = 240;
const QR_WHITE = '#FFFFFF';
const QR_INK = '#0E0C0A';

function statusBadge(ticket: Ticket): { label: string; tone: 'gold' | 'success' | 'danger' | 'neutral' } {
  if (ticket.checked_in) return { label: 'Checked in', tone: 'success' };
  if (ticket.status === 'refunded') return { label: 'Refunded', tone: 'danger' };
  if (ticket.status === 'cancelled') return { label: 'Cancelled', tone: 'danger' };
  if (ticket.status === 'confirmed') return { label: 'Confirmed', tone: 'gold' };
  return { label: ticket.status, tone: 'neutral' };
}

/** RSVP passes (free events) reuse this screen: same QR card, no price, wallet or refund. */
function rsvpAsTicket(r: RSVP): Ticket {
  return {
    id: r.id,
    event_id: r.event_id,
    user_id: r.user_id,
    quantity: 1,
    unit_price_cents: 0,
    total_charged_cents: 0,
    status: r.status === 'confirmed' ? 'confirmed' : 'cancelled',
    code: r.code,
    checked_in: !!r.checked_in_at,
    created_at: r.created_at,
    event_name: r.event_name,
    event_start_date: r.event_start_date,
    event_end_date: r.event_end_date,
    event_city: r.event_city,
    event_venue_name: r.event_venue_name,
    event_cover_url: r.event_cover_url,
    ticket_type_name: 'RSVP',
  };
}

function useFullBrightness() {
  useFocusEffect(
    useCallback(() => {
      let active = true;
      let previous: number | null = null;
      const raised = (async () => {
        try {
          const current = await Brightness.getBrightnessAsync();
          if (!active) return;
          previous = current;
          await Brightness.setBrightnessAsync(1);
        } catch (err) {
          logger.info('Brightness unavailable', { error: String(err) });
        }
      })();
      return () => {
        active = false;
        // Restore only after the raise settles, or a late setBrightnessAsync(1) would win.
        raised.then(() => {
          if (previous !== null) Brightness.setBrightnessAsync(previous).catch(() => undefined);
        });
      };
    }, []),
  );
}

export default function TicketScreen() {
  const { id, rsvp } = useLocalSearchParams<{ id: string; rsvp?: string }>();
  const isRsvp = rsvp === '1';
  const noun = isRsvp ? 'RSVP' : 'ticket';
  const t = useTheme();
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const token = session?.access_token;
  const { showToast } = useToast();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [refundOpen, setRefundOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  useFullBrightness();
  // Door lines are slow; don't let the screen lock while the QR is up.
  useKeepAwake();

  const fetchTicket = useCallback(async (): Promise<Ticket | undefined> => {
    if (!token) return undefined;
    if (isRsvp) {
      const { rsvps } = await getMyRsvps(token);
      storage.setCachedRsvps(rsvps);
      const r = rsvps.find(x => x.id === id);
      return r ? rsvpAsTicket(r) : undefined;
    }
    const { tickets } = await getMyTickets(token);
    storage.setCachedTickets(tickets);
    return tickets.find(x => x.id === id);
  }, [id, token, isRsvp]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cached = isRsvp
        ? (await storage.getCachedRsvps()).filter(x => x.id === id).map(rsvpAsTicket)[0]
        : (await storage.getCachedTickets()).find(x => x.id === id);
      if (cached && !cancelled) {
        setTicket(cached);
        setLoading(false);
      }
      if (!token) {
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const fresh = await fetchTicket();
        if (!cancelled && fresh) setTicket(fresh);
      } catch (err) {
        logger.warn('Ticket refresh failed; using saved copy', { error: String(err) });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, token, isRsvp, fetchTicket]);

  // Live: turns to "Checked in" soon after the door scans it
  useLive(
    async () => {
      const fresh = await fetchTicket();
      if (fresh) setTicket(fresh);
    },
    LIVE.fast,
    !!token && !!ticket && !refundOpen && !refundBusy,
  );

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/tickets'));

  const [walletBusy, setWalletBusy] = useState(false);
  const walletOn = walletAvailable(useAppConfig());
  const addToWallet = async () => {
    if (!ticket || !token || walletBusy) return;
    setWalletBusy(true);
    try {
      // Signed short-lived URL: the browser hands the .pkpass to Wallet without needing our bearer token.
      const ios = Platform.OS === 'ios';
      const { url } = await (isRsvp
        ? ios
          ? getRsvpWalletLink(ticket.id, token)
          : getRsvpGoogleWalletLink(ticket.id, token)
        : ios
          ? getWalletLink(ticket.id, token)
          : getGoogleWalletLink(ticket.id, token));
      if (ios) {
        // In-app browser: iOS shows its "Add to Apple Wallet" card over Christ Link, and Done brings you back
        await WebBrowser.openBrowserAsync(url, { controlsColor: t.c.gold, dismissButtonStyle: 'done' });
      } else {
        await Linking.openURL(url);
      }
    } catch (err) {
      const name = Platform.OS === 'ios' ? 'Apple Wallet' : 'Google Wallet';
      showToast(
        err instanceof ApiError && (err.status === 503 || err.status === 404) && /not configured|Cannot GET/.test(err.message)
          ? `${name} passes are coming soon — your QR code works at the door`
          : err instanceof Error
            ? err.message
            : `Could not open ${name}`,
        'error',
      );
    } finally {
      setWalletBusy(false);
    }
  };

  const submitRefund = async () => {
    if (!ticket || !token || refundBusy) return;
    setRefundBusy(true);
    try {
      await requestRefund(ticket.id, reason.trim(), token);
      haptic.success();
      showToast('Refund request sent to the host', 'success');
      setRefundOpen(false);
      setReason('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not request a refund', 'error');
    } finally {
      setRefundBusy(false);
    }
  };

  const header = (
    <View style={[s.header, { paddingTop: insets.top + t.space.xs }]}>
      <IconButton icon="chevron-down" label="Close" onPress={close} />
      <AppText variant="headline" style={{ flex: 1 }} align="center">
        {isRsvp ? 'Your RSVP' : 'Your ticket'}
      </AppText>
      <View style={{ width: 40 }} />
    </View>
  );

  if (loading && !ticket) {
    return (
      <View style={s.root}>
        {header}
        <SkeletonGroup label={`Loading ${noun}`}>
          <View style={{ padding: t.space.md, alignItems: 'center', gap: t.space.sm }}>
            <Skeleton width="70%" height={28} />
            <Skeleton width="50%" height={14} />
            <Skeleton width={QR_SIZE + 32} height={QR_SIZE + 32} radius={t.radius.lg} style={{ marginTop: t.space.md }} />
            <Skeleton width={160} height={24} />
          </View>
        </SkeletonGroup>
      </View>
    );
  }

  if (!ticket) {
    return (
      <View style={s.root}>
        {header}
        <EmptyState
          art="ticket"
          title={token ? (isRsvp ? 'RSVP not found' : 'Ticket not found') : `Sign in to see this ${noun}`}
          body={
            token
              ? isRsvp
                ? 'It may have been cancelled, or it belongs to another account.'
                : 'It may have been refunded, or it belongs to another account.'
              : 'Your tickets are saved to your account.'
          }
          actionLabel={token ? 'Go to Tickets' : 'Sign in'}
          onAction={() => (token ? router.replace('/(tabs)/tickets') : router.push('/auth'))}
        />
      </View>
    );
  }

  const code = ticketShortCode(ticket);
  const badge = statusBadge(ticket);
  const paid = ticket.total_charged_cents > 0 || ticket.unit_price_cents > 0;
  const upcoming = !!ticket.event_start_date && new Date(ticket.event_start_date).getTime() > Date.now();
  const canRefund = paid && ticket.status === 'confirmed' && !ticket.checked_in && upcoming;
  const usable = ticket.status === 'confirmed';
  const typeName = ticket.ticket_type_name ?? ticket.ticket_types?.name ?? 'General admission';
  const time = formatTimeRange(ticket.event_start_date, ticket.event_end_date);
  const venue = [ticket.event_venue_name, ticket.event_city].filter(Boolean).join(', ');

  const saveToCalendar = async () => {
    if (!ticket.event_start_date) return;
    try {
      const result = await addToCalendar({
        title: ticket.event_name ?? 'Event',
        start: ticket.event_start_date,
        end: ticket.event_end_date,
        location: venue || null,
        notes: isRsvp ? `RSVP ${code}` : `Ticket ${code} · ${typeName} × ${ticket.quantity}`,
        url: eventShareUrl(ticket.event_id, ticket.event_name),
      });
      if (result === 'saved') {
        haptic.success();
        showToast('Added to your calendar', 'success');
      }
    } catch {
      showToast('Could not open your calendar', 'error');
    }
  };

  const directions = () =>
    openInMaps({ parts: [ticket.event_venue_name, ticket.event_city] }, { directions: true }).catch(() => showToast('Could not open maps', 'error'));

  return (
    <View style={s.root}>
      {header}
      <ScrollView contentContainerStyle={{ padding: t.space.md, paddingBottom: insets.bottom + t.space.xl }} showsVerticalScrollIndicator={false}>
        <View style={[s.pass, { backgroundColor: t.c.surface, borderColor: t.c.goldHairline }, shadow(2, t.c.shadow)]}>
          <View style={s.passTop}>
            <Badge label={badge.label} tone={badge.tone} style={{ alignSelf: 'center' }} />
            <AppText variant="title2" align="center" style={{ marginTop: t.space.sm }}>
              {ticket.event_name ?? 'Event'}
            </AppText>
            <AppText variant="callout" tone="muted" align="center" style={{ marginTop: 4 }}>
              {formatDateLong(ticket.event_start_date)}
              {time ? ` · ${time}` : ''}
            </AppText>
            {venue ? (
              <AppText variant="callout" tone="muted" align="center">
                {venue}
              </AppText>
            ) : null}

            <View
              style={[s.qrFrame, { borderColor: t.c.goldHairline, opacity: usable ? 1 : 0.35 }]}
              accessible
              accessibilityRole="image"
              accessibilityLabel={
                usable ? `${isRsvp ? 'RSVP' : 'Ticket'} QR code. Show this at the door to check in.` : `${isRsvp ? 'RSVP' : 'Ticket'} QR code, ${badge.label.toLowerCase()}`
              }
            >
              <View style={s.qrCard}>
                <QRCode value={isRsvp ? buildRsvpQr(ticket) : buildTicketQr(ticket)} size={QR_SIZE} color={QR_INK} backgroundColor={QR_WHITE} ecl="M" />
              </View>
            </View>

            <AppText
              variant="title2"
              align="center"
              style={{ fontFamily: MONO_FONT, letterSpacing: 4, marginTop: t.space.md }}
              accessibilityLabel={`${isRsvp ? 'RSVP' : 'Ticket'} code ${code.split('').join(' ')}`}
              selectable
            >
              {code}
            </AppText>
            <AppText variant="caption" tone="faint" align="center">
              {ticket.checked_in ? 'Already checked in — enjoy the event' : 'Brightness turned up for scanning'}
            </AppText>
          </View>

          <TicketPerforation size={NOTCH} />

          <View style={s.passBottom}>
            <View style={{ flex: 1 }}>
              <AppText variant="caption" tone="faint">
                {isRsvp ? 'Admission' : 'Ticket'}
              </AppText>
              <AppText variant="bodyStrong" numberOfLines={1}>
                {isRsvp ? 'RSVP' : `${typeName} × ${ticket.quantity}`}
              </AppText>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <AppText variant="caption" tone="faint">
                {isRsvp ? 'Price' : 'Paid'}
              </AppText>
              <AppText variant="bodyStrong">{formatCents(ticket.total_charged_cents, { free: 'Free' })}</AppText>
            </View>
          </View>
        </View>

        <View style={s.actions}>
          {upcoming && usable ? (
            <View style={s.quick}>
              <Button title="Calendar" icon="calendar-outline" variant="secondary" size="md" onPress={saveToCalendar} style={{ flex: 1 }} />
              {venue ? <Button title="Directions" icon="navigate-outline" variant="secondary" size="md" onPress={directions} style={{ flex: 1 }} /> : null}
            </View>
          ) : null}
          {/* Only when the server can make passes (APPLE_PASS_* / Google Wallet set): a button that fails gets apps rejected */}
          {walletOn && token && ticket.status === 'confirmed' ? (
            <Button
              title={Platform.OS === 'ios' ? 'Add to Apple Wallet' : 'Add to Google Wallet'}
              icon="wallet-outline"
              variant="secondary"
              onPress={addToWallet}
              loading={walletBusy}
              fullWidth
            />
          ) : null}
          <Button title="View event" icon="calendar-outline" variant="secondary" onPress={() => router.push(`/event/${ticket.event_id}`)} fullWidth />
          {canRefund && token ? (
            <Button title="Request refund" icon="return-down-back-outline" variant="ghost" onPress={() => setRefundOpen(true)} fullWidth />
          ) : null}
        </View>
        <View style={s.note}>
          <Ionicons name="cloud-done-outline" size={14} color={t.c.textFaint} />
          <AppText variant="caption" tone="faint">
            Saved on this device — works without signal.
          </AppText>
        </View>
      </ScrollView>

      <BottomSheet
        visible={refundOpen}
        onClose={() => setRefundOpen(false)}
        title="Request a refund"
        subtitle="The host reviews each request. Approved refunds return to your original payment method."
        footer={<Button title="Send request" onPress={submitRefund} loading={refundBusy} disabled={!reason.trim()} fullWidth />}
      >
        <Field
          label="Reason"
          value={reason}
          onChangeText={setReason}
          multiline
          maxLength={500}
          placeholder="Let the host know why you can’t make it"
        />
      </BottomSheet>
    </View>
  );
}

const NOTCH = 24;

const useStyles = makeStyles(t => ({
  root: { flex: 1, backgroundColor: t.c.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space.md, paddingBottom: t.space.xs, gap: t.space.sm },
  pass: { borderRadius: t.radius.xl, borderWidth: 1 },
  passTop: { paddingHorizontal: t.space.lg, paddingTop: t.space.lg, paddingBottom: t.space.md, alignItems: 'stretch' },
  qrFrame: { alignSelf: 'center', marginTop: t.space.lg, padding: 6, borderRadius: t.radius.lg + 6, borderWidth: 1 },
  qrCard: { backgroundColor: QR_WHITE, padding: t.space.md, borderRadius: t.radius.lg },
  passBottom: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space.lg, paddingTop: t.space.xs, paddingBottom: t.space.lg, gap: t.space.md },
  quick: { flexDirection: 'row', gap: t.space.xs },
  actions: { marginTop: t.space.lg, gap: t.space.xs },
  note: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: t.space.md },
}));
