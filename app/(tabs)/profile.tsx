import React, { useCallback, useEffect, useState } from 'react';
import { Animated, RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LIVE, useLive } from '../../hooks/useLive';
import { useAuth } from '../../contexts/AuthContext';
import { useAppData } from '../../contexts/AppDataContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { useGettingStarted } from '../../contexts/GettingStartedContext';
import { getEventsByIds, getMyEvents } from '../../lib/api';
import { getChurch, getHoursServed } from '../../lib/features';
import { logger } from '../../lib/logger';
import type { Event } from '../../lib/types';
import { EventCard } from '../../components/EventCard';
import { useShareCard } from '../../components/ShareCard';
import { Button, CompactTitleBar, EmptyState, EventCardSkeleton, LargeTitle, ListGroup, ListRow, Screen, Segmented, useCollapsingTitle } from '../../components/ui';
import { EditProfileSheet } from '../../components/profile/EditProfileSheet';
import { ProfileHero } from '../../components/profile/ProfileHero';
import { StatsRow } from '../../components/profile/StatsRow';
import { PinnedPrayerCard, ProfileVerseCard } from '../../components/profile/VerseCard';
import { ProfileDetails } from '../../components/profile/ProfileDetails';
import { SongCard } from '../../components/music/SongCard';
import { usePhotoPicker } from '../../components/photo/usePhotoPicker';
import { uploadProfileImage } from '../../components/profile/uploadProfileImage';
import { useTabBarClearance } from '../../components/TabBar';

type Tab = 'saved' | 'hosting';

function formatHours(h: number): string {
  if (h <= 0) return '0';
  return h < 10 ? String(Math.round(h * 10) / 10) : String(Math.round(h));
}

