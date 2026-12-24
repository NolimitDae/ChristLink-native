import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, RefreshControl, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useAppData } from '../../contexts/AppDataContext';
import { makeStyles, useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { useGettingStarted } from '../../contexts/GettingStartedContext';
import { cancelReminders, scheduledReminderKeys, schedulePrayerReminders } from '../../lib/notifications';
import { prayerReminderKey } from '../../lib/reminderTimes';
import { FeatureError, createPrayer, deletePrayer, getPrayerWall, markPrayerAnswered, prayFor } from '../../lib/features';
import type { Prayer, PrayerFilter } from '../../lib/types';
import { useReport } from '../ReportSheet';
import { AppText, BottomSheet, Button, ChipRow, EmptyState, Field, ListGroup, ListRow, Skeleton, SkeletonGroup, useFloatingOffset } from '../ui';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { distributeColumns, estimatePrayerHeight } from './masonry';
import { PrayerCard } from './PrayerCard';
import { confirmKindness } from './kindnessCheck';
import { useTabBarClearance } from '../TabBar';
import { onScrollTabBar } from '../../lib/tabBarMotion';
import { LoadError } from '../LoadError';
import { loadFailure, type LoadFailure } from '../../lib/loadFailure';
import { mergeFirstPage, splitArrivals } from '../../lib/liveList';
import { LIVE, useLive } from '../../hooks/useLive';
import { NewItemsPill } from './NewItemsPill';
import { peekMember, putMember } from '../../lib/memberCache';

const FILTERS: readonly PrayerFilter[] = ['all', 'church', 'friends', 'answered', 'mine'];
const FILTER_LABELS: Record<PrayerFilter, string> = {
  all: 'All',
  church: 'My church',
  friends: 'Friends',
  answered: 'Answered',
  mine: 'Mine',
};
const MAX = 1000;
const PAGE = 30;
/** Scrolled less than this counts as being at the top of the list. */
const AT_TOP = 40;
/** Start fetching the next page this far (px) before the bottom. */
const LOAD_AHEAD = 600;
/** A filter opened for the first time keeps the current list this long before showing skeletons, so quick loads don't flash. */
const SKELETON_AFTER_MS = 400;
const CACHE_KEY = 'prayers';

interface PrayerList {
  prayers: Prayer[];
  hasMore: boolean;
}
type PrayerLists = Record<string, PrayerList | undefined>;

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function PrayerWall({ bottomPad, onScroll = onScrollTabBar }: { bottomPad: number; onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void }) {
  const t = useTheme();
  const barClearance = useTabBarClearance();
  const floatingOffset = useFloatingOffset();
  const s = useStyles();
  const router = useRouter();
  const { session } = useAuth();
  const { blockedIds, settings } = useAppData();
  const { showToast } = useToast();
  const { refresh: refreshSetup } = useGettingStarted();
  const report = useReport();
  const [filter, setFilter] = useState<PrayerFilter>('all');
  const userId = session?.user.id;
  // One list per filter, kept for the session: a filter seen before shows at once and refreshes behind
  const [lists, setLists] = useState<PrayerLists>(() => peekMember<PrayerLists>(userId, CACHE_KEY) ?? {});
  const [notSetUp, setNotSetUp] = useState(false);
  const [failed, setFailed] = useState<LoadFailure | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [menuPrayer, setMenuPrayer] = useState<Prayer | null>(null);
  const loadingMore = useRef(false);
  const [arrived, setArrived] = useState<{ key: string; rows: Prayer[] }>({ key: '', rows: [] });
  const edits = useRef(0);
  const [reminders, setReminders] = useState<Set<string>>(new Set());

  const [composeOpen, setComposeOpen] = useState(false);
  const [body, setBody] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [shareChurch, setShareChurch] = useState(false);
  const [posting, setPosting] = useState(false);

  const [answering, setAnswering] = useState<Prayer | null>(null);
  const [testimony, setTestimony] = useState('');
  const [savingAnswer, setSavingAnswer] = useState(false);

  // Prayer requests are for members: the API answers 401 to visitors, so every filter asks them to sign in
  const gated = !session;
  const noChurch = filter === 'church' && !!session && !settings?.home_church_id;

  const listKey = filter === 'church' ? `church:${settings?.home_church_id ?? ''}` : filter;
  const activeKey = useRef(listKey);
  activeKey.current = listKey;
  const current = lists[listKey];
  const hasMore = !!current?.hasMore;
  // The last list that had loaded, shown while a new filter is on its way
  const [settled, setSettled] = useState<{ key: string; filter: PrayerFilter } | null>(null);
  const [slowKey, setSlowKey] = useState<string | null>(null);
  const held = !current && slowKey !== listKey && settled ? lists[settled.key] : undefined;
  const heldPrayers = (current ?? held)?.prayers ?? null;
  const prayers = useMemo(() => (gated || noChurch ? [] : heldPrayers), [gated, noChurch, heldPrayers]);
  const shownFilter = held && settled ? settled.filter : filter;

  useEffect(() => {
    if (current) {
      setSettled({ key: listKey, filter });
      setSlowKey(null);
      return undefined;
    }
    const timer = setTimeout(() => setSlowKey(listKey), SKELETON_AFTER_MS);
    return () => clearTimeout(timer);
  }, [current, listKey, filter]);

  useEffect(() => {
    putMember(userId, CACHE_KEY, lists);
  }, [userId, lists]);

  const load = useCallback(async () => {
    if (gated || noChurch) return;
    try {
      const rows = await getPrayerWall(filter);
      edits.current += 1;
      setArrived({ key: '', rows: [] });
      // Saved under its own filter, so a slow answer never replaces the list someone has moved on to
      setLists(prev => ({ ...prev, [listKey]: { prayers: rows, hasMore: rows.length >= PAGE } }));
      if (activeKey.current !== listKey) return;
      setFailed(null);
      setNotSetUp(false);
    } catch (err) {
      if (activeKey.current !== listKey) return;
      if (err instanceof FeatureError && err.notSetUp) setNotSetUp(true);
      else setFailed(loadFailure(err));
      setLists(prev => (prev[listKey] ? prev : { ...prev, [listKey]: { prayers: [], hasMore: false } }));
    }
  }, [filter, listKey, gated, noChurch]);

  useEffect(() => {
    setFailed(null);
    load();
  }, [load]);

  useEffect(() => {
    scheduledReminderKeys().then(setReminders);
  }, []);

  const remind = async (prayer: Prayer, days: number) => {
    try {
      if ((await schedulePrayerReminders(prayer, days)) === 'denied') {
        showToast('Turn on notifications for Christ Link Social in Settings to get prayer reminders', 'info');
        return;
      }
      setReminders(prev => new Set(prev).add(prayerReminderKey(prayer.id)));
      showToast(days === 1 ? 'We’ll remind you tomorrow at 9am' : `We’ll remind you at 9am for ${days} days`, 'success');
    } catch {
      showToast('Could not set a reminder', 'error');
    }
  };

  const stopReminders = async (prayer: Prayer) => {
    await cancelReminders(prayerReminderKey(prayer.id));
    setReminders(prev => {
      const next = new Set(prev);
      next.delete(prayerReminderKey(prayer.id));
      return next;
    });
    showToast('Prayer reminders stopped', 'info');
  };

  // Older prayers, by created_at cursor, when scrolling near the bottom
  const loadMore = async () => {
    const last = current?.prayers[current.prayers.length - 1];
    if (!hasMore || loadingMore.current || !last || gated || noChurch) return;
    loadingMore.current = true;
    try {
      const rows = await getPrayerWall(filter, last.created_at);
      edits.current += 1;
      setLists(prev => {
        const list = prev[listKey]?.prayers ?? [];
        const seen = new Set(list.map(p => p.id));
        return { ...prev, [listKey]: { prayers: [...list, ...rows.filter(p => !seen.has(p.id))], hasMore: rows.length >= PAGE } };
      });
    } catch {
      // Keep what's shown; scrolling again retries
    } finally {
      loadingMore.current = false;
    }
  };

  // Live: new counts, answers and deletions appear in place; new prayers slip in at the top, or wait behind a button when
  // someone is reading further down
  const scroller = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const waiting = arrived.key === listKey ? arrived.rows.filter(p => !p.author_id || !blockedIds.has(p.author_id)) : [];

  const liveRefresh = async () => {
    if (gated || noChurch || !current || loadingMore.current) return;
    const before = edits.current;
    const rows = await getPrayerWall(filter);
    // Something was tapped or loaded meanwhile: this answer may predate it, the next one won't
    if (edits.current !== before || loadingMore.current || activeKey.current !== listKey) return;
    const merged = mergeFirstPage(current.prayers, rows, PAGE);
    const split = splitArrivals(current.prayers, merged);
    const hold = scrollY.current > AT_TOP && split.arrived.length > 0;
    setArrived({ key: listKey, rows: hold ? split.arrived : [] });
    setLists(prev => ({
      ...prev,
      [listKey]: { prayers: hold ? split.known : merged, hasMore: rows.length < PAGE ? false : (prev[listKey]?.hasMore ?? true) },
    }));
    setFailed(null);
  };
  useLive(liveRefresh, LIVE.fast, !gated);

  const showArrived = () => {
    scroller.current?.scrollTo({ y: 0, animated: !t.reduceMotion });
    setLists(prev => {
      const list = prev[listKey];
      if (!list) return prev;
      const seen = new Set(list.prayers.map(p => p.id));
      return { ...prev, [listKey]: { ...list, prayers: [...arrived.rows.filter(p => !seen.has(p.id)), ...list.prayers] } };
    });
    setArrived({ key: '', rows: [] });
  };

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  // A prayer can be under several filters: change (or, with null, remove) it in all of them
  const update = useCallback((id: string, fn: (p: Prayer) => Prayer | null) => {
    edits.current += 1;
    setLists(prev => {
      const next: PrayerLists = {};
      for (const [k, l] of Object.entries(prev)) {
        if (l) next[k] = { ...l, prayers: l.prayers.flatMap(p => (p.id === id ? fn(p) ?? [] : [p])) };
      }
      return next;
    });
  }, []);

  const onPray = useCallback(
    async (prayer: Prayer) => {
      if (!session) {
        router.push('/auth');
        return;
      }
      update(prayer.id, p => ({ ...p, has_prayed: true, prayed_count: p.prayed_count + 1 }));
      try {
        const count = await prayFor(prayer.id);
        if (typeof count === 'number') update(prayer.id, p => ({ ...p, prayed_count: count }));
      } catch (err) {
        update(prayer.id, p => ({ ...p, has_prayed: false, prayed_count: prayer.prayed_count }));
        showToast(errorMessage(err, 'Could not record your prayer'), 'error');
      }
    },
    [session, router, showToast, update],
  );

  const onMarkAnswered = useCallback((prayer: Prayer) => {
    setTestimony('');
    setAnswering(prayer);
  }, []);

  const saveAnswered = async () => {
    if (!answering) return;
    setSavingAnswer(true);
    try {
      await markPrayerAnswered(answering.id, testimony.trim());
      setAnswering(null);
      showToast('Testimony shared with the community', 'success');
      load();
    } catch (err) {
      showToast(errorMessage(err, 'Could not mark as answered'), 'error');
    } finally {
      setSavingAnswer(false);
    }
  };

  const openCompose = () => {
    if (!session) {
      router.push('/auth');
      return;
    }
    setBody('');
    setAnonymous(false);
    setShareChurch(!!settings?.home_church_id);
    setComposeOpen(true);
  };

  const submitPrayer = async () => {
    const text = body.trim();
    if (!text) return;
    if (!(await confirmKindness(text))) return;
    setPosting(true);
    try {
      await createPrayer(text, anonymous, shareChurch ? settings?.home_church_id : null);
      setComposeOpen(false);
      showToast('Your prayer is on the wall', 'success');
      load();
      refreshSetup();
    } catch (err) {
      showToast(errorMessage(err, 'Could not share prayer'), 'error');
    } finally {
      setPosting(false);
    }
  };

  const confirmDelete = (prayer: Prayer) => {
    Alert.alert('Delete this prayer?', 'It will be removed from the Prayer Wall.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePrayer(prayer.id);
            cancelReminders(prayerReminderKey(prayer.id)).catch(() => undefined);
            update(prayer.id, () => null);
            showToast('Prayer deleted', 'success');
          } catch (err) {
            showToast(errorMessage(err, 'Could not delete prayer'), 'error');
          }
        },
      },
    ]);
  };

  const reminderActions = (p: Prayer): MenuAction[] => {
    if (p.answered_at) return [];
    if (reminders.has(prayerReminderKey(p.id))) return [{ label: 'Stop prayer reminders', icon: 'alarm-outline', onPress: () => stopReminders(p) }];
    return [
      { label: 'Remind me to pray tomorrow', icon: 'alarm-outline', onPress: () => remind(p, 1) },
      { label: 'Remind me daily for a week', icon: 'alarm-outline', onPress: () => remind(p, 7) },
    ];
  };

  const menuActions = (p: Prayer): MenuAction[] => [
    ...reminderActions(p),
    p.is_mine
      ? { label: 'Delete prayer', icon: 'trash-outline', destructive: true, onPress: () => confirmDelete(p) }
      : {
          label: 'Report prayer',
          icon: 'flag-outline',
          onPress: () =>
            report.open({ type: 'prayer', id: p.id, authorId: p.is_anonymous ? null : p.author_id, authorName: p.is_anonymous ? null : p.author_name }),
        },
  ];

  const visible = useMemo(() => (prayers ?? []).filter(p => !p.author_id || !blockedIds.has(p.author_id)), [prayers, blockedIds]);
  const [left, right] = useMemo(() => distributeColumns(visible, estimatePrayerHeight), [visible]);

  if (notSetUp) {
    return (
      <EmptyState
        art="prayer"
        title="Prayer Wall is almost ready"
        body="We're putting the finishing touches on the Prayer Wall. Check back soon."
        actionLabel="Check again"
        onAction={() => {
          setNotSetUp(false);
          load();
        }}
      />
    );
  }

  const renderBody = () => {
    if (gated) {
      return (
        <EmptyState
          art="prayer"
          title="Sign in to see the Prayer Wall"
          body="Prayer requests are shared with members only. Sign in to read them, pray for others and share your own."
          actionLabel="Sign in"
          onAction={() => router.push('/auth')}
        />
      );
    }
    if (noChurch) {
      return (
        <EmptyState
          art="church"
          title="Choose your Home Church"
          body="Pick your church to pray with your congregation."
          actionLabel="Find a church"
          onAction={() => router.push('/explore?tab=churches')}
        />
      );
    }
    if (prayers === null) {
      return (
        <SkeletonGroup label="Loading prayers">
          <View style={s.columns}>
            {[0, 1].map(col => (
              <View key={col} style={[s.column, { gap: t.space.sm }]}>
                <Skeleton height={col ? 150 : 200} radius={t.radius.lg} />
                <Skeleton height={col ? 210 : 140} radius={t.radius.lg} />
              </View>
            ))}
          </View>
        </SkeletonGroup>
      );
    }
    if (failed && visible.length === 0) {
      return <LoadError failure={failed} what="prayers" art="prayer" onRetry={load} />;
    }
    if (visible.length === 0) {
      return (
        <EmptyState
          art="prayer"
          title={shownFilter === 'answered' ? 'No answered prayers yet' : 'No prayers here yet'}
          body="Share what's on your heart and let the community pray with you."
          actionLabel="Share a prayer"
          onAction={openCompose}
        />
      );
    }
    return (
      <View style={s.columns}>
        {[left, right].map((col, i) => (
          <View key={i} style={s.column}>
            {col.map(p => (
              <PrayerCard key={p.id} prayer={p} onPray={onPray} onMarkAnswered={onMarkAnswered} onMenu={setMenuPrayer} />
            ))}
          </View>
        ))}
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <NewItemsPill count={waiting.length} noun="prayer" onPress={showArrived} />
      <ScrollView
        ref={scroller}
        testID="prayer-scroll"
        scrollEventThrottle={32}
        onScroll={e => {
          const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
          scrollY.current = contentOffset.y;
          onScroll(e);
          if (contentOffset.y + layoutMeasurement.height > contentSize.height - LOAD_AHEAD) loadMore();
        }}
        contentContainerStyle={{ paddingBottom: bottomPad + 56 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.c.gold} colors={[t.c.gold]} />}
      >
        <ChipRow options={FILTERS} value={filter} onChange={setFilter} labels={FILTER_LABELS} style={{ paddingVertical: t.space.xs }} />
        <View style={{ height: t.space.sm }} />
        {renderBody()}
      </ScrollView>

      <Animated.View style={[s.fab, { bottom: barClearance, transform: [{ translateY: floatingOffset }] }]} pointerEvents="box-none">
        <Button title="Share a prayer" icon="add" onPress={openCompose} style={s.fabShadow} />
      </Animated.View>

      <BottomSheet
        visible={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="Share a prayer"
        subtitle="The community will pray with you."
        footer={<Button title="Post to Prayer Wall" onPress={submitPrayer} loading={posting} disabled={!body.trim()} fullWidth />}
      >
        <Field value={body} onChangeText={setBody} placeholder="What can we pray for?" multiline maxLength={MAX} accessibilityLabel="Prayer request" />
        <AppText variant="caption" tone="faint" align="right" style={{ marginTop: 4, marginBottom: t.space.sm }}>
          {body.length}/{MAX}
        </AppText>
        <ListGroup>
          <ListRow
            icon="eye-off-outline"
            title="Post anonymously"
            subtitle="Your name and photo are hidden"
            toggle={anonymous}
            onToggle={setAnonymous}
            last={!settings?.home_church_id}
          />
          {settings?.home_church_id ? (
            <ListRow icon="church-outline" title="Share with my Home Church" subtitle="Shows under My church" toggle={shareChurch} onToggle={setShareChurch} last />
          ) : null}
        </ListGroup>
      </BottomSheet>

      <BottomSheet
        visible={!!answering}
        onClose={() => setAnswering(null)}
        title="Prayer answered"
        subtitle="Tell the community how God answered."
        footer={<Button title="Share testimony" icon="checkmark-done-outline" onPress={saveAnswered} loading={savingAnswer} disabled={!testimony.trim()} fullWidth />}
      >
        <Field value={testimony} onChangeText={setTestimony} placeholder="Share your testimony…" multiline maxLength={MAX} accessibilityLabel="Testimony" />
      </BottomSheet>

      <ActionMenu visible={!!menuPrayer} onClose={() => setMenuPrayer(null)} title="Prayer" actions={menuPrayer ? menuActions(menuPrayer) : []} />
      {report.sheet}
    </View>
  );
}

const useStyles = makeStyles(t => ({
  columns: { flexDirection: 'row', gap: t.space.sm, paddingHorizontal: t.space.md },
  column: { flex: 1, gap: 0 },
  fab: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  fabShadow: {
    shadowColor: t.c.shadow,
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
}));
