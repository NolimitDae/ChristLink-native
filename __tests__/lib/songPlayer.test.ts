/** The shared snippet player: one at a time, plays from the start, stops on its own; expo-audio is mocked. */
type Listener = (s: { isLoaded: boolean; currentTime: number; didJustFinish: boolean }) => void;

const mockPlayer = {
  volume: 1,
  listener: null as Listener | null,
  replace: jest.fn(() => {
    // The new source loads on the next tick
    setTimeout(() => mockPlayer.listener?.({ isLoaded: true, currentTime: 0, didJustFinish: false }), 0);
  }),
  seekTo: jest.fn(async () => undefined),
  play: jest.fn(),
  pause: jest.fn(),
  addListener: jest.fn((_e: string, l: Listener) => {
    mockPlayer.listener = l;
  }),
};
const mockSetAudioMode = jest.fn(async () => undefined);

jest.mock('../../lib/logger', () => ({ logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { getSnippetState, playSnippet, setAudioLoaderForTests, stopSnippet, toggleSnippet } from '../../lib/songPlayer';
import { SNIPPET_MS } from '../../lib/music';

setAudioLoaderForTests(async () => ({ createAudioPlayer: () => mockPlayer, setAudioModeAsync: mockSetAudioMode }) as never);

const song = { preview_url: 'https://audio-ssl.itunes.apple.com/p.m4a', start_ms: 12_000 };

describe('songPlayer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    stopSnippet();
  });

  it('plays from the chosen start with sound in silent mode, never in the background', async () => {
    await playSnippet('post:1', song);
    expect(mockSetAudioMode).toHaveBeenCalledWith(expect.objectContaining({ playsInSilentMode: true, shouldPlayInBackground: false, allowsRecording: false }));
    expect(mockPlayer.replace).toHaveBeenCalledWith({ uri: song.preview_url });
    expect(mockPlayer.seekTo).toHaveBeenCalledWith(12);
    expect(mockPlayer.play).toHaveBeenCalled();
    expect(getSnippetState()).toMatchObject({ key: 'post:1', status: 'playing' });
  });

  it('one at a time: a second card stops the first; toggling the same card stops it', async () => {
    await playSnippet('post:1', song);
    await playSnippet('profile:2', { ...song, start_ms: 0 });
    expect(mockPlayer.pause).toHaveBeenCalled();
    expect(getSnippetState().key).toBe('profile:2');
    stopSnippet('post:1');
    expect(getSnippetState().status).toBe('playing');
    await toggleSnippet('profile:2', song);
    expect(getSnippetState()).toMatchObject({ key: null, status: 'idle' });
  });

  it('fades out and stops after the snippet length', async () => {
    jest.useFakeTimers();
    try {
      const done = playSnippet('event:3', song);
      await jest.advanceTimersByTimeAsync(1);
      await done;
      expect(getSnippetState().status).toBe('playing');
      await jest.advanceTimersByTimeAsync(SNIPPET_MS + 100);
      expect(getSnippetState().status).toBe('idle');
      expect(mockPlayer.volume).toBeLessThan(0.2);
    } finally {
      jest.useRealTimers();
    }
  });
});
