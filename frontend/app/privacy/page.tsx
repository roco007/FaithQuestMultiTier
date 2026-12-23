import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Notice — FaithQuest',
  description:
    'How FaithQuest handles live GPS location, guest sessions, and hunt progress data.',
};

export default function PrivacyPage() {
  return (
    <div className="page" style={{ maxWidth: 720, margin: '0 auto' }}>
      <div className="pageHeader">
        <h1 className="pageTitle">Privacy Notice</h1>
        <p className="pageSubtitle">
          Plain-language summary of what data is shared when you join or run a hunt.
        </p>
      </div>

      <div className="card" style={{ padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <section>
          <h2 className="sectionLabel" style={{ marginBottom: 6 }}>
            Live Location Sharing
          </h2>
          <p style={{ fontSize: 14, lineHeight: 1.65, color: 'var(--text-muted)' }}>
            When you play an active hunt in your browser, your device sends your current GPS
            coordinates approximately every 3 seconds while the play screen is visible. This
            last-known position is visible <strong style={{ color: 'var(--text)' }}>only to the hunt organizer</strong>{' '}
            on their live dashboard so they can keep track of active teams.
          </p>
        </section>

        <section>
          <h2 className="sectionLabel" style={{ marginBottom: 6 }}>
            No Trail History Stored
          </h2>
          <p style={{ fontSize: 14, lineHeight: 1.65, color: 'var(--text-muted)' }}>
            Each location update overwrites your single previous position slot on the server.
            We do <strong style={{ color: 'var(--text)' }}>not</strong> store a breadcrumb trail
            or movement history of where you walked.
          </p>
        </section>

        <section>
          <h2 className="sectionLabel" style={{ marginBottom: 6 }}>
            When Sharing Stops
          </h2>
          <p style={{ fontSize: 14, lineHeight: 1.65, color: 'var(--text-muted)' }}>
            Location reporting stops automatically when you finish the hunt, leave the play
            screen, switch away from the browser tab, or close the page.
          </p>
        </section>

        <section>
          <h2 className="sectionLabel" style={{ marginBottom: 6 }}>
            Guest Joins &amp; Stored Data
          </h2>
          <p style={{ fontSize: 14, lineHeight: 1.65, color: 'var(--text-muted)' }}>
            Playing does not require an account. When you join as a guest, we store your chosen
            team name, discovered stop timestamps, and a random per-hunt guest token in your
            browser so you can resume your round after a reload. Public share previews never
            expose player locations, names, discovery keys, or quiz answers.
          </p>
        </section>

        <section>
          <h2 className="sectionLabel" style={{ marginBottom: 6 }}>
            Removing Your Data
          </h2>
          <p style={{ fontSize: 14, lineHeight: 1.65, color: 'var(--text-muted)' }}>
            You can clear locally saved progress and guest tokens anytime by clearing site data
            in your browser settings. To remove server-side records for a hunt you joined, ask
            the hunt organizer to delete the hunt.
          </p>
        </section>

        <div style={{ paddingTop: 6 }}>
          <Link href="/games" className="btnGhost" style={{ display: 'inline-flex' }}>
            Back to hunts
          </Link>
        </div>
      </div>
    </div>
  );
}
