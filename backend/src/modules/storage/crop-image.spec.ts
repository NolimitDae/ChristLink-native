import sharp = require('sharp');
import { optimizeImage, parseCrop } from './storage.service';

/** Four 400x300 quadrants: red, green / blue, white. */
const quadrants = () =>
  sharp({ create: { width: 800, height: 600, channels: 3, background: '#ffffff' } }).composite([
    { input: { create: { width: 400, height: 300, channels: 3, background: '#ff0000' } }, left: 0, top: 0 },
    { input: { create: { width: 400, height: 300, channels: 3, background: '#00ff00' } }, left: 400, top: 0 },
    { input: { create: { width: 400, height: 300, channels: 3, background: '#0000ff' } }, left: 0, top: 300 },
  ]);
const pixel = async (img: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * info.channels;
  return [data[i], data[i + 1], data[i + 2]];
};
const looks = (p: number[], want: number[]) => p.every((v, i) => Math.abs(v - want[i]) < 25);

describe('cropping uploads', () => {
  it('keeps only the framed part', async () => {
    const out = (await optimizeImage(await quadrants().png().toBuffer(), 1600, { x: 0.5, y: 0, width: 0.5, height: 0.5 }))!;
    const m = await sharp(out).metadata();
    expect([m.width, m.height]).toEqual([400, 300]);
    expect(looks(await pixel(out, 10, 10), [0, 255, 0])).toBe(true);
    expect(looks(await pixel(out, 390, 290), [0, 255, 0])).toBe(true);
  });

  it('measures the crop on the upright photo, as the phone showed it', async () => {
    // Stored sideways with "rotate 90° clockwise": upright, its top left is the stored bottom left (blue)
    const sideways = await quadrants().jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toBuffer();
    const out = (await optimizeImage(sideways, 1600, { x: 0, y: 0, width: 0.5, height: 0.5 }))!;
    const m = await sharp(out).metadata();
    expect([m.width, m.height]).toEqual([300, 400]);
    expect(looks(await pixel(out, 150, 200), [0, 0, 255])).toBe(true);
  });

  it('fits a whole poster in a wide frame on a darkened copy of itself', async () => {
    const poster = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#ff0000' } }).png().toBuffer();
    const width = (900 * 16) / 9 / 600;
    const out = (await optimizeImage(poster, 1600, { x: 0.5 - width / 2, y: 0, width, height: 1 }))!;
    const m = await sharp(out).metadata();
    expect([m.width, m.height]).toEqual([1600, 900]);
    expect(looks(await pixel(out, 800, 5), [255, 0, 0])).toBe(true);
    expect(looks(await pixel(out, 800, 895), [255, 0, 0])).toBe(true);
    const side = await pixel(out, 60, 450);
    expect(side[0]).toBeGreaterThan(60);
    expect(side[0]).toBeLessThan(200);
  });

  it('shrinks large crops and survives a sliver at the very edge', async () => {
    const big = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#888' } }).jpeg().toBuffer();
    expect((await sharp((await optimizeImage(big, 600, { x: 0.1, y: 0.1, width: 0.6, height: 0.8 }))!).metadata()).width).toBe(600);
    await expect(optimizeImage(big, 600, { x: 0.99, y: 0.99, width: 0.5, height: 0.5 })).resolves.not.toBeNull();
  });

  it('refuses nonsense areas', () => {
    expect(parseCrop(undefined)).toBeUndefined();
    expect(parseCrop(null)).toBeUndefined();
    expect(parseCrop({ x: 0, y: 0, width: 1, height: 1 })).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    for (const bad of ['0,0,1,1', {}, { x: 0, y: 0, width: 0, height: 1 }, { x: 0, y: 0, width: 1e9, height: 1 }, { x: 2, y: 0, width: 1, height: 1 }, { x: NaN, y: 0, width: 1, height: 1 }, { x: '0', y: 0, width: 1, height: 1 }]) {
      expect(() => parseCrop(bad)).toThrow('Invalid crop');
    }
  });
});
