import { clampStart, cleanSong, formatClock, listenOptions, songFromResult, MAX_START_MS } from '../../lib/music';
import { draftFromEvent, draftToPayload, emptyDraft } from '../../components/host/eventDraft';
import type { Event, Song } from '../../lib/types';

const SONG: Song = {
  title: 'Way Maker',
  artist: 'Leeland',
  artwork_url: 'https://is1-ssl.mzstatic.com/a/600x600bb.jpg',
  preview_url: 'https://audio-ssl.itunes.apple.com/p.m4a',
  apple_url: 'https://music.apple.com/us/album/x?i=42',
  start_ms: 12000,
};

describe('music helpers', () => {
  it('keeps the start inside the preview, in half-second steps', () => {
    expect(clampStart(-5)).toBe(0);
    expect(clampStart(12_340)).toBe(12_500);
    expect(clampStart(29_000)).toBe(MAX_START_MS);
    expect(clampStart(NaN)).toBe(0);
  });

  it('formats a clock', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(12_900)).toBe('0:12');
    expect(formatClock(75_000)).toBe('1:15');
  });

  it('turns a search result into a song with only the stored fields', () => {
    const song = songFromResult({ ...SONG, id: '42', album: 'Better Word', preview_ms: 30000 }, 8_000);
    expect(song).toEqual({ ...SONG, start_ms: 8_000 });
    expect(cleanSong({ ...SONG, extra: 'x' } as Song)).toEqual(SONG);
  });

  it('links each platform: Apple directly, the others as a search', () => {
    const opts = listenOptions(SONG);
    expect(opts.map(o => o.label)).toEqual(['Apple Music', 'Spotify', 'YouTube Music', 'YouTube']);
    expect(opts[0].url).toBe(SONG.apple_url);
    expect(opts[1].url).toBe('https://open.spotify.com/search/Way%20Maker%20Leeland');
    expect(opts[2].url).toBe('https://music.youtube.com/search?q=Way%20Maker%20Leeland');
    expect(opts[3].url).toBe('https://www.youtube.com/results?search_query=Way%20Maker%20Leeland');
    expect(listenOptions({ ...SONG, title: 'A&B', artist: 'C/D' })[1].url).toBe('https://open.spotify.com/search/A%26B%20C%2FD');
  });
});

describe('event draft song', () => {
  it('is null by default and always sent, so an edit can remove it', () => {
    expect(emptyDraft().song).toBeNull();
    expect(draftToPayload({ ...emptyDraft(), name: 'Night' }).song).toBeNull();
    expect(draftToPayload({ ...emptyDraft(), name: 'Night', song: SONG }).song).toEqual(SONG);
  });

  it('reads the song back from an event', () => {
    const ev = { id: 'e1', name: 'Night', format: 'online', is_paid: false, song: SONG } as unknown as Event;
    expect(draftFromEvent(ev).song).toEqual(SONG);
  });
});
