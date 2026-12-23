import { captureFrontendException } from './lib/observability/sentry';

/**
 * Next.js server instrumentation hook.
 * Captures unhandled route handler, Server Component, and middleware errors
 * when `SENTRY_DSN` or `NEXT_PUBLIC_SENTRY_DSN` is set (no-op otherwise).
 */
export function onRequestError(
  error: { digest?: string } & Error,
  request: { path?: string; method?: string },
  context: { routePath?: string; routeType?: string; routerKind?: string },
): void {
  captureFrontendException(error, {
    source: 'nextjs.onRequestError',
    route: request.path ?? context.routePath,
    digest: error.digest,
    tags: {
      ...(request.method ? { method: request.method } : {}),
      ...(context.routeType ? { routeType: context.routeType } : {}),
      ...(context.routerKind ? { routerKind: context.routerKind } : {}),
    },
  });
}
