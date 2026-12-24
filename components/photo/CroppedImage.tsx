import React from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import type { CropRect } from '../../lib/crop';

/** Shows the chosen part of a photo that hasn't been uploaded yet, `height` tall and in the crop's own shape. */
export function CroppedImage({ uri, photo, crop, height, label, style }: {
  uri: string;
  photo: { width: number; height: number };
  crop?: CropRect;
  height: number;
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
  const c = crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const fullH = height / c.height;
  const fullW = (fullH * photo.width) / photo.height;
  return (
    <View style={[{ height, width: fullW * c.width, overflow: 'hidden' }, style]} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Image
        source={{ uri }}
        style={{ position: 'absolute', width: fullW, height: fullH, left: -c.x * fullW, top: -c.y * fullH }}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}
