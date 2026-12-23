import { parseCorsOrigins } from '../common/security/cors.js';

/**
 * Typed view over the process environment.
 *
 * Everything the application needs is read exactly once, here, so the rest of
 * the code never touches `process.env` directly (see `validation.ts` for the
 * fail-fast checks that run first).
 */
export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigins: string[];
  frontendOrigin: string;
  databaseUrl: string;
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessTtl: string;
    refreshTtl: string;
  };
  sentry: {
    dsn: string | null;
    environment: string;
    release: string | null;
  };
}

export default function configuration(): AppConfig {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const defaultOrigins = ['http://localhost:3000'];

  return {
    nodeEnv,
    port: Number(process.env.PORT ?? 3001),
    corsOrigins: parseCorsOrigins(process.env.CORS_ORIGIN, defaultOrigins),
    frontendOrigin: process.env.FRONTEND_ORIGIN?.trim() || 'http://localhost:3000',
    databaseUrl: process.env.DATABASE_URL ?? '',
    jwt: {
      accessSecret: process.env.JWT_SECRET ?? '',
      refreshSecret: process.env.JWT_REFRESH_SECRET ?? '',
      accessTtl: process.env.JWT_ACCESS_TTL ?? '15m',
      refreshTtl: process.env.JWT_REFRESH_TTL ?? '30d',
    },
    sentry: {
      dsn: process.env.SENTRY_DSN?.trim() || null,
      environment: process.env.SENTRY_ENVIRONMENT?.trim() || nodeEnv,
      release: process.env.SENTRY_RELEASE?.trim() || null,
    },
  };
}