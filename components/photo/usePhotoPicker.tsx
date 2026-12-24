import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Platform } from 'react-native';
import { FRAMES, type CropRect, type FrameKind, type Size } from '../../lib/crop';
import { PickError, pickImage, type PickedImage } from '../host/pickImage';
import { PhotoCropper, type CropRequest } from './PhotoCropper';

/** A chosen photo and how it was framed. `crop` undefined = the whole photo. Send both to the upload functions. */
export interface FramedPhoto extends PickedImage {
  photo: Size;
  crop?: CropRect;
}

// iOS drops a screen that opens while the photo library is still sliding away, so the framing screen waits for it
const LIBRARY_CLOSE_MS = Platform.OS === 'ios' ? 700 : 0;

/** The upright size, as shown on screen (camera photos are often stored sideways). */
function shownSize(img: PickedImage): Promise<Size> {
  return new Promise((resolve, reject) => {
    const stored = () => (img.width > 0 && img.height > 0 ? resolve({ width: img.width, height: img.height }) : reject(new PickError('Could not read that photo. Please try another.')));
    Image.getSize(img.uri, (width, height) => (width > 0 && height > 0 ? resolve({ width, height }) : stored()), stored);
  });
}

/**
 * Choose a photo, then frame it (move, zoom, shape). Render `cropper` in the screen that calls it, inside any sheet that
 * is open. `pick` and `adjust` resolve null when the person cancels.
 */
export function usePhotoPicker() {
  const [request, setRequest] = useState<CropRequest | null>(null);
  const answer = useRef<((r: { crop?: CropRect } | null) => void) | null>(null);

  const finish = useCallback((r: { crop?: CropRect } | null) => {
    setRequest(null);
    answer.current?.(r);
    answer.current = null;
  }, []);
  // Leaving the screen counts as cancelling, so callers never wait forever
  useEffect(() => () => answer.current?.(null), []);

  const adjust = useCallback(async (p: FramedPhoto, kind: FrameKind): Promise<FramedPhoto | null> => {
    answer.current?.(null);
    const r = await new Promise<{ crop?: CropRect } | null>(resolve => {
      answer.current = resolve;
      setRequest({ uri: p.uri, photo: p.photo, spec: FRAMES[kind], crop: p.crop });
    });
    return r && { ...p, crop: r.crop };
  }, []);

  const pick = useCallback(
    async (kind: FrameKind): Promise<FramedPhoto | null> => {
      // The server shrinks photos to 1600 px, so a light compression here only makes the upload quicker
      const img = await pickImage({ quality: 0.6 });
      if (!img) return null;
      const [photo] = await Promise.all([shownSize(img), new Promise(r => setTimeout(r, LIBRARY_CLOSE_MS))]);
      return adjust({ ...img, photo }, kind);
    },
    [adjust],
  );

  const cropper = <PhotoCropper request={request} onCancel={() => finish(null)} onDone={crop => finish({ crop })} />;
  return { pick, adjust, cropper };
}
