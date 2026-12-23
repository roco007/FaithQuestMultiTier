/**
 * Lightweight, dependency-free, env-gated Sentry reporter for Next.js
 * (works on both client and server runtimes).
 *
 * Completely no-op when `NEXT_PUBLIC_SENTRY_DSN` (and server-side `SENTRY_DSN`)
 * are unset, so local dev incurs zero outbound requests and zero SDK bloat.
 * All event data is scrubbed for passwords, secrets, tokens, cookies, auth
 * headers, and `guestToken` before sending.
 */

export interface FrontendSentryContext {
  source?: string;
  route?: string;
  digest?: string;
  tags?: Record<string, string>;
  extra?: Record<string, unknown>;
}

interface ParsedDsn {
  endpoint: string;
  publicKey: string;
}

const REDACTED = '[Filtered]';
const SENSITIVE_KEY_RE =
  /pass(word|phrase)?|secret|token|authorization|cookie|api[-_]?key|credential|guesttoken/i;
const SENSITIVE_QUERY_RE =
  /([?&#](?:guestToken|accessToken|refreshToken|token|password|secret|apiKey|api_key|key)=)[^&#]*/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

function resolveDsn(): string | undefined {
  if (typeof window === 'undefined') {
    return process.env.SENTRY_DSN?.trim() || process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  }
  return process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
}

export function parseSentryDsn(dsn: string | undefined): ParsedDsn | null {
  const trimmed = dsn?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const publicKey = url.username;
    const pathParts = url.pathname.split('/').filter(Boolean);
    const projectId = pathParts.pop();
    if (!publicKey || !projectId || !url.host) return null;
    const prefix = pathParts.length > 0 ? `/${pathParts.join('/')}` : '';
    return {
      publicKey,
      endpoint: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
    };
  } catch {
    return null;
  }
}

export function scrubString(value: string): string {
  return value
    .replace(SENSITIVE_QUERY_RE, `$1${REDACTED}`)
    .replace(BEARER_RE, `Bearer ${REDACTED}`);
}

export function scrubSensitive(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubString(value);
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((entry) => scrubSensitive(entry, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEY_RE.test(key)
      ? REDACTED
      : scrubSensitive(entry, depth + 1);
  }
  return out;
}

function makeEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(32, '0').slice(0, 32);
}

/**
 * Sends a scrubbed error event to Sentry when a DSN is configured.
 * Safe to invoke anywhere; never throws or blocks rendering.
 */
export function captureFrontendException(
  error: unknown,
  context: FrontendSentryContext = {},
): void {
  const rawDsn = resolveDsn();
  const parsed = parseSentryDsn(rawDsn);
  if (!rawDsn || !parsed) return;

  try {
    const err =
      error instanceof Error
        ? error
        : new Error(typeof error === 'string' ? error : 'Unhandled frontend exception');
    const eventId = makeEventId();
    const sentAt = new Date().toISOString();
    const isBrowser = typeof window !== 'undefined';
    const environment =
      process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() ||
      process.env.NODE_ENV ||
      'development';

    const frames = err.stack
      ? err.stack
          .split('\n')
          .slice(1, 20)
          .map((line) => ({ filename: scrubString(line.trim()) }))
          .reverse()
      : undefined;

    const eventPayload = {
      event_id: eventId,
      timestamp: Math.floor(Date.now() / 1000),
      platform: isBrowser ? 'javascript' : 'node',
      level: 'error',
      environment,
      tags: {
        runtime: isBrowser ? 'browser' : 'nextjs-server',
        source: context.source ?? (isBrowser ? 'client' : 'server'),
        ...(context.digest ? { digest: context.digest } : {}),
        ...(context.tags ?? {}),
      },
      exception: {
        values: [
          {
            type: err.name || 'Error',
            value: scrubString(err.message || 'Unhandled error'),
            ...(frames && frames.length > 0 ? { stacktrace: { frames } } : {}),
          },
        ],
      },
      ...(context.route || isBrowser
        ? {
            request: {
              url: scrubString(
                context.route ??
                  (isBrowser ? `${window.location.pathname}${window.location.search}` : '/'),
              ),
            },
          }
        : {}),
      ...(context.extra ? { extra: scrubSensitive(context.extra) } : {}),
    };

    const envelope = [
      JSON.stringify({ event_id: eventId, sent_at: sentAt, dsn: rawDsn }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify(eventPayload),
    ].join('\n');

    void fetch(parsed.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=faithquest-web-lite/1.0`,
      },
      body: envelope,
      keepalive: true,
    }).catch(() => {
      // Telemetry failures must never impact players.
    });
  } catch {
    // Swallow sync serialization failures.
  }
}

let handlersInstalled = false;

/**
 * Installs idempotent global browser listeners for uncaught errors and
 * unhandled promise rejections. No-op when `NEXT_PUBLIC_SENTRY_DSN` is unset.
 */
export function installGlobalErrorHandlers(): void {
  if (typeof window === 'undefined' || handlersInstalled) return;
  if (!parseSentryDsn(resolveDsn())) return;
  handlersInstalled = true;

  window.addEventListener('error', (event) => {
    captureFrontendException(event.error ?? event.message, {
      source: 'window.error',
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    captureFrontendException(event.reason, {
      source: 'window.unhandledrejection',
    });
  });
}
