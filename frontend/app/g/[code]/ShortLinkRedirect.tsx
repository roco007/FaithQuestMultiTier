'use client';

import { useEffect } from 'react';

interface ShortLinkRedirectProps {
  target: string;
  title: string;
  subtitle: string;
}

/**
 * Redirects real browsers immediately to the stored invite target while letting
 * `/g/[code]` respond HTTP 200 so WhatsApp, iMessage, Slack, and Instagram
 * crawlers read the OpenGraph metadata and preview image instead of chasing a 307.
 */
export function ShortLinkRedirect({ target, title, subtitle }: ShortLinkRedirectProps) {
  useEffect(() => {
    // Only ever follow relative app paths (never an external origin).
    if (target.startsWith('/')) {
      window.location.replace(target);
    }
  }, [target]);

  return (
    <div
      className="page"
      style={{
        minHeight: '60vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        className="card"
        style={{ maxWidth: 420, width: '100%', textAlign: 'center', padding: '28px 24px' }}
      >
        <span className="sectionLabel" style={{ marginBottom: 8, display: 'inline-block' }}>
          FaithQuest Invite
        </span>
        <h1 className="pageTitle" style={{ marginBottom: 8 }}>
          {title}
        </h1>
        <p className="cardSubtitle" style={{ marginBottom: 20 }}>
          {subtitle}
        </p>
        <a href={target} className="btnGreen" style={{ display: 'inline-flex', textDecoration: 'none' }}>
          Join Hunt
        </a>
      </div>
    </div>
  );
}

