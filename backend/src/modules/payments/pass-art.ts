import sharp = require('sharp');

/** Where event covers may be fetched from for a pass: our own storage, and the stock photos the app offers. */
export function coverAllowed(url: string | null | undefined, storagePublicUrl: string | null | undefined): boolean {
  if (!url) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  if (u.hostname === 'images.unsplash.com') return true;
  if (!storagePublicUrl) return false;
  try {
    const own = new URL(storagePublicUrl);
    return u.hostname === own.hostname && u.pathname.startsWith(own.pathname.replace(/\/?$/, '/'));
  } catch {
    return false;
  }
}

const MAX_COVER_BYTES = 10 * 1024 * 1024;

/** The cover image, or null when it's missing, not allowed, too big or slow (the pass then uses plain colors). */
export async function fetchCover(
  url: string | null | undefined,
  storagePublicUrl: string | null | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<Buffer | null> {
  if (!url || !coverAllowed(url, storagePublicUrl)) return null;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(4000), redirect: 'error' });
    if (!res.ok || !(res.headers.get('content-type') || '').startsWith('image/')) return null;
    if (Number(res.headers.get('content-length') || 0) > MAX_COVER_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 0 && buf.length <= MAX_COVER_BYTES ? buf : null;
  } catch {
    return null;
  }
}

export interface PassArt {
  /** pass.json backgroundColor: the photo's main color, darkened so white text reads on it. */
  backgroundColor: string;
  files: Record<string, Buffer>;
}

/** rgb() darkened until white text has at least 4.5:1 contrast on it. */
export function darkenForWhiteText(r: number, g: number, b: number): string {
  const lum = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  let k = 1;
  for (let i = 0; i < 40; i++) {
    const L = 0.2126 * lum(r * k) + 0.7152 * lum(g * k) + 0.0722 * lum(b * k);
    if (1.05 / (L + 0.05) >= 4.5) break;
    k *= 0.92;
  }
  return `rgb(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k)})`;
}

/**
 * Design B ("event colors"): the cover as the pass background (Wallet blurs it), a small poster beside the title,
 * and the photo's own color behind the text. Null when the image can't be read.
 */
export async function passArt(cover: Buffer): Promise<PassArt | null> {
  try {
    const img = sharp(cover, { failOn: 'error', limitInputPixels: 40_000_000 }).rotate();
    const { dominant } = await img.clone().stats();
    // Background: Wallet blurs it and lays the fields on top, so dim it a little for the white text
    const bg = (w: number, h: number) =>
      img.clone().resize(w, h, { fit: 'cover' }).modulate({ brightness: 0.7, saturation: 1.15 }).png().toBuffer();
    // Thumbnail: up to 90×90 pt, 2:3 like a poster
    const thumb = (w: number, h: number) => img.clone().resize(w, h, { fit: 'cover' }).png().toBuffer();
    const [b1, b2, b3, t1, t2, t3] = await Promise.all([bg(180, 220), bg(360, 440), bg(540, 660), thumb(60, 90), thumb(120, 180), thumb(180, 270)]);
    return {
      backgroundColor: darkenForWhiteText(dominant.r, dominant.g, dominant.b),
      files: {
        'background.png': b1,
        'background@2x.png': b2,
        'background@3x.png': b3,
        'thumbnail.png': t1,
        'thumbnail@2x.png': t2,
        'thumbnail@3x.png': t3,
      },
    };
  } catch {
    return null;
  }
}
