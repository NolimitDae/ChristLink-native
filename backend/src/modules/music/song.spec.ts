import { Prisma } from '../../../prisma/generated/client';
import { isAppleUrl, parseSong } from './song';
import { normalizeQuery, trimResults } from './music.service';

const SONG = {
  title: 'Goodness of God',
  artist: 'Bethel Music',
  artwork_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music/x/600x600bb.jpg',
  preview_url: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview/x.m4a',
  apple_url: 'https://music.apple.com/us/album/goodness-of-god/1?i=2',
  start_ms: 12000,
};

describe('isAppleUrl', () => {
  it('accepts Apple and mzstatic hosts on a dot boundary only', () => {
    expect(isAppleUrl('https://music.apple.com/x')).toBe(true);
    expect(isAppleUrl('https://apple.com/x')).toBe(true);
    expect(isAppleUrl('http://a1.mzstatic.com/x.jpg')).toBe(true);
    expect(isAppleUrl('https://evilapple.com/x')).toBe(false);
    expect(isAppleUrl('https://apple.com.evil.net/x')).toBe(false);
    expect(isAppleUrl('https://user@music.apple.com/x')).toBe(false);
    expect(isAppleUrl('https://music.apple.com:8443/x')).toBe(false);
    expect(isAppleUrl('javascript:alert(1)//apple.com')).toBe(false);
    expect(isAppleUrl('ftp://music.apple.com/x')).toBe(false);
    expect(isAppleUrl(`https://music.apple.com/${'a'.repeat(1001)}`)).toBe(false);
    expect(isAppleUrl(5)).toBe(false);
  });
});

describe('parseSong', () => {
  it('keeps only known keys and cleans text', () => {
    expect(parseSong({ ...SONG, title: ' <b>Goodness</b> of God ', extra: 'x' })).toEqual({ ...SONG, title: 'Goodness of God' });
  });

  it('undefined leaves it, null removes it', () => {
    expect(parseSong(undefined)).toBeUndefined();
    expect(parseSong(null)).toBe(Prisma.DbNull);
  });

  it('defaults start_ms to 0 and keeps it inside the preview', () => {
    const { start_ms: _s, ...noStart } = SONG;
    expect(parseSong(noStart)).toMatchObject({ start_ms: 0 });
    expect(() => parseSong({ ...SONG, start_ms: 25001 })).toThrow('start_ms');
    expect(() => parseSong({ ...SONG, start_ms: -1 })).toThrow('start_ms');
    expect(() => parseSong({ ...SONG, start_ms: 1.5 })).toThrow('start_ms');
    expect(() => parseSong({ ...SONG, start_ms: '100' })).toThrow('start_ms');
  });

  it('rejects other hosts, missing text and bad shapes', () => {
    expect(() => parseSong({ ...SONG, preview_url: 'https://evil.example/x.m4a' })).toThrow('preview_url');
    expect(() => parseSong({ ...SONG, artwork_url: 'https://evil.example/x.jpg' })).toThrow('artwork_url');
    expect(() => parseSong({ ...SONG, apple_url: 'https://open.spotify.com/x' })).toThrow('apple_url');
    expect(() => parseSong({ ...SONG, title: '  ' })).toThrow('title');
    expect(() => parseSong({ ...SONG, artist: 'x'.repeat(201) })).toThrow('artist');
    expect(() => parseSong('song')).toThrow('object');
    expect(() => parseSong([SONG])).toThrow('object');
  });
});

describe('music search helpers', () => {
  it('normalizes the query for the cache key', () => {
    expect(normalizeQuery('  Way   Maker ')).toBe('way maker');
    expect(normalizeQuery(undefined)).toBe('');
    expect(normalizeQuery('x'.repeat(300))).toHaveLength(100);
  });

  it('trims iTunes results, upgrades artwork and drops tracks without an Apple preview', () => {
    const out = trimResults([
      {
        trackId: 1,
        trackName: 'Way Maker',
        artistName: 'Leeland',
        collectionName: 'Better Word',
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg',
        previewUrl: 'https://audio-ssl.itunes.apple.com/p.m4a',
        trackViewUrl: 'https://music.apple.com/us/album/x?i=1',
      },
      { trackId: 2, trackName: 'No preview', artistName: 'A', artworkUrl100: 'https://a.mzstatic.com/100x100bb.jpg', trackViewUrl: 'https://music.apple.com/x' },
      { trackId: 3, trackName: 'Elsewhere', artistName: 'A', artworkUrl100: 'https://a.mzstatic.com/100x100bb.jpg', previewUrl: 'https://cdn.example/p.m4a', trackViewUrl: 'https://music.apple.com/x' },
    ]);
    expect(out).toEqual([
      {
        id: '1',
        title: 'Way Maker',
        artist: 'Leeland',
        album: 'Better Word',
        artwork_url: 'https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg',
        preview_url: 'https://audio-ssl.itunes.apple.com/p.m4a',
        apple_url: 'https://music.apple.com/us/album/x?i=1',
        preview_ms: 30000,
      },
    ]);
  });
});
