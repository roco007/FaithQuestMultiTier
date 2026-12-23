/**
 * CORS origin parsing and matching helpers.
 *
 * Supports:
 *  - `"*"` explicit opt-in (reflects caller origin; warned loudly in production)
 *  - exact origins such as `https://faith-quest-multi-tier.vercel.app`
 *  - single-label or preview wildcard subdomains such as `https://*.vercel.app`
 *    or `https://faith-quest-multi-tier-*.vercel.app`
 *
 * Wildcards are compiled into strictly anchored regexes so a pattern like
 * `https://*.vercel.app` never matches `https://vercel.app.attacker.com`.
 */

const EXACT_ORIGIN_RE = /^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i;
const WILDCARD_ORIGIN_RE = /^(https?):\/\/([a-z0-9.*-]+)(?::(\d{1,5}))?$/i;

/** Splits `CORS_ORIGIN` ("a,b") into a trimmed list with trailing slashes removed. */
export function parseCorsOrigins(raw: string | undefined, fallback: string[]): string[] {
  const origins = (raw ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0);
  return origins.length > 0 ? origins : fallback;
}

/** Validates one entry inside `CORS_ORIGIN`. */
export function isValidCorsEntry(entry: string): boolean {
  const trimmed = entry.trim().replace(/\/+$/, '');
  if (trimmed === '*') return true;
  if (!trimmed.includes('*')) return EXACT_ORIGIN_RE.test(trimmed);
  const match = trimmed.match(WILDCARD_ORIGIN_RE);
  if (!match) return false;
  const hostPattern = match[2];
  // Require at least one dot and forbid wildcards in the TLD or bare `*` host.
  const parts = hostPattern.split('.');
  if (parts.length < 2) return false;
  const tld = parts[parts.length - 1];
  return !tld.includes('*') && tld.length >= 2;
}

function wildcardPatternToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    // `*` matches only DNS label characters (never `/`, `@`, or dots beyond subdomain labels).
    .replace(/\*/g, '[a-z0-9-]+');
  return new RegExp(`^${escaped}$`, 'i');
}

/** Checks whether a request `Origin` header is allowed by the configured list. */
export function isOriginAllowed(origin: string, allowedPatterns: string[]): boolean {
  const normalised = origin.trim().replace(/\/+$/, '');
  for (const rawPattern of allowedPatterns) {
    const pattern = rawPattern.trim().replace(/\/+$/, '');
    if (!pattern) continue;
    if (pattern === '*') return true;
    if (pattern.includes('*')) {
      if (isValidCorsEntry(pattern) && wildcardPatternToRegex(pattern).test(normalised)) {
        return true;
      }
      continue;
    }
    if (pattern.toLowerCase() === normalised.toLowerCase()) {
      return true;
    }
  }
  return false;
}
