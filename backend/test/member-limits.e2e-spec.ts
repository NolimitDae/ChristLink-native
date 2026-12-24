import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { configureApi } from '../src/bootstrap';

/** The real guard in the real app: one member over the limit must not block others on the same Wi-Fi. */
describe('Request limits per member (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApi(moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true }));
    await app.init();
  });
  afterAll(() => app.close());

  it('blocks only the member who went over', async () => {
    const http = request(app.getHttpServer());
    const as = (id: string) => ({ Authorization: `Bearer ${app.get(JwtService).sign({ sub: id, email: 'x@example.com' })}` });
    const [a, b] = [randomUUID(), randomUUID()];
    const burst = await Promise.all(Array.from({ length: 30 }, () => http.get('/api/events').set(as(a))));
    expect(burst.some((r) => r.status === 429)).toBe(true);
    await http.get('/api/events').set(as(b)).expect(200);
  });
});
