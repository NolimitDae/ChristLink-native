import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import appConfig from '../../config/app.config';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService, otpEmail } from '../email/email.service';
import { OtpService } from './otp.service';

export const ACCESS_TOKEN_SECONDS = 3600;
export const REFRESH_TOKEN_DAYS = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function normalizeEmail(email: unknown): string {
  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!e) throw new BadRequestException('Email is required.');
  if (e.length > 254 || !EMAIL_RE.test(e)) throw new BadRequestException('Enter a valid email address.');
  return e;
}

/** A refresh retried with the token it just replaced (lost answer) is accepted for this long; see refresh(). */
const REUSE_GRACE_MS = 10 * 60_000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly otp: OtpService,
    private readonly email: EmailService,
  ) {}

  private isReviewAccount(email: string) {
    const { review_email, review_code } = appConfig().auth;
    return !!review_email && !!review_code && email === review_email;
  }

  async sendCode(rawEmail: unknown, fullName?: unknown) {
    const email = normalizeEmail(rawEmail);
    if (this.isReviewAccount(email)) return; // reviewer uses the fixed REVIEW_CODE
    const name = typeof fullName === 'string' ? fullName.trim().slice(0, 120) : undefined;
    const code = await this.otp.issue(email, name || undefined);
    if (!appConfig().email.resend_api_key) {
      this.logger.warn(`[dev] Sign-in code for ${email}: ${code}`);
      return;
    }
    await this.email.send({ to: email, ...otpEmail(code) });
  }

  async verifyOtp(rawEmail: unknown, token: unknown) {
    if (!rawEmail || !token) throw new BadRequestException('Email and code are required.');
    const email = normalizeEmail(rawEmail);
    const code = String(token).trim();
    const isReview = this.isReviewAccount(email) && safeEqual(code, appConfig().auth.review_code!);
    const { fullName } = isReview ? { fullName: undefined } : await this.otp.verify(email, code);

    const user = await this.findOrCreateUser(email, fullName);
    const tokens = await this.issueTokens(user.id, user.email);
    const profile = await this.prisma.profiles.findUnique({ where: { id: user.id } });
    return { success: true, ...tokens, user: { id: user.id, email: user.email, profile } };
  }

  /**
   * Website switch-over: trades a session from the old Supabase site (its refresh token, read from the browser on
   * the same domain) for a session here. Supabase itself confirms the token; the account must already have been
   * imported (matched by Supabase user id, then by email). Never creates an account, so an imported profile can't be
   * shadowed by an empty new one. Off unless LEGACY_SUPABASE_URL and LEGACY_SUPABASE_ANON_KEY are set.
   */
  async legacyExchange(refreshToken: unknown) {
    const { supabase_url, supabase_anon_key } = appConfig().legacy;
    if (!supabase_url || !supabase_anon_key) throw new NotFoundException('Not available.');
    if (typeof refreshToken !== 'string' || !refreshToken || refreshToken.length > 1024) {
      throw new BadRequestException('Refresh token required.');
    }
    const signInAgain = new UnauthorizedException('Please sign in with your email.');

    let res: Response;
    try {
      res = await fetch(`${supabase_url}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: supabase_anon_key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      this.logger.warn(`Legacy exchange: Supabase unreachable (${String(err)})`);
      throw new ServiceUnavailableException('Try again in a moment.');
    }
    if (res.status >= 500) throw new ServiceUnavailableException('Try again in a moment.');
    if (!res.ok) throw signInAgain; // expired, revoked or not a Supabase token

    const data = (await res.json().catch(() => null)) as { access_token?: string; user?: { id?: string; email?: string } } | null;
    const sbId = data?.user?.id;
    const sbEmail = typeof data?.user?.email === 'string' ? data.user.email.trim().toLowerCase() : '';
    if (!sbId || !sbEmail) throw signInAgain;

    const user =
      (await this.prisma.users.findUnique({ where: { id: sbId } })) ??
      (await this.prisma.users.findUnique({ where: { email: sbEmail } }));
    if (!user) {
      this.logger.warn(`Legacy exchange: Supabase user ${sbId} is not in this database (import not run?)`);
      throw signInAgain;
    }

    // The old session has done its job: end it on Supabase (best effort) so the token can't be replayed there.
    if (data?.access_token) {
      fetch(`${supabase_url}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: { apikey: supabase_anon_key, Authorization: `Bearer ${data.access_token}` },
        signal: AbortSignal.timeout(5_000),
      }).catch(() => undefined);
    }

    await this.prisma.users.update({ where: { id: user.id }, data: { last_sign_in_at: new Date() } });
    const { refreshTokenId: _id, ...tokens } = await this.issueTokens(user.id, user.email);
    const profile = await this.prisma.profiles.findUnique({ where: { id: user.id } });
    return { success: true, ...tokens, user: { id: user.id, email: user.email, profile } };
  }

  /** First verify creates users + profiles, like Supabase's handle_new_user trigger. */
  private async findOrCreateUser(email: string, fullName?: string) {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.users.upsert({
        where: { email },
        create: { email, last_sign_in_at: new Date() },
        update: { last_sign_in_at: new Date() },
      });
      const existing = await tx.profiles.findUnique({ where: { id: user.id }, select: { id: true } });
      if (!existing) {
        await tx.profiles.create({ data: { id: user.id, email, full_name: fullName || email.split('@')[0] } });
      }
      return user;
    });
  }

  private async issueTokens(userId: string, email: string) {
    const accessToken = await this.jwt.signAsync({ sub: userId, email });
    const refreshToken = randomBytes(32).toString('base64url');
    const row = await this.prisma.refresh_tokens.create({
      data: {
        user_id: userId,
        token_hash: hashToken(refreshToken),
        expires_at: new Date(Date.now() + REFRESH_TOKEN_DAYS * 86_400_000),
      },
    });
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS, refreshTokenId: row.id };
  }

  /**
   * Rotates the refresh token. Presenting an already-rotated token revokes every token issued after it (theft), with
   * one exception: a retry. A phone can lose the server's answer (iOS suspends the app mid-request, the network drops)
   * and send the same token again. When that happens within REUSE_GRACE_MS and the token that replaced it was never
   * used, the unused one is retired and a new pair issued, instead of signing the person out.
   */
  async refresh(refreshToken: unknown, attempt = 0): Promise<Omit<Awaited<ReturnType<AuthService['issueTokens']>>, 'refreshTokenId'>> {
    if (!refreshToken || typeof refreshToken !== 'string') throw new BadRequestException('Refresh token required.');
    const expired = new UnauthorizedException('Session expired. Please sign in again.');
    const row = await this.prisma.refresh_tokens.findUnique({
      where: { token_hash: hashToken(refreshToken) },
      include: { users: { select: { email: true } } },
    });
    if (!row) throw expired;
    if (row.revoked_at) {
      const replacement = row.replaced_by
        ? await this.prisma.refresh_tokens.findUnique({ where: { id: row.replaced_by }, select: { id: true, revoked_at: true } })
        : null;
      const retry = replacement && !replacement.revoked_at && Date.now() - row.revoked_at.getTime() < REUSE_GRACE_MS;
      if (retry && row.expires_at > new Date()) {
        const { refreshTokenId, ...tokens } = await this.issueTokens(row.user_id, row.users.email);
        const { count } = await this.prisma.refresh_tokens.updateMany({
          where: { id: replacement.id, revoked_at: null },
          data: { revoked_at: new Date(), replaced_by: refreshTokenId },
        });
        if (count === 1) return tokens;
        await this.prisma.refresh_tokens.updateMany({ where: { id: refreshTokenId }, data: { revoked_at: new Date() } });
      }
      await this.revokeChain(row.replaced_by);
      this.logger.warn(`Refresh token reuse detected for user ${row.user_id}; revoked its chain`);
      throw expired;
    }
    if (row.expires_at < new Date()) throw expired;

    const { refreshTokenId, ...tokens } = await this.issueTokens(row.user_id, row.users.email);
    // Conditional update: if two requests race with the same token, only one wins; the other is treated as a retry
    const { count } = await this.prisma.refresh_tokens.updateMany({
      where: { id: row.id, revoked_at: null },
      data: { revoked_at: new Date(), replaced_by: refreshTokenId },
    });
    if (count === 0) {
      await this.prisma.refresh_tokens.updateMany({ where: { id: refreshTokenId }, data: { revoked_at: new Date() } });
      if (attempt === 0) return this.refresh(refreshToken, 1);
      throw expired;
    }
    return tokens;
  }

  private async revokeChain(startId: string | null) {
    const seen = new Set<string>();
    for (let id = startId; id && !seen.has(id); ) {
      seen.add(id);
      const next = await this.prisma.refresh_tokens.findUnique({ where: { id }, select: { replaced_by: true } });
      await this.prisma.refresh_tokens.updateMany({ where: { id, revoked_at: null }, data: { revoked_at: new Date() } });
      id = next?.replaced_by ?? null;
    }
  }

  async signout(refreshToken: unknown) {
    if (typeof refreshToken === 'string' && refreshToken) {
      await this.prisma.refresh_tokens.updateMany({
        where: { token_hash: hashToken(refreshToken), revoked_at: null },
        data: { revoked_at: new Date() },
      });
    }
    return { success: true };
  }
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
