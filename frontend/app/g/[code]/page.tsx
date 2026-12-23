import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  extractJoinShareCode,
  fetchHuntPreview,
  resolveShortLink,
} from '@/lib/api/links.api';
import { ShortLinkRedirect } from './ShortLinkRedirect';

/**
 * `/g/[code]` — the short form of a share link.
 *
 * Returns HTTP 200 with full OpenGraph / Twitter metadata and a dynamic
 * `opengraph-image.tsx` card so WhatsApp, Instagram DMs, iMessage, and Slack
 * display a polished preview instead of dropping the `#join=` fragment on a 307.
 * Real browsers are redirected client-side straight into `/games#join=…`.
 */
export const dynamic = 'force-dynamic';

const loadInvitePreview = cache(async (code: string) => {
  const target = await resolveShortLink(code);
  const shareCode = extractJoinShareCode(target);
  const preview = shareCode ? await fetchHuntPreview(shareCode) : null;
  return { target, shareCode, preview };
});

function formatStops(stopCount: number): string {
  return `${stopCount} ${stopCount === 1 ? 'stop' : 'stops'}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const { preview } = await loadInvitePreview(code);

  const brandLabel = preview?.brandName?.trim() || (preview?.hidePlatformWatermark ? '' : 'FaithQuest');
  const title = preview
    ? brandLabel
      ? `Join "${preview.title}" — ${brandLabel}`
      : `Join "${preview.title}"`
    : 'You’re invited to a FaithQuest Hunt';
  const description = preview
    ? `${formatStops(preview.stopCount)} · Hosted by ${preview.creatorName}. Tap to join — no app download required.`
    : 'Tap to join this live location-based scavenger hunt right in your browser — no app download required.';
  const imageUrl = `/g/${encodeURIComponent(code)}/opengraph-image`;

  return {
    title,
    description,
    openGraph: {
      type: 'website',
      siteName: brandLabel || preview?.title || 'Hunt Invite',
      title,
      description,
      url: `/g/${encodeURIComponent(code)}`,
      images: [
        {
          url: imageUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [imageUrl],
    },
  };
}

export default async function ShortLinkPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const { target, preview } = await loadInvitePreview(code);
  if (!target) notFound();

  const title = preview ? preview.title : 'Opening your hunt…';
  const subtitle = preview
    ? `${formatStops(preview.stopCount)} · Hosted by ${preview.creatorName}. Taking you into the hunt…`
    : 'Taking you to the hunt invite…';

  return (
    <ShortLinkRedirect
      target={target}
      title={title}
      subtitle={subtitle}
      brandName={preview?.brandName ?? null}
      logoUrl={preview?.logoUrl ?? null}
      primaryColor={preview?.primaryColor ?? null}
      hidePlatformWatermark={Boolean(preview?.hidePlatformWatermark)}
    />
  );
}
