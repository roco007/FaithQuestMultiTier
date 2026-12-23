'use client';

import { useEffect } from 'react';
import { captureFrontendException } from '@/lib/observability/sentry';

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    captureFrontendException(error, {
      source: 'app.error',
      digest: error.digest,
    });
  }, [error]);

  return (
    <div className="page" style={{ minHeight: '55vh', display: 'grid', placeItems: 'center' }}>
      <div className="card" style={{ maxWidth: 440, textAlign: 'center', padding: '28px 24px' }}>
        <h1 className="pageTitle" style={{ marginBottom: 8 }}>
          Something went wrong
        </h1>
        <p className="cardSubtitle" style={{ marginBottom: 18 }}>
          We ran into an unexpected problem on this page. Please try again.
        </p>
        <button type="button" className="btnPrimary" onClick={() => reset()}>
          Try again
        </button>
      </div>
    </div>
  );
}
