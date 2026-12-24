import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { REDIS } from './redis';
import Redis from 'ioredis';
import { CoreModule } from './core.module';
import { HealthController } from './health/health.controller';
import { JwtAuthGuard } from './common/jwt-auth.guard';
import { HttpExceptionFilter } from './common/http-exception.filter';
import { AuthModule } from './modules/auth/auth.module';
import { ProfilesModule } from './modules/profiles/profiles.module';
import { CommunityModule } from './modules/community/community.module';
import { AdminModule } from './modules/admin/admin.module';
import { EventsModule } from './modules/events/events.module';
import { ForumModule } from './modules/forum/forum.module';
import { RsvpModule } from './modules/rsvp/rsvp.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { VersesModule } from './modules/verses/verses.module';
import { SettingsModule } from './modules/settings/settings.module';
import { PollsModule } from './modules/polls/polls.module';
import { FriendsModule } from './modules/friends/friends.module';
import { PrayersModule } from './modules/prayers/prayers.module';
import { ReportsModule } from './modules/reports/reports.module';
import { ChurchesModule } from './modules/churches/churches.module';
import { ServeModule } from './modules/serve/serve.module';
import { WaitlistModule } from './modules/waitlist/waitlist.module';
import { MemberThrottlerGuard } from './common/member-throttler.guard';
import { MusicModule } from './modules/music/music.module';

@Module({
  imports: [
    CoreModule,
    // Counts live in Redis so every API instance shares them. Keyed by member, or by req.ip when signed out
    // (common/member-throttler.guard.ts).
    ThrottlerModule.forRootAsync({
      inject: [REDIS],
      useFactory: (redis: Redis) => ({
        throttlers: [
          { name: 'short', ttl: 1000, limit: 10 },
          { name: 'medium', ttl: 10_000, limit: 50 },
          { name: 'long', ttl: 60_000, limit: 200 },
        ],
        storage: new ThrottlerStorageRedisService(redis),
      }),
    }),
    // Feature modules (src/modules/<name>/<name>.module.ts) go here
    AuthModule,
    ProfilesModule,
    CommunityModule,
    AdminModule,
    EventsModule,
    ForumModule,
    RsvpModule,
    PaymentsModule,
    VersesModule,
    SettingsModule,
    FriendsModule,
    PrayersModule,
    ReportsModule,
    ChurchesModule,
    ServeModule,
    WaitlistModule,
    PollsModule,
    MusicModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: MemberThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
