import { ImageResponse } from 'next/og';
import {
  extractJoinShareCode,
  fetchHuntPreview,
  resolveShortLink,
} from '@/lib/api/links.api';
import {
  contrastInkFor,
  hexAlpha,
  normalizeHexColor,
} from '@/utils/branding';

export const dynamic = 'force-dynamic';
export const alt = 'Hunt Invite';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

function truncate(value: string, maxLength: number): string {
  const trimmed = value.trim();
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength - 1).trimEnd()}…` : trimmed;
}

export default async function OpenGraphImage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const target = await resolveShortLink(code);
  const shareCode = extractJoinShareCode(target);
  const preview = shareCode ? await fetchHuntPreview(shareCode) : null;

  const accent = normalizeHexColor(preview?.primaryColor) ?? '#38bdf8';
  const ctaBackground = normalizeHexColor(preview?.primaryColor) ?? '#10b981';
  const ctaInk = contrastInkFor(ctaBackground);
  const customBrand = preview?.brandName?.trim();
  const brandBadge = customBrand
    ? `${truncate(customBrand, 28)} · Live Hunt`
    : preview?.hidePlatformWatermark
      ? 'Interactive Hunt'
      : 'FaithQuest · Scavenger Hunt';

  const displayTitle = truncate(preview?.title ?? 'You’re Invited to a Hunt', 52);
  const stopLabel = preview
    ? `${preview.stopCount} ${preview.stopCount === 1 ? 'Stop' : 'Stops'}`
    : 'Live Hunt';
  const creatorLabel = preview ? `Hosted by ${truncate(preview.creatorName, 32)}` : 'No app download required';
  const description = preview?.description
    ? truncate(preview.description, 120)
    : 'Explore real locations, solve clues, and unlock AR reveals right in your mobile browser.';
  const displayCode = (preview?.shareCode ?? shareCode ?? code).toUpperCase();

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '56px 64px',
          background: `linear-gradient(145deg, #0b1220 0%, #111f38 58%, ${hexAlpha(accent, 0.34)} 100%)`,
          color: '#f8fafc',
          fontFamily: 'sans-serif',
        }}
      >
        {/* Top row: Brand pill + Stop count badge */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              background: hexAlpha(accent, 0.16),
              border: `1.5px solid ${hexAlpha(accent, 0.45)}`,
              borderRadius: '999px',
              padding: '10px 22px',
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: '0.1em',
              color: accent,
              textTransform: 'uppercase',
            }}
          >
            {brandBadge}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(245, 158, 11, 0.16)',
              border: '1.5px solid rgba(251, 191, 36, 0.45)',
              borderRadius: '999px',
              padding: '10px 24px',
              fontSize: 24,
              fontWeight: 700,
              color: '#fbbf24',
            }}
          >
            {stopLabel}
          </div>
        </div>

        {/* Middle: Hunt Title & Subtitle */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
            marginTop: '16px',
            marginBottom: '16px',
          }}
        >
          <div
            style={{
              fontSize: displayTitle.length > 32 ? 58 : 70,
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: '-0.02em',
              color: '#f8fafc',
              maxWidth: '1040px',
            }}
          >
            {displayTitle}
          </div>
          <div
            style={{
              fontSize: 28,
              lineHeight: 1.38,
              color: '#cbd5e1',
              maxWidth: '940px',
            }}
          >
            {description}
          </div>
          <div
            style={{
              fontSize: 24,
              color: '#94a3b8',
              fontWeight: 600,
            }}
          >
            {creatorLabel}
          </div>
        </div>

        {/* Bottom row: Join Hunt CTA + Invite Code */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            borderTop: '1.5px solid rgba(255, 255, 255, 0.14)',
            paddingTop: '28px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: ctaBackground,
              color: ctaInk,
              borderRadius: '14px',
              padding: '16px 36px',
              fontSize: 30,
              fontWeight: 800,
              letterSpacing: '-0.01em',
            }}
          >
            Join Hunt →
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: '4px',
            }}
          >
            <div
              style={{
                fontSize: 16,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: '#94a3b8',
                fontWeight: 700,
              }}
            >
              Invite Code
            </div>
            <div
              style={{
                fontSize: 34,
                fontWeight: 800,
                letterSpacing: '0.12em',
                color: '#e2e8f0',
              }}
            >
              {displayCode}
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}

