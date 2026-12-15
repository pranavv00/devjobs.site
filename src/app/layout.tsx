import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, Newsreader, Schibsted_Grotesk } from 'next/font/google';
import './globals.css';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { UndoToast } from '@/components/site/UndoToast';
import { THEME_SCRIPT } from '@/components/site/theme';
import { organizationSchema, serializeJsonLd, siteSchema } from '@/shared/seo';
import { siteMetadata } from '@/lib/metadata';
import SiteAnalytics from './components/SiteAnalytics';
import { analyticsProvider } from '@/shared/site-analytics';

// UI and body: a newspaper grotesk with sturdy figures.
const sans = Schibsted_Grotesk({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-sans-face',
  display: 'swap',
});
// Headlines: an optical-size serif, used only for page and section titles.
const display = Newsreader({
  subsets: ['latin', 'latin-ext'],
  axes: ['opsz'],
  variable: '--font-display-face',
  display: 'swap',
});
// Data: salaries, dates, counts, labels. Monospaced, so figures always align.
const mono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono-face',
  display: 'swap',
});

export const metadata: Metadata = siteMetadata();
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f5f1' },
    { media: '(prefers-color-scheme: dark)', color: '#121211' },
  ],
  width: 'device-width',
  initialScale: 1,
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${sans.variable} ${display.variable} ${mono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Applies the saved theme before first paint (no flash of the wrong theme). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* Site-wide entities, once per page (src/shared/seo.ts). */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd([organizationSchema, siteSchema]) }}
        />
      </head>
      <body>
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <SiteHeader />
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
        <SiteFooter />
        <UndoToast />
        <SiteAnalytics provider={analyticsProvider()} />
      </body>
    </html>
  );
}
