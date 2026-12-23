'use client';

import { useEffect } from 'react';
import {
  brandStyleVars,
  resolveBrandLabel,
  safeLogoUrl,
} from '@/utils/branding';

interface ShortLinkRedirectProps {
  target: string;
  title: string;
  subtitle: string;
  brandName?: string | null;
  logoUrl?: string | null;
  primaryColor?: string | null;
  hidePlatformWatermark?: boolean;
}

/**
 * Redirects real browsers immediately to the stored invite target while letting
 * `/g/[code]` respond HTTP 200 so WhatsApp, iMessage, Slack, and Instagram
 * crawlers read the OpenGraph metadata and preview image instead of chasing a 307.
 */
export function ShortLinkRedirect({
  target,
  title,
  subtitle,
  brandName,
  logoUrl,
  primaryColor,
  hidePlatformWatermark,
}: ShortLinkRedirectProps) {
  useEffect(() => {
    // Only ever follow relative app paths (never an external origin).
    if (target.startsWith('/')) {
      window.location.replace(target);
    }
  }, [target]);

  const brandVars = brandStyleVars(primaryColor);
  const resolvedLogo = safeLogoUrl(logoUrl);
  const brandLabel = resolveBrandLabel({
    brandName,
    hidePlatformWatermark,
  });

  return (
    <div
      className="page"
      style={{
        minHeight: '60vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        ...brandVars,
      }}
    >
      <div
        className="card"
        style={{
          maxWidth: 420,
          width: '100%',
          textAlign: 'center',
          padding: '28px 24px',
          borderColor: brandVars ? 'var(--brand-primary)' : undefined,
        }}
      >
        {resolvedLogo && (
          <img
            src={resolvedLogo}
            alt={brandLabel ? `${brandLabel} logo` : 'Hunt logo'}
            style={{
              width: 56,
              height: 56,
              objectFit: 'contain',
              borderRadius: 12,
              margin: '0 auto 12px',
              display: 'block',
            }}
          />
        )}
        {brandLabel && (
          <span
            className="sectionLabel"
            style={{
              marginBottom: 8,
              display: 'inline-block',
              color: brandVars ? 'var(--brand-primary)' : undefined,
            }}
          >
            {brandName?.trim() ? brandLabel : `${brandLabel} Invite`}
          </span>
        )}
        <h1 className="pageTitle" style={{ marginBottom: 8 }}>
          {title}
        </h1>
        <p className="cardSubtitle" style={{ marginBottom: 20 }}>
          {subtitle}
        </p>
        <a
          href={target}
          className="btnGreen"
          style={{
            display: 'inline-flex',
            textDecoration: 'none',
            ...(brandVars
              ? {
                  background: 'var(--brand-primary)',
                  color: 'var(--brand-on-primary)',
                }
              : {}),
          }}
        >
          Join Hunt
        </a>
      </div>
    </div>
  );
}

