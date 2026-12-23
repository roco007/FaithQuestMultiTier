import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import configuration from './config/configuration.js';
import { RequestLoggerMiddleware } from './common/observability/request-logger.middleware.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { QuestsModule } from './quests/quests.module.js';
import { HuntsModule } from './hunts/hunts.module.js';
import { ProgressModule } from './progress/progress.module.js';
import { BadgesModule } from './badges/badges.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { LeaderboardModule } from './leaderboard/leaderboard.module.js';
import { HealthModule } from './health/health.module.js';
import { ShortLinksModule } from './links/short-links.module.js';

/**
 * The application root — a modular monolith (rule #5).
 *
 * One Nest process, one PostgreSQL database, and modules that map onto the
 * domain rather than onto deployment units. `ConfigModule` is global so any
 * module can inject `ConfigService`; `PrismaModule` is global for the same
 * reason.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      // `.env` is git-ignored; `.env.example` documents every key.
      envFilePath: ['.env'],
      cache: true,
    }),
    // Global default rate limit (120 req/min per IP); stricter limits live on auth, links, join & location routes.
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 120,
      },
    ]),
    PrismaModule,
    AuthModule,
    UsersModule,
    QuestsModule,
    HuntsModule,
    ProgressModule,
    BadgesModule,
    InventoryModule,
    LeaderboardModule,
    HealthModule,
    ShortLinksModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestLoggerMiddleware).forRoutes('*');
  }
}