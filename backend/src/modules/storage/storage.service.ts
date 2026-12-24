import { BadRequestException, Injectable, Logger, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import sharp = require('sharp');
import appConfig from '../../config/app.config';

/** Longest edge kept per upload kind; phones send 3–12 MP photos that no screen here needs. */
const MAX_EDGE: Record<string, number> = { avatars: 600 };
const DEFAULT_MAX_EDGE = 1600;

/** The part of the upright photo to keep, as fractions; below 0 or past 1 = a frame larger than the photo (app: lib/crop.ts). */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Trust boundary: undefined when no crop was sent; 400 when it isn't a sensible area of the photo. */
export function parseCrop(crop: unknown): CropRect | undefined {
  if (crop === undefined || crop === null) return undefined;
  const { x, y, width, height } = (typeof crop === 'object' ? crop : {}) as Record<string, unknown>;
  const all = [x, y, width, height];
  if (!all.every((n): n is number => typeof n === 'number' && Number.isFinite(n))) throw new BadRequestException('Invalid crop.');
  const [cx, cy, w, h] = all as number[];
  const overlaps = cx < 1 && cy < 1 && cx + w > 0 && cy + h > 0;
  if (w < 0.005 || h < 0.005 || w > 20 || h > 20 || !overlaps) throw new BadRequestException('Invalid crop.');
  return { x: cx, y: cy, width: w, height: h };
}

/** Cuts out the framed part. Where the frame goes past the photo, the gap is filled with a dark, blurred copy of it. */
async function cropImage(input: Buffer, maxEdge: number, c: CropRect): Promise<Buffer> {
  const { autoOrient: full } = await sharp(input, { failOn: 'none' }).metadata();
  const [W, H] = [full.width, full.height];
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  const left = Math.min(W - 1, Math.round(clamp(c.x, 1) * W));
  const top = Math.min(H - 1, Math.round(clamp(c.y, 1) * H));
  const width = Math.max(1, Math.round(clamp(c.x + c.width, 1) * W) - left);
  const height = Math.max(1, Math.round(clamp(c.y + c.height, 1) * H) - top);
  const part = sharp(input, { failOn: 'none' }).rotate().extract({ left, top, width, height });

  const inside = c.x >= -0.002 && c.y >= -0.002 && c.x + c.width <= 1.002 && c.y + c.height <= 1.002;
  if (inside) {
    return part.resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  }

  const scale = Math.min(1, maxEdge / Math.max(c.width * W, c.height * H));
  const outW = Math.max(1, Math.round(c.width * W * scale));
  const outH = Math.max(1, Math.round(c.height * H * scale));
  const partW = Math.min(outW, Math.max(1, Math.round(width * scale)));
  const partH = Math.min(outH, Math.max(1, Math.round(height * scale)));
  const [front, back] = await Promise.all([
    part.resize(partW, partH, { fit: 'fill' }).png().toBuffer(),
    sharp(input, { failOn: 'none' })
      .rotate()
      .resize(outW, outH, { fit: 'cover' })
      .flatten({ background: '#1A1612' })
      .blur(Math.max(4, Math.max(outW, outH) / 40))
      .modulate({ brightness: 0.5 })
      .toBuffer(),
  ]);
  const at = (offset: number, size: number, out: number, piece: number) => Math.min(out - piece, Math.max(0, Math.round(-Math.min(0, offset) * size * scale)));
  return sharp(back)
    .composite([{ input: front, left: at(c.x, W, outW, partW), top: at(c.y, H, outH, partH) }])
    .webp({ quality: 80 })
    .toBuffer();
}

/**
 * Re-encodes a public image as WebP at most `maxEdge` px on its longest side (EXIF rotation applied, metadata
 * stripped). Returns null when it can't (e.g. HEIC without a decoder), so the original is stored instead.
 */
export async function optimizeImage(input: Buffer, maxEdge: number, crop?: CropRect): Promise<Buffer | null> {
  try {
    if (crop) return await cropImage(input, maxEdge, crop);
    return await sharp(input, { failOn: 'none' })
      .rotate()
      .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}

const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

export interface PutDataUrlOptions {
  maxBytes?: number;
  /** Allowed mime types; defaults to jpeg, png, webp, heic. */
  allowed?: string[];
  /** The framed area, straight from the request body (checked by parseCrop). */
  crop?: unknown;
}

/** Photos arrive uncropped at full resolution; what's stored is at most MAX_EDGE. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Cloudflare R2 through the S3 API. Public files are served from R2_PUBLIC_URL. */
@Injectable()
export class StorageService {
  private client?: S3Client;
  private readonly log = new Logger('Storage');

  private s3(): S3Client {
    const r2 = appConfig().r2;
    if (!r2.account_id || !r2.access_key_id || !r2.secret_access_key || !r2.bucket) {
      throw new Error('R2 storage is not configured (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET)');
    }
    this.client ??= new S3Client({
      region: 'auto',
      endpoint: `https://${r2.account_id}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: r2.access_key_id, secretAccessKey: r2.secret_access_key },
    });
    return this.client;
  }

  /** Validates a `data:<mime>;base64,...` upload and stores it at `<prefix>/<ownerId>/<uuid>.<ext>`. Returns the public URL. */
  async putDataUrl(prefix: string, ownerId: string, dataUrl: unknown, opts: PutDataUrlOptions = {}): Promise<string> {
    // Without the public address the file would be stored but its saved link would be broken ("undefined/…")
    if (!appConfig().r2.public_url) {
      this.log.error('R2_PUBLIC_URL is not set; refusing a public upload');
      throw new ServiceUnavailableException('Photo uploads are unavailable right now. Please try again later.');
    }
    const crop = parseCrop(opts.crop);
    const parsed = parseDataUrl(dataUrl, { maxBytes: MAX_UPLOAD_BYTES, ...opts });
    // Smaller, faster images: WebP, resized for how they're shown. Falls back to the original on any failure.
    const webp = await optimizeImage(parsed.buffer, MAX_EDGE[prefix] ?? DEFAULT_MAX_EDGE, crop);
    // Storing it unframed would show parts the person cut out
    if (!webp && crop) throw new BadRequestException('Could not read that photo. Please try another.');
    if (!webp) this.log.warn(`Stored ${parsed.type} as uploaded (could not convert to WebP)`);
    const { buffer, type } = webp ? { buffer: webp, type: 'image/webp' } : parsed;
    const key = `${prefix}/${ownerId}/${randomUUID()}.${IMAGE_TYPES[type] ?? type.split('/')[1]}`;
    await this.put(key, buffer, type, 'public, max-age=31536000, immutable');
    return `${appConfig().r2.public_url}/${key}`;
  }

  /** Stores a file that is only readable through signedGetUrl (e.g. `private/id-docs/...`). Returns the key. */
  async putPrivate(key: string, buffer: Buffer, type: string): Promise<string> {
    await this.put(key, buffer, type, 'private, no-store');
    return key;
  }

  async signedGetUrl(key: string, seconds = 300): Promise<string> {
    return getSignedUrl(this.s3(), new GetObjectCommand({ Bucket: appConfig().r2.bucket, Key: key }), {
      expiresIn: seconds,
    });
  }

  private async put(key: string, body: Buffer, type: string, cacheControl: string) {
    await this.s3().send(
      new PutObjectCommand({
        Bucket: appConfig().r2.bucket,
        Key: key,
        Body: body,
        ContentType: type,
        CacheControl: cacheControl,
      }),
    );
  }
}

/**
 * True when `url` is a file this API stored for `ownerId` under `prefix` (`<R2_PUBLIC_URL>/<prefix>/<ownerId>/<file>`),
 * so a saved image can't point at another site or at someone else's upload.
 */
export function isOwnUpload(url: unknown, prefix: string, ownerId: string): url is string {
  const base = appConfig().r2.public_url;
  if (!base || typeof url !== 'string' || url.length > 1000) return false;
  const start = `${base}/${prefix}/${ownerId}/`;
  return url.startsWith(start) && /^[\w-]+\.[a-z0-9]{2,5}$/i.test(url.slice(start.length));
}

const mb = (bytes: number) => `${Math.round(bytes / 1048576)}MB`;

/** Trust boundary: checks the declared type against the allow-list, the size, and the file's magic bytes. */
export function parseDataUrl(
  dataUrl: unknown,
  { maxBytes = 5 * 1024 * 1024, allowed = Object.keys(IMAGE_TYPES) }: PutDataUrlOptions = {},
) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) throw new BadRequestException('Invalid image data.');
  const match = dataUrl.match(/^data:([\w/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) throw new BadRequestException('Bad data URL format.');
  const type = match[1].toLowerCase();
  if (!allowed.includes(type)) throw new BadRequestException('Unsupported file type.');
  // Reject before decoding a huge string: base64 is 4 chars per 3 bytes
  if (match[2].length * 0.75 > maxBytes + 3) throw new PayloadTooLargeException(`File must be under ${mb(maxBytes)}.`);
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length) throw new BadRequestException('Invalid image data.');
  if (buffer.length > maxBytes) throw new PayloadTooLargeException(`File must be under ${mb(maxBytes)}.`);
  if (matchesMagicBytes(type, buffer)) return { buffer, type };
  // iOS often labels a photo with its library format (HEIC, PNG) while sending the JPEG it re-encoded: trust the bytes
  // when they are another allowed type
  const actual = allowed.find(t => t !== type && t in IMAGE_TYPES && matchesMagicBytes(t, buffer));
  if (!actual) throw new BadRequestException('File content does not match its type.');
  return { buffer, type: actual };
}

function matchesMagicBytes(type: string, b: Buffer): boolean {
  switch (type) {
    case 'image/jpeg':
      return b[0] === 0xff && b[1] === 0xd8;
    case 'image/png':
      return b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    case 'image/webp':
      return b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP';
    case 'image/heic':
      return b.subarray(4, 8).toString('ascii') === 'ftyp';
    default:
      return true;
  }
}
