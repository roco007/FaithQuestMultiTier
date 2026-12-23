import { scrubSensitive } from './sentry';

/**
 * Core player-journey funnel events.
 */
export type FunnelEventName =
  | 'invite_opened'
  | 'preflight_passed'
  | 'meeting_completed'
  | 'key_presented'
  | 'stop_discovered'
  | 'hunt_completed';

export type AnalyticsProperties = Record<string, string | number | boolean | null | undefined>;

/**
 * Minimal, env-gated funnel analytics helper.
 *
 * Completely no-op in local dev when `NEXT_PUBLIC_ANALYTICS_ENDPOINT` (and
 * `NEXT_PUBLIC_ANALYTICS_DEBUG=1`) are unset. Sensitive properties (tokens,
 * passwords, secrets, `guestToken`) are scrubbed before dispatch.
 */
export function trackEvent(
  event: FunnelEventName,
  properties: AnalyticsProperties = {},
): void {
  if (typeof window === 'undefined') return;

  const endpoint = process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT?.trim();
  const debug = process.env.NEXT_PUBLIC_ANALYTICS_DEBUG === '1';
  if (!endpoint && !debug) return;

  const payload = {
    event,
    properties: scrubSensitive(properties) as Record<string, unknown>,
    path: window.location.pathname,
    timestamp: new Date().toISOString(),
  };

  if (debug) {
    // eslint-disable-next-line no-console
    console.debug('[analytics]', event, payload.properties);
  }
  if (!endpoint) return;

  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(endpoint, blob)) return;
    }
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {
      // Never block or break gameplay for analytics failures.
    });
  } catch {
    // Swallow sync serialization issues defensively.
  }
}
