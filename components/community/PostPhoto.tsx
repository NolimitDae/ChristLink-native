import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GalleryViewer } from '../event/GalleryStrip';

/** Tall photos are cropped to 4:5 and wide ones to 1.91:1, so one post never fills the whole feed. */
const MIN_RATIO = 0.8;
const MAX_RATIO = 1.91;

export function clampRatio(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 4 / 3;
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, width / height));
}

/** The photo on a Community post: rounded, shown at its own shape (within limits); tap opens it full screen. */
export function PostPhoto({ uri, label = 'Post photo' }: { uri: string; label?: string }) {
  const t = useTheme();
  const [ratio, setRatio] = useState(4 / 3);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    Image.getSize(
      uri,
      (w, h) => live && setRatio(clampRatio(w, h)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [uri]);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="imagebutton"
        accessibilityLabel={label}
        accessibilityHint="Opens the photo full screen"
        style={({ pressed }) => [
          styles.frame,
          { aspectRatio: ratio, borderRadius: t.radius.md, backgroundColor: t.c.surface2, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
      </Pressable>
      <GalleryViewer urls={[uri]} index={open ? 0 : null} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', overflow: 'hidden' },
});
