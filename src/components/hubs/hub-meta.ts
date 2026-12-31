import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { SITE_URL, absoluteUrl, breadcrumbSchema } from '@/shared/seo';
import {
  advertisesFeed,
  feedPath,
  hubConfig,
  pageDescription,
  pageNames,
  pageTitle,
  type HubPage,
} from '@/shared/hubs';

/** Page metadata for a registry page: templated title and description, robots, canonical, feed. */
export function hubMetadata(page: HubPage): Metadata {
  const title = pageTitle(page);
  return withFeed(
    pageMetadata({
      title,
      absoluteTitle: title.length > hubConfig.TITLE_MAX,
      description: pageDescription(page),
      path: page.path,
      noindex: !page.indexable,
    }),
    // advertisesFeed, not hasFeed: a feed with no items is not announced (see hub-registry.ts).
    advertisesFeed(page) ? { href: feedPath(page), title: pageNames(page).h1 } : undefined,
  );
}

/**
 * pageMetadata always announces the site-wide feed; landing pages announce their own feed first.
 * (The `alternates` object is replaced as a whole, so the canonical is carried over.)
 */
export function withFeed(meta: Metadata, feed?: { href: string; title: string }): Metadata {
  const types = {
    'application/rss+xml': [
      ...(feed ? [{ url: feed.href, title: feed.title }] : []),
      { url: '/feed.xml', title: 'DevJobs: all remote developer jobs' },
    ],
  };
  return { ...meta, alternates: { ...meta.alternates, types } };
}

/** CollectionPage + BreadcrumbList. No JobPosting and no FAQPage on landing pages. */
export function hubSchema({
  name,
  description,
  path,
  dateModified,
  breadcrumbs,
}: {
  name: string;
  description: string;
  path: string;
  dateModified: string | null;
  breadcrumbs: { name: string; href?: string }[];
}) {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name,
      description,
      url: absoluteUrl(path),
      inLanguage: 'en',
      isPartOf: { '@id': `${SITE_URL}/#website` },
      ...(dateModified ? { dateModified } : {}),
    },
    breadcrumbSchema(breadcrumbs.map((crumb) => ({ name: crumb.name, path: crumb.href ?? path }))),
  ];
}
