import sharp = require('sharp');
import { coverAllowed, darkenForWhiteText, fetchCover, passArt } from './pass-art';

const R2 = 'https://files.example.com';

describe('pass art', () => {
  it('fetches covers only from our storage and Unsplash, over https', () => {
    expect(coverAllowed('https://files.example.com/events/a.jpg', R2)).toBe(true);
    expect(coverAllowed('https://images.unsplash.com/photo-1?w=900', R2)).toBe(true);
    expect(coverAllowed('http://files.example.com/a.jpg', R2)).toBe(false);
    expect(coverAllowed('https://files.example.com.evil.com/a.jpg', R2)).toBe(false);
    expect(coverAllowed('https://169.254.169.254/latest', R2)).toBe(false);
    expect(coverAllowed('https://files.example.com/a.jpg', undefined)).toBe(false);
    expect(coverAllowed(null, R2)).toBe(false);
  });

  it('gives up quietly on a bad response', async () => {
    const notImage = (async () => new Response('hi', { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    expect(await fetchCover('https://files.example.com/a.jpg', R2, notImage)).toBeNull();
    const boom = (async () => {
      throw new Error('timeout');
    }) as unknown as typeof fetch;
    expect(await fetchCover('https://files.example.com/a.jpg', R2, boom)).toBeNull();
    const never = jest.fn() as unknown as typeof fetch;
    expect(await fetchCover('https://elsewhere.com/a.jpg', R2, never)).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });

  it('darkens bright colors until white text reads on them', () => {
    expect(darkenForWhiteText(20, 20, 20)).toBe('rgb(20, 20, 20)');
    const [r, g, b] = darkenForWhiteText(250, 220, 120).match(/\d+/g)!.map(Number);
    expect(r).toBeLessThan(170);
    expect(g).toBeLessThan(150);
    expect(b).toBeLessThan(90);
  });

  it('makes a blurred-background pass from a cover', async () => {
    const cover = await sharp({ create: { width: 800, height: 500, channels: 3, background: { r: 200, g: 90, b: 40 } } }).jpeg().toBuffer();
    const art = await passArt(cover);
    expect(art).not.toBeNull();
    expect(Object.keys(art!.files).sort()).toEqual([
      'background.png', 'background@2x.png', 'background@3x.png', 'thumbnail.png', 'thumbnail@2x.png', 'thumbnail@3x.png',
    ]);
    expect(await sharp(art!.files['thumbnail@2x.png']).metadata()).toMatchObject({ width: 120, height: 180 });
    expect(art!.backgroundColor).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    expect(await passArt(Buffer.from('not an image'))).toBeNull();
  });
});
