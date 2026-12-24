import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { uploadEventImage } from '../../lib/api';
import { updateChurch } from '../../lib/features';
import { haptic } from '../../lib/haptics';
import type { Church } from '../../lib/types';
import { AppText, Button } from '../ui';
import { errorMessage } from '../host/errors';
import { usePhotoPicker } from '../photo/usePhotoPicker';
import { ChurchLogo } from './ChurchRow';

type Kind = 'logo' | 'banner';
const FIELD = { logo: 'logo_url', banner: 'banner_url' } as const;

/** Logo and banner for a church page. Each change saves right away (separate from the form's Save button). */
export function ChurchImagesEditor({ church, token, onChange }: { church: Church; token: string; onChange?: (c: Church) => void }) {
  const t = useTheme();
  const { showToast } = useToast();
  const [logo, setLogo] = useState(church.logo_url ?? null);
  const [banner, setBanner] = useState(church.banner_url ?? null);
  const [busy, setBusy] = useState<Kind | null>(null);

  const { pick, cropper } = usePhotoPicker();

  const save = async (kind: Kind, url: string | null) => {
    await updateChurch(church.id, { [FIELD[kind]]: url } as Partial<Church>);
    (kind === 'logo' ? setLogo : setBanner)(url);
    onChange?.({ ...church, logo_url: kind === 'logo' ? url : logo, banner_url: kind === 'banner' ? url : banner });
  };

  const choose = async (kind: Kind) => {
    try {
      const img = await pick(kind);
      if (!img) return;
      setBusy(kind);
      const { url } = await uploadEventImage(img.dataUrl, 'cover', token, img.crop);
      await save(kind, url);
      haptic.success();
      showToast(kind === 'logo' ? 'Logo updated' : 'Banner updated', 'success');
    } catch (err) {
      showToast(errorMessage(err, 'Upload failed'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (kind: Kind) => {
    try {
      setBusy(kind);
      await save(kind, null);
    } catch (err) {
      showToast(errorMessage(err, 'Could not remove it'), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: t.space.md }}>
      {cropper}
      <View style={{ gap: t.space.xs }}>
        <AppText variant="label">Banner</AppText>
        <View style={[styles.banner, { backgroundColor: t.c.surface2, borderRadius: t.radius.lg, borderColor: t.c.border }]}>
          {banner ? (
            <Image source={{ uri: banner }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel="Church banner" />
          ) : (
            <AppText variant="callout" tone="faint" align="center">
              A wide photo of your church or congregation. Shown across the top of your page.
            </AppText>
          )}
        </View>
        <View style={styles.row}>
          <Button title={banner ? 'Change banner' : 'Add banner'} icon="image-outline" variant="secondary" size="sm" loading={busy === 'banner'} onPress={() => choose('banner')} />
          {banner ? <Button title="Remove" variant="ghost" size="sm" disabled={busy !== null} onPress={() => remove('banner')} /> : null}
        </View>
      </View>

      <View style={[styles.row, { gap: t.space.md }]}>
        <ChurchLogo church={{ name: church.name, logo_url: logo }} size={64} />
        <View style={{ flex: 1, gap: t.space.xs }}>
          <AppText variant="label">Logo</AppText>
          <View style={styles.row}>
            <Button title={logo ? 'Change logo' : 'Add logo'} icon="image-outline" variant="secondary" size="sm" loading={busy === 'logo'} onPress={() => choose('logo')} />
            {logo ? <Button title="Remove" variant="ghost" size="sm" disabled={busy !== null} onPress={() => remove('logo')} /> : null}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { aspectRatio: 2.6, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', padding: 16, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
});
