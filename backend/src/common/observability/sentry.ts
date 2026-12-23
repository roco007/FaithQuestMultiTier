/**
 * Lightweight, dependency-free, env-gated Sentry exception reporter for NestJS.
 *
 * Completely no-op when `SENTRY_DSN` is unset (the local dev default), so no
 * outbound calls occur and no SDK bloat enters the runtime image. Every payload
 * is recursively scrubbed to drop passwords, secrets, tokens, cookies, and
 * `guestToken` before leaving the process.
 */

export interface BackendSentryContext {
  requestId?: string;
  method?: string;
  path?: string;
  status?: number;
  headers?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  tags?: Record<string, string>;
  source?: string;
}

interface ParsedDsn {
  endpoint: string;
  publicKey: string;
}

const REDACTED = '[Filtered]';
const SENSITIVE_KEY_RE =
  /pass(word|phrase)?|secret|token|authorization|cookie|api[-_]?key|credential|guesttoken/i;
const SENSITIVE_QUERY_RE =
  /([?&](?:guestToken|accessToken|refreshToken|token|password|secret|apiKey|api_key|key)=)[^&#]*/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

/** Parses a standard Sentry DSN (`https://<key>@<host>/<projectId>`). */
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

/** Redacts bearer tokens and sensitive query params from a string or URL. */
export function scrubString(value: string): string {
  return value
    .replace(SENSITIVE_QUERY_RE, `$1${REDACTED}`)
    .replace(BEARER_RE, `Bearer ${REDACTED}`);
}

/** Deeply scrubs passwords, secrets, authorization headers, and `guestToken`. */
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

function buildStackFrames(stack?: string): Array<{ filename: string }> | undefined {
  if (!stack) return undefined;
  const lines = stack.split('\n').slice(1, 20);
  const frames = lines
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ filename: scrubString(line) }))
    .reverse();
  return frames.length > 0 ? frames : undefined;
}

function buildEnvelope(
  dsn: string,
  parsed: ParsedDsn,
  exception: unknown,
  context: BackendSentryContext,
): string {
  const err =
    exception instanceof Error
      ? exception
      : new Error(typeof exception === 'string' ? exception : 'Unhandled server exception');
  const eventId = crypto.randomUUID().replace(/-/g, '');
  const sentAt = new Date().toISOString();
  const environment = process.env.SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV || 'development';
  const release = process.env.SENTRY_RELEASE?.trim() || undefined;
  const frames = buildStackFrames(err.stack);

  const eventPayload = {
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'node',
    level: 'error',
    environment,
    ...(release ? { release } : {}),
    tags: {
      source: context.source ?? 'http',
      ...(context.requestId ? { requestId: context.requestId } : {}),
      ...(context.status !== undefined ? { status: String(context.status) } : {}),
      ...(context.tags ?? {}),
    },
    exception: {
      values: [
        {
          type: err.name || 'Error',
          value: scrubString(err.message || 'Unhandled error'),
          ...(frames ? { stacktrace: { frames } } : {}),
        },
      ],
    },
    ...(context.method || context.path
      ? {
          request: scrubSensitive({
            method: context.method,
            url: context.path,
            headers: context.headers,
            query_string: context.query,
            data: context.body,
          }),
        }
      : {}),
  };

  const header = JSON.stringify({ event_id: eventId, sent_at: sentAt, dsn });
  const itemHeader = JSON.stringify({ type: 'event' });
  const body = JSON.stringify(eventPayload);
  return `${header}\n${itemHeader}\n${body}`;
}

/**
 * Reports an exception to Sentry when `SENTRY_DSN` is set.
 * Safe to call unconditionally: returns immediately when disabled and never throws.
 */
export function captureBackendException(
  exception: unknown,
  context: BackendSentryContext = {},
): void {
  const rawDsn = process.env.SENTRY_DSN;
  const parsed = parseSentryDsn(rawDsn);
  if (!rawDsn || !parsed) return;

  try {
    const envelope = buildEnvelope(rawDsn.trim(), parsed, exception, context);
    void fetch(parsed.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=faithquest-lite/1.0`,
      },
      body: envelope,
    }).catch(() => {
      // Never let telemetry failures disrupt API handling.
    });
  } catch {
    // Swallow sync serialization issues defensively.
  }
}
