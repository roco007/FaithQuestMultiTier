import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
// Leaflet's base stylesheet is required for pane positioning and tile transforms.
// It must be imported here (module-scope CSS) — not inside the dynamic import in
// LeafletGameMap.tsx, since that module only loads in the browser after hydration.
// It is imported unconditionally so the keyless fallback provider is styled even
// when Google Maps is the one actually rendering.
import "leaflet/dist/leaflet.css";
import "./globals.css";
import { Providers, SecureContextBanner } from "@/components/Providers";
import { TopNav } from "@/components/TopNav";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://faith-quest-multi-tier.vercel.app");

const DEFAULT_TITLE = "FaithQuest — Web";
const DEFAULT_DESCRIPTION =
  "A location-based scripture scavenger hunt. Explore real landmarks, solve ancient puzzles, and grow in the faith.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: DEFAULT_TITLE,
  description: DEFAULT_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "FaithQuest",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
};

// Viewport must be a separate export: Next ignores `viewport` inside
// `metadata` and warns about it (the app's mobile layout width and scaling
// then depend on the browser fallback — ~980px on mobile Safari).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <Providers>
          <div className="appShell">
            <TopNav />
            <SecureContextBanner />
            <main className="appMain">{children}</main>
            <footer
              style={{
                borderTop: "1px solid var(--border-subtle)",
                padding: "14px 24px",
                textAlign: "center",
                fontSize: 12,
                color: "var(--text-dim)",
              }}
            >
              <Link href="/privacy" style={{ color: "var(--text-muted)", textDecoration: "underline" }}>
                Privacy Notice
              </Link>
            </footer>
          </div>
        </Providers>
      </body>
    </html>
  );
}
