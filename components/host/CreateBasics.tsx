import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { makeStyles, useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { uploadEventImage } from '../../lib/api';
import { AGE_GROUPS, EVENT_TYPES } from '../../lib/constants';
import { AppText, Button, Chip, Field, IconButton, ListRow } from '../ui';
import { SongCard } from '../music/SongCard';
import { SongPicker } from '../music/SongPicker';
import { errorMessage } from './errors';
import type { StepProps } from './eventDraft';
import { usePhotoPicker, type FramedPhoto } from '../photo/usePhotoPicker';
import { PollEditor } from '../event/EventPolls';

const TYPES = EVENT_TYPES.filter(x => x !== 'All');
const MAX_GALLERY = 6;

export function Label({ children, hint }: { children: string; hint?: string }) {
  return (
    <View style={{ gap: 2, marginBottom: 8 }}>
      <AppText variant="overline" tone="muted">
        {children}
      </AppText>
      {hint ? (
        <AppText variant="caption" tone="faint">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

export function ChipWrap<T extends string>({ options, value, onChange, labels }: { options: readonly T[]; value: T; onChange: (v: T) => void; labels?: Partial<Record<T, string>> }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map(o => (
        <Chip key={o} label={labels?.[o] ?? o} selected={o === value} onPress={() => onChange(o)} />
      ))}
    </View>
  );
}

export function CreateBasics({ draft, update, errors, token, editing }: StepProps & { token: string }) {
  const t = useTheme();
  const s = useStyles();
  const { showToast } = useToast();
  const [coverBusy, setCoverBusy] = useState(false);
  const [galleryBusy, setGalleryBusy] = useState(false);
  const [pickingSong, setPickingSong] = useState(false);

  const { pick, adjust, cropper } = usePhotoPicker();
  /** The cover chosen on this visit, uncropped, so it can be reframed without choosing it again. */
  const [coverPhoto, setCoverPhoto] = useState<{ photo: FramedPhoto; url: string } | null>(null);
  const reframe = coverPhoto && coverPhoto.url === draft.cover_url ? coverPhoto.photo : null;

  const addCover = async (again?: FramedPhoto | null) => {
    try {
      const img = await (again ? adjust(again, 'cover') : pick('cover'));
      if (!img) return;
      setCoverBusy(true);
      const { url } = await uploadEventImage(img.dataUrl, 'cover', token, img.crop);
      setCoverPhoto({ photo: img, url });
      update({ cover_url: url });
    } catch (err) {
      showToast(errorMessage(err, 'Cover upload failed'), 'error');
    } finally {
      setCoverBusy(false);
    }
  };

  const addGallery = async () => {
    try {
      const img = await pick('photo');
      if (!img) return;
      setGalleryBusy(true);
      const { url } = await uploadEventImage(img.dataUrl, 'gallery', token, img.crop);
      update({ gallery_urls: [...draft.gallery_urls, url].slice(0, MAX_GALLERY) });
    } catch (err) {
      showToast(errorMessage(err, 'Photo upload failed'), 'error');
    } finally {
      setGalleryBusy(false);
    }
  };

  return (
    <View style={{ gap: t.space.lg }}>
      <View>
        <Label>Event type</Label>
        <ChipWrap options={TYPES} value={draft.event_type as (typeof TYPES)[number]} onChange={v => update({ event_type: v })} />
      </View>

      <Field
        label="Event name"
        value={draft.name}
        onChangeText={name => update({ name })}
        placeholder="Friday Night Worship"
        maxLength={120}
        error={errors.name}
        returnKeyType="next"
      />
      <Field
        label="Description"
        value={draft.description}
        onChangeText={description => update({ description })}
        placeholder="What should guests expect? Who is it for?"
        multiline
        maxLength={2000}
        error={errors.description}
        hint={`${draft.description.length}/2000`}
      />

      <View>
        <Label>Age group</Label>
        <ChipWrap options={AGE_GROUPS} value={draft.age_group as (typeof AGE_GROUPS)[number]} onChange={v => update({ age_group: v })} />
      </View>

      <View>
        <Label hint="Any photo or poster works: you choose what shows after picking it.">Cover photo</Label>
        <Pressable
          onPress={() => addCover()}
          disabled={coverBusy}
          accessibilityRole="button"
          accessibilityLabel={draft.cover_url ? 'Change cover photo' : 'Add cover photo'}
          style={({ pressed }) => [s.cover, { opacity: pressed ? 0.85 : 1 }]}
        >
          {draft.cover_url ? (
            <Image source={{ uri: draft.cover_url }} style={s.coverImg} resizeMode="cover" accessibilityIgnoresInvertColors />
          ) : (
            <View style={s.coverEmpty}>
              <Ionicons name="image-outline" size={28} color={t.c.goldText} />
              <AppText variant="callout" tone="muted">
                Add cover photo
              </AppText>
            </View>
          )}
          {coverBusy ? (
            <View style={s.busy}>
              <ActivityIndicator color={t.c.gold} accessibilityLabel="Uploading" />
            </View>
          ) : null}
        </Pressable>
        {draft.cover_url ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            {reframe ? <Button title="Adjust framing" icon="crop-outline" variant="secondary" size="sm" disabled={coverBusy} onPress={() => addCover(reframe)} /> : null}
            <Button title="Remove cover" variant="ghost" size="sm" disabled={coverBusy} onPress={() => update({ cover_url: null })} />
          </View>
        ) : null}
      </View>

      <View>
        <Label hint={`Up to ${MAX_GALLERY} photos from past gatherings.`}>Gallery</Label>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {draft.gallery_urls.map(url => (
            <View key={url}>
              <Image source={{ uri: url }} style={s.thumb} accessibilityIgnoresInvertColors />
              <IconButton
                icon="close"
                label="Remove photo"
                size={26}
                tone="glass"
                style={s.thumbRemove}
                onPress={() => update({ gallery_urls: draft.gallery_urls.filter(u => u !== url) })}
              />
            </View>
          ))}
          {draft.gallery_urls.length < MAX_GALLERY ? (
            <Pressable onPress={addGallery} disabled={galleryBusy} accessibilityRole="button" accessibilityLabel="Add gallery photo" style={[s.thumb, s.addThumb]}>
              {galleryBusy ? <ActivityIndicator color={t.c.gold} /> : <Ionicons name="add" size={26} color={t.c.goldText} />}
            </Pressable>
          ) : null}
        </ScrollView>
      </View>

      <View style={{ gap: 8 }}>
        <Label>Song</Label>
        {draft.song ? <SongCard song={draft.song} playKey="event-draft" onRemove={() => update({ song: null })} /> : null}
        <Button
          title={draft.song ? 'Change song' : 'Choose a song'}
          icon="musical-notes-outline"
          variant="secondary"
          size="sm"
          onPress={() => setPickingSong(true)}
          style={{ alignSelf: 'flex-start' }}
        />
        {cropper}
        <SongPicker visible={pickingSong} onClose={() => setPickingSong(false)} onDone={song => update({ song })} initial={draft.song} title="Event song" />
      </View>

      <View style={s.group}>
        <ListRow
          icon="chatbubbles-outline"
          title="Event forum"
          subtitle="Let guests chat and ask questions before the event"
          toggle={draft.forum_enabled}
          onToggle={forum_enabled => update({ forum_enabled })}
          last={editing}
        />
        {editing ? null : (
          <ListRow
            icon="stats-chart-outline"
            title="Add a poll"
            subtitle="Ask guests a question, like which topic to cover"
            toggle={draft.poll_on}
            onToggle={poll_on => update({ poll_on })}
            last
          />
        )}
      </View>
      {draft.poll_on && !editing ? (
        <PollEditor
          question={draft.poll_question}
          options={draft.poll_options}
          onChange={p => update({ poll_question: p.question, poll_options: p.options })}
          error={errors.poll}
        />
      ) : null}
      {editing ? (
        <AppText variant="caption" tone="faint">
          Add or manage polls on the event page.
        </AppText>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(t => ({
  cover: { aspectRatio: 16 / 9, borderRadius: t.radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: t.c.border, backgroundColor: t.c.surface },
  coverImg: { width: '100%', height: '100%' },
  coverEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, borderStyle: 'dashed', borderWidth: 1.5, borderColor: t.c.goldHairline, borderRadius: t.radius.lg },
  busy: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.overlay },
  thumb: { width: 84, height: 84, borderRadius: t.radius.md, backgroundColor: t.c.surface2 },
  addThumb: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.c.goldHairline },
  thumbRemove: { position: 'absolute', top: 4, right: 4 },
  group: { backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.c.border, paddingHorizontal: 14 },
}));
