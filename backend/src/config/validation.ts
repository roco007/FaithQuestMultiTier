import { isValidCorsEntry, parseCorsOrigins } from '../common/security/cors.js';

/**
 * Fail-fast environment validation.
 *
 * Runs before the Nest application is created (`main.ts`) so a misconfigured
 * deployment dies at boot with a readable message instead of failing later with
 * an opaque `PrismaClientInitializationError` or a 401 that looks like a bug.
 *
 * Kept dependency-free on purpose: the required list is short, and a schema
 * library would be one more moving part for no gain.
 */
const REQUIRED_VARS = [
  'DATABASE_URL',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
] as const;

/** Values that are obviously placeholder secrets — refused outside development. */
const PLACEHOLDER_PATTERN = /(change[-_]?me|do[-_]?not[-_]?reuse|example|secret123)/i;

export function validateEnvironment(env: NodeJS.ProcessEnv = process.env): void {
  const missing = REQUIRED_VARS.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. ` +
        'Copy backend/.env.example to backend/.env and fill them in.',
    );
  }

  // Database URLs must be PostgreSQL: the Prisma datasource is fixed to
  // postgresql, and a leftover MySQL (or sqlite) URL here would only fail much
  // later, mid-query.
  if (!/^postgres(ql)?:\/\//i.test(env.DATABASE_URL as string)) {
    throw new Error(
      'DATABASE_URL must be a PostgreSQL connection string (postgresql://… or postgres://…).',
    );
  }
  if (env.DIRECT_URL && !/^postgres(ql)?:\/\//i.test(env.DIRECT_URL)) {
    throw new Error(
      'DIRECT_URL must be a PostgreSQL connection string (postgresql://… or postgres://…).',
    );
  }

  if (env.CORS_ORIGIN?.trim()) {
    const entries = parseCorsOrigins(env.CORS_ORIGIN, []);
    const invalid = entries.filter((entry) => !isValidCorsEntry(entry));
    if (invalid.length > 0) {
      throw new Error(
        `Invalid CORS_ORIGIN entr${invalid.length === 1 ? 'y' : 'ies'}: ${invalid.join(', ')}. ` +
          'Use exact http(s) origins, wildcard subdomains (e.g. https://*.vercel.app), or "*".',
      );
    }
  }

  if (env.NODE_ENV === 'production') {
    for (const key of ['JWT_SECRET', 'JWT_REFRESH_SECRET'] as const) {
      if (PLACEHOLDER_PATTERN.test(env[key] as string)) {
        throw new Error(
          `${key} still looks like the example placeholder. Generate a real secret ` +
            'with `openssl rand -base64 48` before deploying.',
        );
      }
      if ((env[key] as string).length < 24) {
        throw new Error(`${key} must be at least 24 characters in production.`);
      }
    }

    // A wildcard is now honoured (see `main.ts`), so this no longer refuses to
    // boot. It still refuses to pass *silently*: an open CORS policy in production
    // is a real exposure, and the only safeguard left is that whoever deployed it
    // had to mean it. Restoring the explicit list is a one-line env change.
    if ((env.CORS_ORIGIN ?? '').split(',').some((origin) => origin.trim() === '*')) {
      console.warn(
        '[config] CORS_ORIGIN contains "*" while NODE_ENV=production — every origin is ' +
          'allowed. Replace it with the frontend origin(s) when this is deployed for real.',
      );
    }
  }
}