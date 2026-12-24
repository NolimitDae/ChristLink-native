import { JwtService } from '@nestjs/jwt';
import { MemberThrottlerGuard } from './member-throttler.guard';

const jwt = new JwtService({ secret: 'test-secret', signOptions: { algorithm: 'HS256' } });
const guard = Object.assign(Object.create(MemberThrottlerGuard.prototype), { jwt, ipv6SubnetPrefix: 64 }) as {
  getTracker(req: unknown): Promise<string>;
};
const req = (token?: string, originalUrl = '/api/community') => ({
  ip: '203.0.113.7',
  originalUrl,
  headers: token ? { authorization: `Bearer ${token}` } : {},
});

describe('MemberThrottlerGuard', () => {
  it('counts two members on the same Wi-Fi separately', async () => {
    const a = await guard.getTracker(req(jwt.sign({ sub: 'a' })));
    const b = await guard.getTracker(req(jwt.sign({ sub: 'b' })));
    expect(a).toBe('member:a');
    expect(b).toBe('member:b');
  });

  it('counts signed-out and forged requests by address', async () => {
    const byIp = await guard.getTracker(req());
    expect(byIp).toContain('203.0.113.7');
    expect(await guard.getTracker(req('not-a-token'))).toBe(byIp);
    expect(await guard.getTracker(req(new JwtService({ secret: 'other' }).sign({ sub: 'a' })))).toBe(byIp);
  });

  it('keeps sign-in codes limited by address even with a valid session', async () => {
    const t = jwt.sign({ sub: 'a' });
    const byIp = await guard.getTracker(req());
    expect(await guard.getTracker(req(t, '/api/auth/verify'))).toBe(byIp);
    expect(await guard.getTracker(req(t, '/API/Auth/verify'))).toBe(byIp);
  });
});
