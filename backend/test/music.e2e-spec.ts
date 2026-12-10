import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import request = require('supertest');
import Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import { configureApi } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import { REDIS } from '../src/redis';

const SONG = {
  title: 'Goodness of God',
  artist: 'Bethel Music',
  artwork_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music/x/600x600bb.jpg',
  preview_url: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview/x.m4a',
  apple_url: 'https://music.apple.com/us/album/goodness-of-god/1?i=2',
  start_ms: 12000,
};

const ITUNES = {
  resultCount: 2,
  results: [
    {
      trackId: 42,
      trackName: 'Way Maker',
      artistName: 'Leeland',
      collectionName: 'Better Word',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg',
      previewUrl: 'https://audio-ssl.itunes.apple.com/p.m4a',
      trackViewUrl: 'https://music.apple.com/us/album/x?i=42',
      trackTimeMillis: 300000,
    },
    { trackId: 43, trackName: 'No preview', artistName: 'X', artworkUrl100: 'https://a.mzstatic.com/100x100bb.jpg' },
  ],
};

describe('Music: song search and songs on posts, profiles, events (e2e)', () => {
  let app: NestExpressApplication;
  let http: ReturnType<typeof request>;
  let prisma: PrismaService;
  let fetchMock: jest.SpyInstance;
  const users: Record<string, { id: string; auth: string }> = {};
  const as = (key: string) => ({ Authorization: users[key].auth });

  beforeAll(async () => {
    // No network in tests: Apple's search answers from ITUNES, geocoding finds nothing
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation(async (input) =>
      String(input).startsWith('https://itunes.apple.com/') ? new Response(JSON.stringify(ITUNES)) : new Response('[]'),
    );
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApi(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true }));
    await app.init();
    prisma = app.get(PrismaService);
    http = request(app.getHttpServer());
    for (const key of ['ann', 'ben']) {
      const id = randomUUID();
      const email = `music-e2e+${key}-${id}@example.com`;
      await prisma.users.create({ data: { id, email } });
      await prisma.profiles.create({ data: { id, email, full_name: `User ${key}` } });
      users[key] = { id, auth: `Bearer ${await app.get(JwtService).signAsync({ sub: id, email })}` };
    }
  });

  afterAll(async () => {
    await prisma.users.deleteMany({ where: { email: { startsWith: 'music-e2e+' } } });
    await app.close();
  });

  it('search: signed in only, trims Apple results, handles failures', async () => {
    await http.get('/api/music/search?q=way%20maker').expect(401);
    const res = await http.get('/api/music/search?q=%20Way%20%20Maker%20').set(as('ann')).expect(200);
    expect(res.body).toEqual({
      results: [
        {
          id: '42',
          title: 'Way Maker',
          artist: 'Leeland',
          album: 'Better Word',
          artwork_url: 'https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg',
          preview_url: 'https://audio-ssl.itunes.apple.com/p.m4a',
          apple_url: 'https://music.apple.com/us/album/x?i=42',
          preview_ms: 30000,
        },
      ],
    });
    const url = new URL(String(fetchMock.mock.calls.find(([u]) => String(u).startsWith('https://itunes.apple.com/'))![0]));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ term: 'way maker', entity: 'song', media: 'music', limit: '20' });

    // Too short: no call to Apple
    const calls = fetchMock.mock.calls.length;
    await http.get('/api/music/search?q=a').set(as('ann')).expect(200, { results: [] });
    await http.get('/api/music/search').set(as('ann')).expect(200, { results: [] });
    expect(fetchMock.mock.calls.length).toBe(calls);

    fetchMock.mockImplementationOnce(async () => new Response('busy', { status: 503 }));
    await http.get('/api/music/search?q=hillsong').set(as('ann')).expect(503);
    fetchMock.mockImplementationOnce(async () => {
      throw new Error('timeout');
    });
    await http.get('/api/music/search?q=hillsong').set(as('ann')).expect(503);
  });

  it('search: stops calling Apple past the per-minute allowance', async () => {
    const redis = app.get<Redis>(REDIS);
    await redis.set(`music:itunes:${Math.floor(Date.now() / 60_000)}`, '1000', 'EX', 120);
    await http.get('/api/music/search?q=elevation').set(as('ben')).expect(503);
    await redis.del(`music:itunes:${Math.floor(Date.now() / 60_000)}`);
  });

  it('posts: a song alone is a post; the song is checked and returned in the feed', async () => {
    await http.post('/api/community-posts').set(as('ann')).send({ body: '', song: { ...SONG, preview_url: 'https://evil.example/x.m4a' } })
      .expect(400, { error: 'Invalid song: preview_url must be an Apple Music link.' });
    await http.post('/api/community-posts').set(as('ann')).send({ body: 'x', song: { ...SONG, start_ms: 29000 } }).expect(400);
    const post = await http.post('/api/community-posts').set(as('ann')).send({ body: '', song: { ...SONG, hack: 1 } }).expect(200);
    expect(post.body).toMatchObject({ body: '', song: SONG });
    expect(post.body.song.hack).toBeUndefined();
    const feed = await http.get('/api/community-posts?limit=10').expect(200);
    expect(feed.body.posts.find((p: { id: string }) => p.id === post.body.id).song).toEqual(SONG);
    const plain = await http.post('/api/community-posts').set(as('ann')).send({ body: 'No song' }).expect(200);
    expect(plain.body.song).toBeNull();
  });

  it('profiles: set, show to others, clear', async () => {
    await http.patch('/api/profile').set(as('ann')).send({ song: { ...SONG, title: '' } }).expect(400, { error: 'Invalid song: title is required.' });
    const set = await http.patch('/api/profile').set(as('ann')).send({ song: SONG }).expect(200);
    expect(set.body.song).toEqual(SONG);
    expect((await http.get('/api/profile').set(as('ann')).expect(200)).body.song).toEqual(SONG);
    expect((await http.get(`/api/profile/public/${users.ann.id}`).set(as('ben')).expect(200)).body.song).toEqual(SONG);
    // Other edits leave it alone; null removes it
    await http.patch('/api/profile').set(as('ann')).send({ bio: 'Hi' }).expect(200);
    expect((await http.get('/api/profile').set(as('ann'))).body.song).toEqual(SONG);
    const cleared = await http.patch('/api/profile').set(as('ann')).send({ song: null }).expect(200);
    expect(cleared.body.song).toBeNull();
  });

  it('events: host sets, edits and removes the song; the event page returns it', async () => {
    await http.post('/api/events').set(as('ben')).send({ name: 'Worship night', song: { ...SONG, apple_url: 'https://evilapple.com/x' } }).expect(400);
    const ev = (await http.post('/api/events').set(as('ben')).send({ name: 'Worship night', format: 'online', song: SONG }).expect(200)).body;
    expect(ev.song).toEqual(SONG);
    expect((await http.get(`/api/events/${ev.id}`).set(as('ben')).expect(200)).body.song).toEqual(SONG);
    const moved = { ...SONG, start_ms: 0 };
    await http.patch(`/api/events/${ev.id}`).set(as('ben')).send({ song: moved }).expect(200);
    expect((await http.get(`/api/events/${ev.id}`).set(as('ben'))).body.song).toEqual(moved);
    await http.patch(`/api/events/${ev.id}`).set(as('ann')).send({ song: SONG }).expect(404);
    await http.patch(`/api/events/${ev.id}`).set(as('ben')).send({ song: null }).expect(200);
    expect((await http.get(`/api/events/${ev.id}`).set(as('ben'))).body.song).toBeNull();
    const noSong = (await http.post('/api/events').set(as('ben')).send({ name: 'Quiet', format: 'online' }).expect(200)).body;
    expect(noSong.song).toBeNull();
  });
});
