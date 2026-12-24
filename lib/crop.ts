/**
 * Photo framing math shared by the crop screen and its previews. The app never edits pixels: it sends the chosen area
 * with the upload and the server cuts it out (backend/src/modules/storage/storage.service.ts).
 */
export interface Size {
  width: number;
  height: number;
}

/**
 * The part of the photo inside the frame, as fractions of the upright photo. Going below 0 or past 1 means the frame is
 * larger than the photo (whole photo with a soft backdrop).
 */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** `zoom` 1 = the photo just covers the frame; `x`/`y` = how far its centre sits from the frame's centre, in points. */
export interface CropView {
  zoom: number;
  x: number;
  y: number;
}

export const MAX_ZOOM = 5;

export function coverScale(photo: Size, frame: Size): number {
  return Math.max(frame.width / photo.width, frame.height / photo.height);
}

/** Zoom at which the whole photo fits inside the frame (1 when the shapes match). */
export function fitZoom(photo: Size, frame: Size): number {
  return Math.min(frame.width / photo.width, frame.height / photo.height) / coverScale(photo, frame);
}

/** How far the photo can move each way before a gap would open at an edge. */
export function panLimit(photo: Size, frame: Size, zoom: number): { x: number; y: number } {
  const s = coverScale(photo, frame) * zoom;
  return { x: Math.max(0, (photo.width * s - frame.width) / 2), y: Math.max(0, (photo.height * s - frame.height) / 2) };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function clampView(photo: Size, frame: Size, view: CropView, minZoom = 1): CropView {
  const zoom = clamp(view.zoom, minZoom, MAX_ZOOM);
  const max = panLimit(photo, frame, zoom);
  return { zoom, x: clamp(view.x, -max.x, max.x), y: clamp(view.y, -max.y, max.y) };
}

/** Zooms while keeping the point under `from` under `to` (both measured from the frame's centre). */
export function zoomAround(view: CropView, zoom: number, from: { x: number; y: number }, to = from): CropView {
  const k = zoom / view.zoom;
  return { zoom, x: to.x - (from.x - view.x) * k, y: to.y - (from.y - view.y) * k };
}

export function viewToCrop(photo: Size, frame: Size, view: CropView): CropRect {
  const s = coverScale(photo, frame) * view.zoom;
  const w = photo.width * s;
  const h = photo.height * s;
  const width = frame.width / w;
  const height = frame.height / h;
  return { x: 0.5 - view.x / w - width / 2, y: 0.5 - view.y / h - height / 2, width, height };
}

/** The view that shows `crop` again, for re-adjusting a photo. */
export function cropToView(photo: Size, frame: Size, crop: CropRect): CropView {
  const zoom = frame.width / crop.width / (photo.width * coverScale(photo, frame));
  const s = coverScale(photo, frame) * zoom;
  return { zoom, x: (0.5 - crop.x - crop.width / 2) * photo.width * s, y: (0.5 - crop.y - crop.height / 2) * photo.height * s };
}

/** True when the frame is the whole photo, so there is nothing to cut. */
export function isWholePhoto(c: CropRect): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.002;
  return near(c.x, 0) && near(c.y, 0) && near(c.width, 1) && near(c.height, 1);
}

/** The largest frame of a given shape (width / height) inside the space available. */
export function frameFor(ratio: number, space: Size): Size {
  const width = Math.min(space.width, space.height * ratio);
  return { width, height: width / ratio };
}

/** What a photo is for. `ratios` null = the photo's own shape. */
export interface FrameSpec {
  title: string;
  ratios: { label: string; value: number | null }[];
  round?: boolean;
  /** Offer "Fit whole photo", which fills the rest of the frame with a blurred copy. */
  fit?: boolean;
  /** Mark the centre square, which is what the event page shows of a wide cover. */
  squareGuide?: boolean;
}

export const FRAMES = {
  avatar: { title: 'Profile photo', ratios: [{ label: 'Square', value: 1 }], round: true },
  banner: { title: 'Banner', ratios: [{ label: 'Banner', value: 2.6 }], fit: true },
  logo: { title: 'Logo', ratios: [{ label: 'Square', value: 1 }], fit: true },
  cover: { title: 'Event photo', ratios: [{ label: 'Wide', value: 16 / 9 }], fit: true, squareGuide: true },
  photo: {
    title: 'Photo',
    ratios: [
      { label: 'Original', value: null },
      { label: 'Square', value: 1 },
      { label: 'Portrait', value: 4 / 5 },
      { label: 'Wide', value: 16 / 9 },
    ],
  },
} as const satisfies Record<string, FrameSpec>;

export type FrameKind = keyof typeof FRAMES;
