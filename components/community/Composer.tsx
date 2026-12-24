import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { useGettingStarted } from '../../contexts/GettingStartedContext';
import { createCommunityPost, uploadPostImage } from '../../lib/api';
import { setPostType } from '../../lib/features';
import { haptic } from '../../lib/haptics';
import type { CommunityPost, Song } from '../../lib/types';
import { SongCard } from '../music/SongCard';
import { SongPicker } from '../music/SongPicker';
import { communityPostSchema, formatZodErrors } from '../../lib/validation';
import { confirmKindness } from './kindnessCheck';
import { Avatar } from '../Avatar';
import { AppText, Button, Card, Chip, Field, IconButton } from '../ui';
import { COMPOSER_TYPES, POST_TYPE_ICON, POST_TYPE_LABEL, type ComposerType } from './postTypes';
import { PickError } from '../host/pickImage';
import { CroppedImage } from '../photo/CroppedImage';
import { usePhotoPicker, type FramedPhoto } from '../photo/usePhotoPicker';

const MAX = 1000;
/** The server refuses uploads over 5 MB (storage.service parseDataUrl). */

export function Composer({ onPosted }: { onPosted: (post: CommunityPost) => void }) {
  const t = useTheme();
  const router = useRouter();
  const { session, profile } = useAuth();
  const { showToast } = useToast();
  const { refresh: refreshSetup } = useGettingStarted();
  const [type, setType] = useState<ComposerType | null>(null);
  const [content, setContent] = useState('');
  const [photo, setPhoto] = useState<FramedPhoto | null>(null);
  const [song, setSong] = useState<Song | null>(null);
  const [pickingSong, setPickingSong] = useState(false);
  const [busy, setBusy] = useState(false);

  const { pick, adjust, cropper } = usePhotoPicker();

  if (!session) {
    return (
      <Card style={{ marginHorizontal: t.space.md, gap: t.space.sm }}>
        <AppText variant="title3">Share with the community</AppText>
        <AppText variant="callout" tone="muted">
          Post a prayer request, a praise report or a testimony, and say Amen to others.
        </AppText>
        <Button title="Sign in to post" icon="log-in-outline" onPress={() => router.push('/auth')} style={{ alignSelf: 'flex-start' }} />
      </Card>
    );
  }

  const choosePhoto = async (again?: FramedPhoto) => {
    try {
      const picked = await (again ? adjust(again, 'photo') : pick('photo'));
      if (picked) setPhoto(picked);
    } catch (err) {
      showToast(err instanceof PickError ? err.message : 'Could not open your photos.', 'error');
    }
  };

  const submit = async () => {
    if (!type) {
      showToast('Choose what kind of post this is', 'info');
      return;
    }
    // A photo or a song can stand on its own; text is checked only when there is some
    const text = content.trim();
    if (text || (!photo && !song)) {
      const parsed = communityPostSchema.safeParse({ content });
      if (!parsed.success) {
        showToast(formatZodErrors(parsed.error), 'error');
        return;
      }
      if (!(await confirmKindness(parsed.data.content))) return;
    }
    setBusy(true);
    try {
      const image_url = photo ? (await uploadPostImage(photo.dataUrl, session.access_token, photo.crop)).url : undefined;
      const post = await createCommunityPost(text, session.access_token, { image_url, song });
      await setPostType(post.id, type);
      haptic.success();
      refreshSetup();
      onPosted({
        ...post,
        image_url: post.image_url ?? image_url,
        song: post.song ?? song,
        post_type: type,
        user_id: post.user_id || session.user.id,
        profiles: post.profiles ?? {
          id: session.user.id,
          full_name: profile?.full_name ?? 'You',
          avatar_url: profile?.avatar_url,
          avatar_color: profile?.avatar_color,
          role: profile?.role,
        },
      });
      setContent('');
      setPhoto(null);
      setSong(null);
      setType(null);
      showToast('Posted', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not post. Please try again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const remaining = MAX - content.length;

  return (
    <Card style={{ marginHorizontal: t.space.md, gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <Avatar uri={profile?.avatar_url} name={profile?.full_name} color={profile?.avatar_color} size={36} />
        <AppText variant="headline" style={{ flex: 1 }}>
          What&apos;s on your heart?
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs }} accessibilityRole="radiogroup" accessibilityLabel="Post type">
        {COMPOSER_TYPES.map(pt => (
          <Chip key={pt} label={POST_TYPE_LABEL[pt]} icon={POST_TYPE_ICON[pt]} selected={type === pt} onPress={() => setType(pt)} />
        ))}
      </View>
      <Field
        value={content}
        onChangeText={setContent}
        placeholder={photo ? 'Say something about it (optional)' : 'Share a prayer, praise or testimony…'}
        multiline
        maxLength={MAX}
        accessibilityLabel="Post text"
      />
      {photo ? (
        <View style={[styles.thumb, { borderRadius: t.radius.md, backgroundColor: t.c.surface2 }]}>
          <CroppedImage uri={photo.uri} photo={photo.photo} crop={photo.crop} height={150} label="Photo to post" />
          <IconButton
            icon="crop-outline"
            label="Adjust photo"
            tone="glass"
            size={32}
            onPress={() => choosePhoto(photo)}
            disabled={busy}
            style={{ position: 'absolute', bottom: 6, right: 6 }}
          />
          <IconButton
            icon="close"
            label="Remove photo"
            tone="glass"
            size={32}
            onPress={() => setPhoto(null)}
            style={{ position: 'absolute', top: 6, right: 6 }}
          />
        </View>
      ) : null}
      {song ? <SongCard song={song} playKey="composer" onRemove={() => setSong(null)} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <IconButton icon="image-outline" label={photo ? 'Change photo' : 'Add a photo'} tone="plain" color={t.c.textMuted} onPress={() => choosePhoto()} disabled={busy} />
        <IconButton
          icon="musical-notes-outline"
          label={song ? 'Change song' : 'Add a song'}
          tone="plain"
          color={t.c.textMuted}
          onPress={() => setPickingSong(true)}
          disabled={busy}
        />
        {/* The count only matters near the limit; an always-on 0/1000 is noise */}
        {remaining <= 200 ? (
          <AppText variant="caption" tone={remaining < 50 ? 'danger' : 'faint'} accessibilityLabel={`${remaining} characters left`} style={{ flex: 1 }}>
            {remaining} left
          </AppText>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        <Button title="Post" size="sm" onPress={submit} loading={busy} disabled={!type || (!content.trim() && !photo && !song)} />
      </View>
      {cropper}
      <SongPicker visible={pickingSong} onClose={() => setPickingSong(false)} onDone={setSong} initial={song} />
    </Card>
  );
}

const styles = StyleSheet.create({
  thumb: { alignSelf: 'flex-start', minWidth: 84, maxWidth: '100%', overflow: 'hidden' },
});
