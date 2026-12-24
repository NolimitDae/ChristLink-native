import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Request limits per signed-in member instead of per address: open screens refresh themselves every 15-60 s, and a whole
 * church on one Wi-Fi shares an address. Signed-out requests, bad tokens and everything under /auth (code guessing) stay
 * limited by address (real client IP: trust proxy = 1).
 */
@Injectable()
export class MemberThrottlerGuard extends ThrottlerGuard {
  @Inject(JwtService) private readonly jwt!: JwtService;

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const header: string = req.headers?.authorization || '';
    const path: string = req.originalUrl || req.url || '';
    if (header.startsWith('Bearer ') && !/^\/api\/auth(\/|\?|$)/i.test(path)) {
      try {
        const { sub } = await this.jwt.verifyAsync<{ sub: string }>(header.slice(7), { algorithms: ['HS256'] });
        if (sub) return `member:${sub}`;
      } catch {
        // Not a valid session: count it by address
      }
    }
    return super.getTracker(req);
  }
}
