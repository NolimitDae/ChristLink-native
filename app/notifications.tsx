import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { LIVE, useLive } from '../hooks/useLive';
import { useAuth } from '../contexts/AuthContext';
import { useGettingStarted } from '../contexts/GettingStartedContext';
import { makeStyles, useTheme } from '../contexts/ThemeContext';
import { getEvent, getNotifications, markAllNotificationsRead } from '../lib/api';
import { peekEvent } from '../lib/eventCache';
import { timeAgo } from '../lib/format';
import { routeForNotification, setBadgeCount } from '../lib/notifications';
import type { AppNotification } from '../lib/types';
import { AppText, EmptyState, ListSkeleton, PressScale, Screen } from '../components/ui';
import { AppIcon, type AppIconName } from '../components/icons/AppIcon';
import { LoadError } from '../components/LoadError';
import { EditProfileSheet } from '../components/profile/EditProfileSheet';
import { SetupChecklist } from '../components/setup/SetupChecklist';
import { loadFailure, type LoadFailure } from '../lib/loadFailure';

type IconName = AppIconName;

const ICONS: Record<string, IconName> = {
  ticket_sale: 'ticket-outline',
  refund_request: 'return-down-back-outline',
  refund_approved: 'checkmark-circle-outline',
  refund_denied: 'close-circle-outline',
  event_invite: 'mail-open-outline',
  friend_rsvp: 'people-outline',
  prayer_answered: 'checkmark-done-outline',
  prayer_summary: 'pray-outline',
  prayer_prayed: 'pray-outline',
  waitlist_promoted: 'ticket-outline',
  waitlist_spot: 'ticket-outline',
  serve_message: 'serve-outline',
  church_claim: 'church-outline',
  setup_complete: 'checkmark-circle-outline',
};

export default function NotificationsScreen() {
  const t = useTheme();
  const s = useStyles();
  const router = useRouter();
  const { session, profile, refreshProfile } = useAuth();
  const { status: setup, refresh: refreshSetup } = useGettingStarted();
  const [editing, setEditing] = useState(false);
  const token = session?.access_token;

  // Steps are often finished on another screen: look again each time this one comes back into view
  useFocusEffect(
    useCallback(() => {
      refreshSetup();
    }, [refreshSetup]),
  );
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [failed, setFailed] = useState<LoadFailure | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setItems(await getNotifications(token));
      setFailed(null);
    } catch (err) {
      setFailed(loadFailure(err));
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    load().then(() => {
      markAllNotificationsRead(token).catch(() => undefined);
      setBadgeCount(0);
    });
  }, [token, load]);

  useLive(
    async () => {
      if (!token) return;
      const list = await getNotifications(token);
      // Marked read as they arrive, but the new-item tint stays until the page is opened again
      setItems(prev => {
        const unseen = new Set((prev ?? []).filter(n => !n.read).map(n => n.id));
        return list.map(n => (unseen.has(n.id) ? { ...n, read: false } : n));
      });
      setFailed(null);
      if (list.some(n => !n.read)) await markAllNotificationsRead(token);
    },
    LIVE.fast,
    !!token,
  );

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), refreshSetup()]);
    setRefreshing(false);
  };

  if (!session) {
    return (
      <Screen back title="Notifications">
        <EmptyState art="bell" title="Sign in to see notifications" body="Ticket confirmations, invites and prayer updates show up here." actionLabel="Sign in" onAction={() => router.push('/auth')} />
      </Screen>
    );
  }

  // Touch-down starts loading the event, so the page usually arrives filled in instead of on a skeleton
  const prefetch = (n: AppNotification) => {
    const id = /^\/event\/([^/?]+)/.exec(routeForNotification(n.data ?? null) ?? '')?.[1];
    if (id && !peekEvent(id)) getEvent(id, session?.access_token).catch(() => undefined);
  };

  const open = (n: AppNotification) => {
    const route = routeForNotification(n.data ?? null);
    if (route && route !== '/notifications') router.push(route);
  };

  return (
    <Screen back title="Notifications">
      {items === null && !failed ? (
        <>
          {setup?.show ? <SetupChecklist status={setup} onEditProfile={() => setEditing(true)} /> : null}
          <ListSkeleton rows={5} />
        </>
      ) : (
        <FlatList
          data={items ?? []}
          keyExtractor={n => n.id}
          contentContainerStyle={{ paddingBottom: 48 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.c.gold} colors={[t.c.gold]} />}
          ListHeaderComponent={setup?.show ? <SetupChecklist status={setup} onEditProfile={() => setEditing(true)} /> : undefined}
          ListEmptyComponent={
            failed ? (
              <LoadError failure={failed} what="notifications" art="bell" onRetry={load} />
            ) : (
              <EmptyState art="bell" title="You're all caught up" body="We'll let you know about tickets, invites and prayers here." />
            )
          }
          renderItem={({ item }) => (
            <PressScale
              scaleTo={0.98}
              onPressIn={() => prefetch(item)}
              onPress={() => open(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.read ? '' : 'Unread. '}${item.title}. ${item.body ?? ''}. ${timeAgo(item.created_at)}`}
              style={[s.row, !item.read && s.unreadRow]}
            >
              <View style={s.icon}>
                <AppIcon name={ICONS[item.type] ?? 'notifications-outline'} size={22} color={item.read ? t.c.textMuted : t.c.goldText} />
              </View>
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong" numberOfLines={2}>
                  {item.title}
                </AppText>
                {item.body ? (
                  <AppText variant="callout" tone="muted" numberOfLines={3} style={{ marginTop: 2 }}>
                    {item.body}
                  </AppText>
                ) : null}
                <AppText variant="caption" tone="faint" style={{ marginTop: 4 }}>
                  {timeAgo(item.created_at)}
                </AppText>
              </View>
              {!item.read ? <View style={s.dot} accessibilityElementsHidden /> : null}
            </PressScale>
          )}
        />
      )}
      {profile && token ? (
        <EditProfileSheet
          visible={editing}
          onClose={() => setEditing(false)}
          profile={profile}
          token={token}
          onSaved={async () => {
            await refreshProfile();
            await refreshSetup();
          }}
        />
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles(t => ({
  row: {
    flexDirection: 'row',
    gap: t.space.sm,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm,
    minHeight: 64,
    borderBottomWidth: 1,
    borderBottomColor: t.c.border,
  },
  unreadRow: { backgroundColor: t.c.goldDim },
  // Plain line icon in a fixed column; unread rows are marked by their tint and dot
  icon: { width: 28, alignItems: 'center', paddingTop: 2 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: t.c.gold, marginTop: 6 },
}));
