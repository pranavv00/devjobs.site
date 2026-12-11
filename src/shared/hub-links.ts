/**
 * Internal links computed from the landing-page registry: related pages, links for a job, the
 * homepage browse sections and the footer. Only pages that exist are linked; indexable ones are
 * preferred. Every count beside a link is the count the target page shows, unless the link says
 * otherwise in its description. Server only.
 */
import { companyKey } from './companies';
import { regionsOfCountry, regionMembers } from './regions';
import { isIndexableJob } from './indexability';
import { slugify, type CatalogJob } from './jobs';
import { resolveTech } from './vocabulary';
import type { IndexedJob } from './catalog';
import { count as fmt, usdK } from './hub-format';
import { coSkills, facetLabel, pagePay, pageNames, pageStats, subjectText } from './hub-copy';
import {
  comboPath,
  facetPage,
  findHub,
  hubRegistry,
  placeNamespace,
  type Facet,
  type HubPage,
} from './hub-registry';
import { LEVELS } from './hub-config';

export interface BrowseLink {
  href: string;
  label: string;
  count?: number;
}
export interface BrowseSection {
  title: string;
  links: BrowseLink[];
  more?: { href: string; label: string };
}
export interface RelatedLink extends BrowseLink {
  /** Optional context line ("12 of 40 open roles"). */
  description?: string;
  countLabel?: string;
}
export interface RelatedGroup {
  id: string;
  title: string;
  links: RelatedLink[];
}

const isPlace = (facet: Facet) => facet.kind === 'country' || facet.kind === 'region';
/** Indexable pages first, then larger first; at most `limit`. */
function prefer(pages: (HubPage | undefined)[], limit: number): HubPage[] {
  const seen = new Set<string>();
  return pages
    .filter((page): page is HubPage => {
      if (!page || seen.has(page.path)) return false;
      seen.add(page.path);
      return true;
    })
    .sort((a, b) => Number(b.indexable) - Number(a.indexable) || b.count - a.count)
    .slice(0, limit);
}
const link = (page: HubPage, label = pageNames(page).short): RelatedLink => ({
  href: page.path,
  label,
  count: page.count,
});

/** Second facets (levels, places) whose combination with `base` exists. */
function combosOf(base: HubPage): HubPage[] {
  const registry = hubRegistry();
  return registry.combos.filter((combo) => combo.parents?.[0] === base.path);
}
/** Combination pages that share this place or level with other bases. */
function combosWithSecond(second: Facet): HubPage[] {
  return hubRegistry().combos.filter(
    (combo) => combo.facets[1].kind === second.kind && combo.facets[1].key === second.key,
  );
}

function companyLinks(page: HubPage, limit = 8): RelatedLink[] {
  const registry = hubRegistry();
  return pageStats(page)
    .companies.map((entry) => ({ entry, target: registry.companyBySlug.get(entry.key) }))
    .filter(({ target }) => target)
    .sort((a, b) => Number(b.target!.indexable) - Number(a.target!.indexable))
    .slice(0, limit)
    .map(({ entry, target }) => ({
      href: target!.path,
      label: target!.company!.name,
      count: entry.count,
      countLabel: 'matching jobs',
      description:
        entry.count === target!.count
          ? undefined
          : `${fmt(entry.count)} of ${fmt(target!.count)} open roles`,
    }));
}

