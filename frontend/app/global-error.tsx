'use client';

import { useEffect } from 'react';
import { captureFrontendException } from '@/lib/observability/sentry';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    captureFrontendException(error, {
      source: 'app.global-error',
      digest: error.digest,
    });
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#090d16',
          color: '#f8fafc',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          padding: 24,
        }}
      >
        <div
          style={{
            maxWidth: 420,
            textAlign: 'center',
            background: '#0f172a',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 16,
            padding: '28px 24px',
          }}
        >
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Something went wrong</h1>
          <p style={{ color: '#94a3b8', fontSize: 14, marginBottom: 18 }}>
            The app hit an unexpected error. Tap below to reload this view.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              background: '#38bdf8',
              color: '#062135',
              border: 'none',
              borderRadius: 10,
              padding: '10px 18px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}
