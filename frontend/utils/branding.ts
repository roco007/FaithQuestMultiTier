import type { CSSProperties } from 'react';

export interface HuntBranding {
  brandName?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
  hidePlatformWatermark?: boolean;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_LOGO_URL_RE = /^(?:https?:\/\/\S+|\/(?!\/)\S*)$/;

/** Returns a normalised `#rrggbb` hex colour, or `null` when invalid. */
export function normalizeHexColor(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : null;
}

/** Returns a safe logo URL (`https://`, `http://`, or relative `/path`), or `null`. */
export function safeLogoUrl(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  return SAFE_LOGO_URL_RE.test(trimmed) ? trimmed : null;
}

function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.slice(1);
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function darkenHex(hex: string, factor = 0.2): string {
  const [r, g, b] = hexToRgb(hex);
  const scale = Math.max(0, 1 - factor);
  return rgbToHex(r * scale, g * scale, b * scale);
}

export function lightenHex(hex: string, factor = 0.22): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(
    r + (255 - r) * factor,
    g + (255 - g) * factor,
    b + (255 - b) * factor,
  );
}

export function hexAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Picks dark or light ink with readable contrast over `hex`. */
export function contrastInkFor(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  // Relative luminance approximation (sRGB).
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.56 ? '#06131f' : '#f8fafc';
}

/**
 * Inline CSS custom property overrides derived from a hunt's `primaryColor`.
 * Returns `undefined` when no valid brand colour is configured so default
 * `tokens.css` variables stay untouched.
 */
export function brandStyleVars(primaryColor?: string | null): CSSProperties | undefined {
  const color = normalizeHexColor(primaryColor);
  if (!color) return undefined;
  const deep = darkenHex(color, 0.2);
  const light = lightenHex(color, 0.22);
  const soft = hexAlpha(color, 0.16);
  const ink = contrastInkFor(color);

  return {
    ['--brand-primary' as string]: color,
    ['--brand-primary-deep' as string]: deep,
    ['--brand-primary-soft' as string]: soft,
    ['--brand-on-primary' as string]: ink,
    ['--sky' as string]: color,
    ['--sky-deep' as string]: deep,
    ['--amber' as string]: color,
    ['--amber-light' as string]: light,
  };
}

/** Display label for the hunt's brand badge, respecting `hidePlatformWatermark`. */
export function resolveBrandLabel(branding: HuntBranding): string | null {
  const custom = branding.brandName?.trim();
  if (custom) return custom;
  return branding.hidePlatformWatermark ? null : 'FaithQuest';
}
