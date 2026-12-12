import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, Newsreader, Schibsted_Grotesk } from 'next/font/google';
import './globals.css';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { THEME_SCRIPT } from '@/components/site/theme';
import { SITE_URL, SITE_DESCRIPTION, absoluteUrl } from '@/shared/seo';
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

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'DevJobs — Remote developer jobs & application tracker',
    template: '%s | DevJobs',
  },
  description: SITE_DESCRIPTION,
  alternates: { types: { 'application/rss+xml': '/feed.xml' } },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'DevJobs',
    title: 'DevJobs — Your next chapter starts here',
    description: SITE_DESCRIPTION,
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'DevJobs — Remote developer jobs, with the facts up front.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DevJobs — Remote developer jobs',
    description: SITE_DESCRIPTION,
    images: [absoluteUrl('/og-image.png')],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { 'max-image-preview': 'large', 'max-snippet': -1 },
  },
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-48.png', sizes: '48x48', type: 'image/png' },
      { url: '/icon-96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};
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
        <SiteAnalytics provider={analyticsProvider()} />
      </body>
    </html>
  );
}