export default function MyProfileScreen() {
  const t = useTheme();
  const barClearance = useTabBarClearance();
  const { scrollY, onScroll, scrollRef, scrollToTop } = useCollapsingTitle();
  const router = useRouter();
  const { session, profile, refreshProfile } = useAuth();
  const { savedIds, settings } = useAppData();
  const { showToast } = useToast();
  const { refresh: refreshSetup } = useGettingStarted();
  const { open: openShare, sheet: shareSheet } = useShareCard();
  const token = session?.access_token;

  const [tab, setTab] = useState<Tab>('saved');
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState<'banner' | 'avatar' | null>(null);
  const [hours, setHours] = useState(0);
  const [churchName, setChurchName] = useState<string | null>(null);
  const [saved, setSaved] = useState<Event[] | null>(null);
  const [hosted, setHosted] = useState<Event[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadSaved = useCallback(async () => {
    const ids = [...savedIds];
    setSaved(await getEventsByIds(ids, token).catch(() => []));
  }, [savedIds, token]);

  useLive(refreshProfile, LIVE.slow, !!token && !editing);

  const loadHosted = useCallback(async () => {
    if (!token) return;
    try {
      setHosted((await getMyEvents(token)).events);
    } catch (err) {
      logger.warn('My events not loaded', { error: String(err) });
      setHosted([]);
    }
  }, [token]);

  const loadAll = useCallback(async () => {
    if (!token) return;
    await Promise.all([loadSaved(), loadHosted(), getHoursServed().then(setHours)]);
  }, [token, loadSaved, loadHosted]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const id = settings?.home_church_id;
    if (!id) {
      setChurchName(null);
      return;
    }
    getChurch(id)
      .then(c => setChurchName(c?.name ?? null))
      .catch(() => setChurchName(null));
  }, [settings?.home_church_id]);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([loadAll(), refreshProfile()]);
    setRefreshing(false);
  };

  const { pick: pickPhoto, cropper } = usePhotoPicker();
  const pick = async (kind: 'banner' | 'avatar') => {
    if (!token) return;
    try {
      if (!(await uploadProfileImage(kind, token, pickPhoto, () => setUploading(kind)))) return;
      await refreshProfile();
      refreshSetup();
      showToast(kind === 'banner' ? 'Banner updated' : 'Photo updated', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(null);
    }
  };

  if (!session || !token) {
    return (
      <Screen title="Profile">
        <EmptyState
          art="people"
          title="Your profile lives here"
          body="Sign in to save events, follow friends and share prayers."
          actionLabel="Sign in"
          onAction={() => router.push('/auth')}
        />
      </Screen>
    );
  }

  const isHost = (hosted?.length ?? 0) > 0;
  const list = tab === 'saved' ? saved : hosted;

  const openConnections = (which: 'followers' | 'following') => {
    if (!profile) return;
    router.push(`/connections?userId=${profile.id}&tab=${which}&name=${encodeURIComponent(profile.full_name ?? '')}`);
  };

  return (
    <Screen>
      <Animated.ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: barClearance + 16, gap: t.space.md }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.c.gold} colors={[t.c.gold]} />}
      >
        <LargeTitle title="Profile" scrollY={scrollY} style={{ paddingHorizontal: t.space.md, paddingTop: t.space.xs }} />
        {profile ? (
          <ProfileHero profile={profile} editable onPickBanner={() => pick('banner')} onPickAvatar={() => pick('avatar')} uploading={uploading} />
        ) : (
          <EventCardSkeleton variant="row" />
        )}

        <View style={{ flexDirection: 'row', gap: t.space.xs, paddingHorizontal: t.space.md }}>
          <Button title="Edit profile" icon="create-outline" variant="secondary" size="sm" onPress={() => setEditing(true)} style={{ flex: 1 }} fullWidth />
          <Button title="Settings" icon="settings-outline" variant="secondary" size="sm" onPress={() => router.push('/settings')} style={{ flex: 1 }} fullWidth />
        </View>
        <View style={{ paddingHorizontal: t.space.md }}>
          <Button
            title={isHost ? 'Host dashboard' : 'Host an event'}
            icon={isHost ? 'stats-chart-outline' : 'add-circle-outline'}
            size="sm"
            onPress={() => router.push('/(tabs)/host')}
            fullWidth
          />
        </View>

        <StatsRow
          stats={[
            { label: 'Followers', value: String(profile?.followers_count ?? 0), onPress: profile ? () => openConnections('followers') : undefined },
            { label: 'Following', value: String(profile?.following_count ?? 0), onPress: profile ? () => openConnections('following') : undefined },
            { label: 'Events hosted', value: String(hosted?.length ?? 0), onPress: profile ? () => router.push(`/hosted?userId=${profile.id}`) : undefined },
            { label: 'Hours served', value: formatHours(hours), hint: 'Only you can see this', onPress: () => router.push('/serve/history') },
          ]}
        />

        {profile?.song ? <SongCard song={profile.song} playKey={`profile:${profile.id}`} style={{ marginHorizontal: t.space.md }} /> : null}

        {profile?.bible_verse ? (
          <ProfileVerseCard
            verse={profile.bible_verse}
            reference={profile.bible_verse_reference}
            onShare={() => openShare({ kind: 'verse', text: profile.bible_verse ?? '', reference: profile.bible_verse_reference ?? '' })}
          />
        ) : null}

        {profile?.prayer_request ? <PinnedPrayerCard text={profile.prayer_request} /> : null}

        {profile ? <ProfileDetails profile={profile} /> : null}

        <View style={{ paddingHorizontal: t.space.md }}>
          <ListGroup title="Home Church">
            {settings?.home_church_id ? (
              <ListRow
                icon="church-outline"
                title={churchName ?? 'Your Home Church'}
                subtitle="Your church family"
                onPress={() => router.push(`/church/${settings.home_church_id}`)}
                last
              />
            ) : (
              <ListRow
                icon="church-outline"
                title="Choose your Home Church"
                subtitle="See services, prayers and serve shifts from your church"
                onPress={() => router.push('/explore?tab=churches')}
                last
              />
            )}
          </ListGroup>
        </View>

        <View style={{ paddingHorizontal: t.space.md }}>
          <Segmented
            options={[
              { value: 'saved', label: `Saved${saved ? ` · ${saved.length}` : ''}` },
              { value: 'hosting', label: `My hosted events${hosted ? ` · ${hosted.length}` : ''}` },
            ]}
            value={tab}
            onChange={setTab}
          />
        </View>

        <View style={{ paddingHorizontal: t.space.md, gap: t.space.sm }}>
          {list === null ? (
            <>
              <EventCardSkeleton variant="row" />
              <EventCardSkeleton variant="row" />
            </>
          ) : list.length === 0 ? (
            tab === 'saved' ? (
              <EmptyState
                compact
                art="calendar"
                title="No saved events yet"
                body="Tap the heart on any event to keep it here."
                actionLabel="Explore events"
                onAction={() => router.push('/explore')}
              />
            ) : (
              <EmptyState
                compact
                art="ticket"
                title="You haven't hosted yet"
                body="Gather your community for worship, study or service."
                actionLabel="Host an event"
                onAction={() => router.push('/event/create')}
              />
            )
          ) : (
            list.map(e => <EventCard key={e.id} event={e} variant="row" />)
          )}
        </View>
      </Animated.ScrollView>
      <CompactTitleBar title="Profile" scrollY={scrollY} onPress={scrollToTop} />

      {cropper}
      <EditProfileSheet visible={editing} onClose={() => setEditing(false)} profile={profile} token={token} onSaved={async () => {
          await refreshProfile();
          refreshSetup();
        }} />
      {shareSheet}
    </Screen>
  );
}
