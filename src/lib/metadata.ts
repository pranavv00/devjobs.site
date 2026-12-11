import type { Metadata } from 'next';
import { BRAND_LINE, SITE_DESCRIPTION, SITE_NAME, SITE_URL, absoluteUrl } from '../shared/seo';

/** Social card shared by every page (Next replaces nested metadata objects, so repeat it). */
const OG_IMAGE = {
  url: absoluteUrl('/og-image.png'),
  width: 1200,
  height: 630,
  alt: `${SITE_NAME}: ${BRAND_LINE}`,
};
export const DEFAULT_TITLE = `${SITE_NAME}: ${BRAND_LINE.replace(/\.$/, '')}`;
export const TITLE_TEMPLATE = `%s | ${SITE_NAME}`;

/** Robots directives for indexable pages: allow full snippets and large image previews. */
const INDEXABLE = {
  index: true,
  follow: true,
  'max-snippet': -1,
  'max-image-preview': 'large',
} as const;
const NOT_INDEXABLE = { index: false, follow: true } as const;

/**
 * Search-engine ownership tags, emitted only when the owner sets the variables at build time
 * (see docs/SEO-AUTOPILOT.md). Empty or unset values emit nothing.
 */
export function verificationMetadata(
  env: Record<string, string | undefined> = process.env,
): Metadata['verification'] | undefined {
  const google = env.GOOGLE_SITE_VERIFICATION?.trim();
  const bing = env.BING_SITE_VERIFICATION?.trim();
  if (!google && !bing) return undefined;
  return {
    ...(google ? { google } : {}),
    ...(bing ? { other: { 'msvalidate.01': bing } } : {}),
  };
}

/** Root-layout defaults: title template, brand Open Graph copy, icons, verification. */
export function siteMetadata(env: Record<string, string | undefined> = process.env): Metadata {
  const verification = verificationMetadata(env);
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: DEFAULT_TITLE, template: TITLE_TEMPLATE },
    description: SITE_DESCRIPTION,
    applicationName: SITE_NAME,
    alternates: { types: { 'application/rss+xml': '/feed.xml' } },
    openGraph: {
      type: 'website',
      locale: 'en_US',
      siteName: SITE_NAME,
      title: DEFAULT_TITLE,
      description: BRAND_LINE,
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: DEFAULT_TITLE,
      description: BRAND_LINE,
      images: [OG_IMAGE.url],
    },
    robots: { ...INDEXABLE },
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
    ...(verification ? { verification } : {}),
  };
}

/**
 * Per-page metadata. Next replaces nested metadata objects, so Open Graph, Twitter and robots are
 * always complete here.
 * - `title` goes through the layout template ("… | DevJobs") unless `absoluteTitle` is set.
 * - `canonicalPath` points the canonical elsewhere (a duplicate listing at its primary).
 * - `noindex` pages keep `follow` so their links still count.
 */
export function pageMetadata({
  title,
  absoluteTitle = false,
  description = SITE_DESCRIPTION,
  path,
  canonicalPath = path,
  noindex = false,
  type = 'website',
}: {
  title: string;
  absoluteTitle?: boolean;
  description?: string;
  path: string;
  canonicalPath?: string;
  noindex?: boolean;
  type?: 'website' | 'article';
}): Metadata {
  const fullTitle = absoluteTitle ? title : TITLE_TEMPLATE.replace('%s', title);
  const robots = noindex ? NOT_INDEXABLE : INDEXABLE;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: absoluteUrl(canonicalPath),
      types: { 'application/rss+xml': '/feed.xml' },
    },
    openGraph: {
      title: fullTitle,
      description,
      url: absoluteUrl(canonicalPath),
      type,
      locale: 'en_US',
      siteName: SITE_NAME,
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: fullTitle,
      description,
      images: [OG_IMAGE.url],
    },
    robots: { ...robots },
  };
}
