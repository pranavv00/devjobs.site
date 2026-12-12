/**
 * Site navigation as data. Header, mobile menu and footer render from here.
 *
 * `live: false` entries are planned routes that do not exist yet; they are filtered out so the
 * site never links to a 404. Flip `live` to true when the route ships.
 */
import { CATEGORIES } from '@/shared/seo';

function shortCategory(title: string): string {
  const short = title.replace(/^Remote /, '').replace(/ jobs$/, '');
  return short.charAt(0).toUpperCase() + short.slice(1);
}

export interface NavLink {
  href: string;
  label: string;
  live: boolean;
  /** Opens another site; rendered as a plain <a> with rel="noopener noreferrer". */
  external?: boolean;
  /** Path prefixes that mark this item as current (defaults to href). */
  match?: string[];
}

export interface NavGroup {
  title: string;
  links: NavLink[];
}

export const PRIMARY_NAV: NavLink[] = [
  { href: '/jobs', label: 'Jobs', live: true, match: ['/jobs', '/q/'] },
  { href: '/remote-jobs', label: 'Browse', live: false },
  { href: '/companies', label: 'Companies', live: false },
  { href: '/insights', label: 'Insights', live: false },
  { href: '/matches', label: 'For you', live: true },
  { href: '/about', label: 'About', live: true },
];

export const SAVED_LINK: NavLink = { href: '/saved', label: 'Saved', live: true };

export const FOOTER_GROUPS: NavGroup[] = [
  {
    title: 'Find work',
    links: [
      { href: '/jobs', label: 'All remote jobs', live: true },
      { href: '/jobs?salary=1', label: 'Jobs with salary', live: true },
      { href: '/remote-jobs', label: 'Browse by role', live: false },
      { href: '/companies', label: 'Companies', live: false },
      { href: '/matches', label: 'Jobs for your skills', live: true },
      { href: '/saved', label: 'Saved jobs', live: true },
    ],
  },
  {
    title: 'Specialties',
    links: CATEGORIES.slice(0, 6).map((category) => ({
      href: `/q/${category.slug}`,
      label: shortCategory(category.title),
      live: true,
    })),
  },
  {
    title: 'DevJobs',
    links: [
      { href: '/about', label: 'About & sources', live: true },
      { href: '/insights', label: 'Market data', live: false },
      { href: '/feed.xml', label: 'RSS feed', live: true, external: true },
      { href: '/privacy', label: 'Privacy', live: true },
      { href: '/terms', label: 'Terms', live: true },
      {
        href: 'https://github.com/pranavv00/devjobs.site/issues',
        label: 'Report a problem',
        live: true,
        external: true,
      },
    ],
  },
];

export function liveLinks(links: NavLink[]): NavLink[] {
  return links.filter((link) => link.live);
}

export function isCurrent(link: NavLink, pathname: string): boolean {
  return (link.match ?? [link.href]).some((prefix) =>
    prefix.endsWith('/')
      ? pathname.startsWith(prefix)
      : pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