/** Related-page groups for a landing, combination or company page. */
export function relatedGroups(page: HubPage): RelatedGroup[] {
  const groups: RelatedGroup[] = [];
  const stats = pageStats(page);
  const push = (id: string, title: string, links: RelatedLink[]) => {
    const filtered = links.filter((item) => item.href !== page.path);
    if (filtered.length) groups.push({ id, title, links: filtered });
  };
  const skillPages = (limit: number) =>
    prefer(
      coSkills(page, stats).map((item) => facetPage('skill', item.key)),
      limit,
    );
  const rolePages = (limit: number) =>
    prefer(
      stats.roles.map((item) => facetPage('role', item.key)),
      limit,
    );
  const placePages = (limit: number) =>
    prefer(
      [
        ...stats.countries.map((item) => facetPage('country', item.key)),
        ...(stats.worldwide ? [facetPage('worldwide', 'worldwide')] : []),
      ],
      limit,
    );

  if (page.kind === 'company') {
    push(
      'skills',
      'Skills this company asks for',
      skillPages(8).map((p) => link(p)),
    );
    push(
      'roles',
      'Roles',
      rolePages(6).map((p) => link(p)),
    );
    push(
      'places',
      'Where its roles are open',
      placePages(6).map((p) => link(p)),
    );
    return groups;
  }

  const [first, second] = page.facets;
  if (page.kind === 'combo') {
    const base = findHub(page.parents![0]);
    const other = page.parents![1] ? findHub(page.parents![1]) : undefined;
    push(
      'up',
      'Broader pages',
      [base, other].filter((p): p is HubPage => Boolean(p)).map((p) => link(p)),
    );
    if (base) {
      const siblings = combosOf(base).filter((combo) => combo.facets[1].kind === second.kind);
      push(
        'siblings',
        isPlace(second)
          ? `${facetLabel(first)} jobs in other places`
          : `${facetLabel(first)} jobs by seniority`,
        prefer(siblings, 12).map((p) => link(p)),
      );
    }
    const sameSecond = combosWithSecond(second).filter(
      (combo) => combo.facets[0].kind === first.kind,
    );
    push(
      'same-second',
      isPlace(second)
        ? `Other ${first.kind === 'skill' ? 'skills' : 'roles'} in ${facetLabel(second)}`
        : `Other ${second.slug} ${first.kind === 'skill' ? 'skills' : 'roles'}`,
      prefer(sameSecond, 12).map((p) => link(p)),
    );
    push('companies', 'Companies hiring most', companyLinks(page));
    return groups;
  }

  // Single-facet landing pages.
  if (first.kind === 'skill' || first.kind === 'role') {
    const combos = combosOf(page);
    push(
      'levels',
      'By seniority',
      prefer(
        combos.filter((combo) => combo.facets[1].kind === 'level'),
        LEVELS.length,
      ).map((p) => link(p, facetLabel(p.facets[1]))),
    );
    const places = prefer(
      combos.filter((combo) => isPlace(combo.facets[1])),
      12,
    );
    push(
      'places',
      'By location',
      places.length
        ? places.map((p) => link(p, facetLabel(p.facets[1])))
        : placePages(8).map((p) => link(p)),
    );
    push(
      'skills',
      first.kind === 'skill' ? 'Skills often asked alongside' : 'Skills these roles ask for',
      skillPages(12).map((p) => link(p)),
    );
    push(
      'roles',
      first.kind === 'skill' ? `Roles that ask for ${subjectText(first)}` : 'Other roles',
      (first.kind === 'skill'
        ? rolePages(8)
        : prefer(
            hubRegistry().landings.filter((p) => p.facets[0].kind === 'role'),
            12,
          )
      ).map((p) => link(p)),
    );
    const salary = findHub(`/salaries/${first.slug}`);
    if (salary)
      push('salary', 'Salaries', [
        {
          href: salary.path,
          label: `${facetLabel(first)} salaries`,
          count: salary.paySample,
          countLabel: 'postings with pay',
        },
      ]);
    push('companies', 'Companies hiring most', companyLinks(page));
    return groups;
  }

  if (isPlace(first)) {
    const here = combosWithSecond(first);
    push(
      'skills',
      `Skills in ${facetLabel(first)}`,
      prefer(
        here.filter((combo) => combo.facets[0].kind === 'skill'),
        12,
      ).map((p) => link(p, facetLabel(p.facets[0]))),
    );
    push(
      'roles',
      `Roles in ${facetLabel(first)}`,
      prefer(
        here.filter((combo) => combo.facets[0].kind === 'role'),
        12,
      ).map((p) => link(p, facetLabel(p.facets[0]))),
    );
    push(
      'nearby',
      'Nearby places',
      nearbyPlaces(first).map((p) => link(p)),
    );
    push('companies', 'Companies hiring most', companyLinks(page));
    return groups;
  }

  // Levels, types and worldwide.
  if (first.kind === 'level') {
    const level = first;
    push(
      'skills',
      `${facetLabel(level)} jobs by skill`,
      prefer(
        combosWithSecond(level).filter((combo) => combo.facets[0].kind === 'skill'),
        12,
      ).map((p) => link(p, facetLabel(p.facets[0]))),
    );
    push(
      'roles',
      `${facetLabel(level)} jobs by role`,
      prefer(
        combosWithSecond(level).filter((combo) => combo.facets[0].kind === 'role'),
        12,
      ).map((p) => link(p, facetLabel(p.facets[0]))),
    );
  } else {
    push(
      'skills',
      'Skills',
      skillPages(12).map((p) => link(p)),
    );
    push(
      'roles',
      'Roles',
      rolePages(8).map((p) => link(p)),
    );
    if (first.kind === 'worldwide')
      push(
        'places',
        'Countries',
        placePages(8).map((p) => link(p)),
      );
  }
  push(
    'siblings',
    'Other ways to browse',
    prefer(
      hubRegistry().landings.filter(
        (p) =>
          p.facets[0].kind === 'level' ||
          p.facets[0].kind === 'type' ||
          p.facets[0].kind === 'worldwide',
      ),
      8,
    ).map((p) => link(p)),
  );
  push('companies', 'Companies hiring most', companyLinks(page));
  return groups;
}

/** Regions containing a country (or nested with a region) and sibling countries. */
function nearbyPlaces(place: Facet): HubPage[] {
  const { map } = placeNamespace();
  const regionPage = (slug: string) => {
    const facet = map.get(slug);
    return facet?.kind === 'region' ? findHub(`/remote-jobs/in/${slug}`) : undefined;
  };
  if (place.kind === 'country') {
    const regions = regionsOfCountry(place.key);
    const siblingCodes = new Set<string>();
    for (const slug of regions)
      if (regionMembers(slug).size <= 30)
        for (const code of regionMembers(slug)) if (code !== place.key) siblingCodes.add(code);
    return prefer(
      [...regions.map(regionPage), ...[...siblingCodes].map((code) => facetPage('country', code))],
      10,
    );
  }
  const members = regionMembers(place.key);
  return prefer(
    [
      ...hubRegistry().landings.filter(
        (p) => p.facets[0].kind === 'region' && p.facets[0].key !== place.key,
      ),
      ...[...members].map((code) => facetPage('country', code)),
    ],
    12,
  );
}

