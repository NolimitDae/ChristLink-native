import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../contexts/ThemeContext';
import type { Event } from '../../lib/types';
import { Avatar } from '../Avatar';
import { ChurchLogo } from '../church/ChurchRow';
import { AppText } from '../ui';

/** "Hosted by": the church when the event is on its page, otherwise the member. Reposts name who shared them. */
export function HostRow({ event }: { event: Event }) {
  const t = useTheme();
  const router = useRouter();
  const repost = !!event.is_repost;
  const church = repost ? null : event.host_church;
  const verb = repost ? 'Shared by' : 'Hosted by';
  const name = church?.name ?? event.host_name ?? (repost ? 'a member' : 'a Christ Link host');
  const verified = church ? church.verified : !repost && (event.host_role === 'verified' || event.host_role === 'admin');
  return (
    <Pressable
      onPress={() => router.push(church ? `/church/${church.id}` : `/user/${event.host_id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${verb} ${name}${verified ? (church ? ', verified church' : ', verified host') : ''}. View ${church ? 'church page' : 'profile'}`}
      style={({ pressed }) => [styles.row, { gap: t.space.xs, marginTop: t.space.md, opacity: pressed ? 0.7 : 1 }]}
    >
      {church ? <ChurchLogo church={church} size={36} /> : <Avatar uri={event.host_avatar_url} name={event.host_name} color={event.host_avatar_color} size={36} />}
      <AppText variant="callout" tone="muted" style={{ flexShrink: 1 }} numberOfLines={1}>
        {verb}{' '}
        <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
          {name}
        </AppText>
      </AppText>
      {verified ? <Ionicons name="checkmark-circle" size={16} color={t.c.goldText} /> : null}
      <Ionicons name="chevron-forward" size={16} color={t.c.textFaint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44, alignSelf: 'flex-start' },
});
