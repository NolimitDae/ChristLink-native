import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { configureApi } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Event polls (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let http: ReturnType<typeof request>;
  const host = { id: randomUUID(), email: `poll-host-${Date.now()}@example.com` };
  const guest = { id: randomUUID(), email: `poll-guest-${Date.now()}@example.com` };
  const tokens: Record<string, string> = {};
  const as = (u: { id: string }) => ({ Authorization: `Bearer ${tokens[u.id]}` });
  let eventId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApi(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true }));
    await app.init();
    prisma = app.get(PrismaService);
    for (const u of [host, guest]) {
      await prisma.users.create({ data: { id: u.id, email: u.email } });
      await prisma.profiles.create({ data: { id: u.id, email: u.email, full_name: 'P' } });
      tokens[u.id] = app.get(JwtService).sign({ sub: u.id, email: u.email });
    }
    eventId = (await prisma.events.create({ data: { host_id: host.id, name: 'Bible Study', status: 'published' } })).id;
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await prisma.users.deleteMany({ where: { id: { in: [host.id, guest.id] } } });
    await app.close();
  });

  it('host creates a poll; guests vote, change and take back their vote; host closes it', async () => {
    await http.post(`/api/events/${eventId}/polls`).set(as(guest)).send({ question: 'Which book next?', options: ['John', 'Acts'] }).expect(403);
    await http.post(`/api/events/${eventId}/polls`).set(as(host)).send({ question: 'Which book next?', options: ['John'] }).expect(400);
    await http.post(`/api/events/${eventId}/polls`).set(as(host)).send({ question: 'what the fuck', options: ['A', 'B'] }).expect(400);
    const created = await http.post(`/api/events/${eventId}/polls`).set(as(host)).send({ question: 'Which book next?', options: ['John', 'Acts', 'Acts', ' Romans '] }).expect(200);
    expect(created.body).toMatchObject({ question: 'Which book next?', closed: false, total_votes: 0, my_vote: null });
    expect(created.body.options.map((o: { label: string }) => o.label)).toEqual(['John', 'Acts', 'Romans']);
    const [john, acts] = created.body.options;
    const pollId = created.body.id;

    await http.post(`/api/polls/${pollId}/vote`).send({ optionId: john.id }).expect(401);
    let r = await http.post(`/api/polls/${pollId}/vote`).set(as(guest)).send({ optionId: john.id }).expect(200);
    expect(r.body).toMatchObject({ my_vote: john.id, total_votes: 1 });
    r = await http.post(`/api/polls/${pollId}/vote`).set(as(guest)).send({ optionId: acts.id }).expect(200);
    expect(r.body.options.find((o: { id: string }) => o.id === acts.id).votes).toBe(1);
    expect(r.body.total_votes).toBe(1);
    await http.post(`/api/polls/${pollId}/vote`).set(as(host)).send({ optionId: acts.id }).expect(200);

    const pub = await http.get(`/api/events/${eventId}/polls`).expect(200);
    expect(pub.body.polls[0]).toMatchObject({ total_votes: 2, my_vote: null });
    const mine = await http.get(`/api/events/${eventId}/polls`).set(as(guest)).expect(200);
    expect(mine.body.polls[0].my_vote).toBe(acts.id);

    r = await http.delete(`/api/polls/${pollId}/vote`).set(as(guest)).expect(200);
    expect(r.body).toMatchObject({ my_vote: null, total_votes: 1 });

    await http.patch(`/api/polls/${pollId}`).set(as(guest)).send({ closed: true }).expect(403);
    r = await http.patch(`/api/polls/${pollId}`).set(as(host)).send({ closed: true }).expect(200);
    expect(r.body.closed).toBe(true);
    await http.post(`/api/polls/${pollId}/vote`).set(as(guest)).send({ optionId: john.id }).expect(400);

    await http.delete(`/api/polls/${pollId}`).set(as(guest)).expect(403);
    await http.delete(`/api/polls/${pollId}`).set(as(host)).expect(200);
    expect((await http.get(`/api/events/${eventId}/polls`).expect(200)).body.polls).toEqual([]);
  });
});