// ---------------------------------------------------------------------------------------------
// Exports for integration (job pages, homepage)

/** The company page for a job, when it exists (companies with a live developer listing). */
export function companyHref(job: Pick<CatalogJob, 'company' | 'companySlug'>): string | undefined {
  const slug = job.companySlug ?? companyKey(job.company);
  return hubRegistry().companyBySlug.get(slug)?.path;
}

/** Skill, role, place and company pages that exist for a job (indexable first). */
export function hubLinksForJob(job: CatalogJob): BrowseLink[] {
  const out: BrowseLink[] = [];
  const add = (page: HubPage | undefined, label?: string) => {
    if (page && !out.some((item) => item.href === page.path))
      out.push({ href: page.path, label: label ?? pageNames(page).h1, count: page.count });
  };
  const engineering = isIndexableJob({ archived: false, role: job.role });
  const role = engineering && job.role ? facetPage('role', job.role) : undefined;
  add(role);
  const skills = engineering
    ? prefer(
        (job.skills ?? []).map((slug) => facetPage('skill', slug)),
        4,
      )
    : [];
  for (const page of skills) add(page);
  if (engineering) {
    const places = prefer(
      [
        ...(job.countries ?? []).map((code) => facetPage('country', code)),
        ...((job as IndexedJob).regions ?? []).map((slug) => facetPage('region', slug)),
        ...(job.worldwide ? [facetPage('worldwide', 'worldwide')] : []),
      ],
      3,
    );
    for (const page of places) add(page);
    // The most specific combination that exists: role (or first skill) in the first place.
    const base = role ?? skills[0];
    const place = places.find((p) => p.facets[0].kind !== 'worldwide');
    if (base && place) add(findHub(comboPath(base.facets[0], place.facets[0])));
  }
  const company = companyHref(job);
  if (company) {
    const page = findHub(company)!;
    out.push({ href: company, label: `${page.company!.name} remote jobs`, count: page.count });
  }
  return out;
}

/** Homepage browse sections: top skills, roles, places, companies and salary highlights. */
export function homeBrowseSections(): BrowseSection[] {
  const registry = hubRegistry();
  const landing = (kind: Facet['kind'] | 'place', limit: number) =>
    registry.landings
      .filter(
        (page) =>
          page.indexable &&
          (kind === 'place'
            ? isPlace(page.facets[0]) || page.facets[0].kind === 'worldwide'
            : page.facets[0].kind === kind),
      )
      .slice(0, limit)
      .map((page) => ({ href: page.path, label: pageNames(page).short, count: page.count }));
  return [
    {
      title: 'Skills',
      links: landing('skill', 12),
      more: { href: '/remote-jobs#skills', label: 'All skills' },
    },
    {
      title: 'Roles',
      links: landing('role', 12),
      more: { href: '/remote-jobs#roles', label: 'All roles' },
    },
    {
      title: 'Places',
      links: landing('place', 12),
      more: { href: '/remote-jobs#places', label: 'All places' },
    },
    {
      title: 'Companies',
      links: registry.companies
        .filter((page) => page.indexable)
        .slice(0, 12)
        .map((page) => ({ href: page.path, label: page.company!.name, count: page.count })),
      more: { href: '/companies', label: 'All companies' },
    },
    {
      title: 'Salaries',
      links: registry.salaries.slice(0, 12).map((page) => ({
        href: page.path,
        label: `${pageNames(page).short}: ${usdK(pagePayMedian(page))} median`,
        count: page.paySample,
      })),
      more: { href: '/salaries', label: 'All salaries' },
    },
  ].filter((section) => section.links.length);
}
function pagePayMedian(page: HubPage): number {
  return pagePay(page).annualUsd?.median ?? 0;
}

/** Footer "Specialties": the largest indexable skill and role pages. */
export function footerSpecialtyLinks(limit = 6): { href: string; label: string }[] {
  return hubRegistry()
    .landings.filter(
      (page) =>
        page.indexable && (page.facets[0].kind === 'skill' || page.facets[0].kind === 'role'),
    )
    .slice(0, limit)
    .map((page) => ({ href: page.path, label: `${pageNames(page).short} jobs` }));
}

/**
 * Where a legacy /q/{slug} category lands, by rule: its search term resolved as a technology
 * ("Node.js" → nodejs), else as a slug in the /remote-jobs namespace ("data analyst" →
 * data-analyst, "lead" → the lead level). The nearest page that exists wins; /remote-jobs otherwise.
 */
export function legacyCategoryTarget(query: string): string {
  const candidates = [resolveTech(query), slugify(query)].filter((slug): slug is string =>
    Boolean(slug),
  );
  for (const slug of candidates) {
    const page = findHub(`/remote-jobs/${slug}`);
    if (page) return page.path;
  }
  return '/remote-jobs';
}
