/**
 * Site navigation as data. Header, mobile menu and footer render from here.
 *
 * `live: false` entries are planned routes that do not exist yet; they are filtered out so the
 * site never links to a 404. Flip `live` to true when the route ships.
 */

export interface NavLink {
  href: string;
  label: string;
  live: boolean;
  /** Opens another site; rendered as a plain <a> with rel="noopener noreferrer". */
  external?: boolean;
  /** Path prefixes that mark this item as current (defaults to href). */
  match?: string[];
  /**
   * The target renders on demand (it reads the query string), so the header link must not
   * prefetch it: a prefetch of a dynamic route is a server render on the Worker, and the header
   * is on every page. Static targets are prefetched from the cache, which costs next to nothing.
   */
  dynamic?: boolean;
}

export interface NavGroup {
  title: string;
  links: NavLink[];
}

export const PRIMARY_NAV: NavLink[] = [
  { href: '/jobs', label: 'Jobs', live: true, match: ['/jobs'], dynamic: true },
  { href: '/remote-jobs', label: 'Browse', live: true },
  { href: '/companies', label: 'Companies', live: true },
  { href: '/insights', label: 'Insights', live: true, match: ['/insights', '/salaries'] },
  { href: '/matches', label: 'For you', live: true },
  { href: '/about', label: 'About', live: true },
];

/** Footer group whose links are computed from the registry (see SiteFooter). */
export const SPECIALTIES_TITLE = 'Specialties';

export const SAVED_LINK: NavLink = { href: '/saved', label: 'Saved', live: true };

export const FOOTER_GROUPS: NavGroup[] = [
  {
    title: 'Find work',
    links: [
      { href: '/jobs', label: 'All remote jobs', live: true },
      { href: '/jobs?salary=1', label: 'Jobs with salary', live: true },
      { href: '/remote-jobs', label: 'Browse by skill and role', live: true },
      { href: '/companies', label: 'Companies', live: true },
      { href: '/salaries', label: 'Salaries', live: true },
      { href: '/matches', label: 'Jobs for your skills', live: true },
      { href: '/saved', label: 'Saved jobs', live: true },
    ],
  },
  {
    // Filled at render time by SiteFooter (a server component) from the landing-page registry's
    // largest pages; this file is imported by client code and must not import the registry.
    title: SPECIALTIES_TITLE,
    links: [],
  },
  {
    title: 'DevJobs',
    links: [
      { href: '/about', label: 'About & sources', live: true },
      { href: '/insights', label: 'Market data', live: true },
      { href: '/llms.txt', label: 'llms.txt', live: true, external: true },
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
