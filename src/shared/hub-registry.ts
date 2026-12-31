/**
 * Landing-page registry: the single source of truth for which landing pages exist, whether they
 * are indexable and when they last changed. Server only (it reads the job index).
 *
 * Everything is derived from the live catalog on each refresh: nothing here lists pages by hand.
 * Routes, sitemaps, feeds, llms.txt, navigation and internal links all read this registry, so a page
 * appears, updates and disappears with the data.
 *
 * Inputs are the catalog's live primaries (archived and cross-source duplicates already excluded)
 * filtered by `isIndexableJob`, which also keeps only engineering roles. Rules and thresholds live in
 * hub-config.ts; page copy (titles, answers, FAQs) in hub-copy.ts.
 *
 * Namespace (one per URL level):
 * - /remote-jobs/{slug}: reserved words, then levels, then types, then roles, then skills
 *   (NAMESPACE_PRECEDENCE). The first family to claim a slug owns it.
 * - /remote-jobs/in/{place}: countries, then regions (PLACE_PRECEDENCE).
 * - /remote-jobs/{skill-or-role}/{level} and /remote-jobs/{skill-or-role}/in/{place}: combinations.
 * - /companies/{slug}: canonical company key (companies.ts).
 * - /salaries/{skill-or-role}: same slugs as the landing pages.
 */
import generatedIndex from '../generated/job-index.json';
import { getActiveJobs, type IndexedJob } from './catalog';
import { bestCompanyName, companyKey } from './companies';
import { isIndexableJob } from './indexability';
import { sortJobs } from './jobs';
import { COUNTRIES, countryByCode } from './locations';
import { REGIONS, regionLabel, regionMembers, regionsOfCountry, relatedRegions } from './regions';
import { canSyndicate } from './sources';
import { salaryStats, TARGETED_MAX_COUNTRIES } from './stats';
import { ROLE_INFO, TECH_LABELS, isEngineeringRole } from './vocabulary';
import {
  COMBO_MIN_COMPANIES,
  COMBO_MIN_JOBS,
  COMPANY_INDEX_MIN_JOBS,
  EXIST_MIN_JOBS,
  INDEX_MIN_JOBS,
  LEVELS,
  NAMESPACE_PRECEDENCE,
  NEAR_DUPLICATE_SHARE,
  PLACE_PRECEDENCE,
  RESERVED_SEGMENTS,
  SALARY_PAGE_MIN_SAMPLE,
  TYPES,
  type FacetValue,
} from './hub-config';

export type FacetKind = 'skill' | 'role' | 'level' | 'type' | 'country' | 'region' | 'worldwide';
export interface Facet {
  kind: FacetKind;
  /** URL slug ("react", "germany", "senior"). */
  slug: string;
  /** ISO-2 code for countries, taxonomy/region slug otherwise. */
  key: string;
}
export type HubKind = 'landing' | 'combo' | 'company' | 'salary';

export interface HubPage {
  path: string;
  kind: HubKind;
  /** One facet for landing and salary pages, two (base, then level or place) for combinations. */
  facets: Facet[];
  /** Listings counted by the page, best first (recency, then quality). Engineering primaries only. */
  jobs: IndexedJob[];
  count: number;
  /** Distinct companies among `jobs`. */
  companies: number;
  /**
   * Place pages only: listings open worldwide that do not name the place. Shown as a separate
   * group with its own count and never added to `count`.
   */
  worldwideJobs?: IndexedJob[];
  /** Place pages only: listings naming the place among ≤ TARGETED_MAX_COUNTRIES countries. */
  targeted?: number;
  indexable: boolean;
  /** Why an existing page is noindex. */
  noindexReason?: string;
  /** Newest listing date on the page (ISO); the sitemap's lastmod. */
  lastmod: string | null;
  /** Combination pages: the base (skill/role) page and the level or place page. */
  parents?: string[];
  /** Company pages. */
  company?: CompanyInfo;
  /** Salary pages: postings with usable annual USD pay. */
  paySample?: number;
}
export interface CompanyInfo {
  slug: string;
  name: string;
  logo?: string;
  /** Live listings at this company outside engineering (not shown, mentioned with a search link). */
  otherJobs: number;
}

export interface HubRegistry {
  /** When the listing index was generated from the scraped snapshot (ISO). */
  snapshotAt: string;
  /** Engineering live primaries, best first. */
  jobs: IndexedJob[];
  newest: string | null;
  pages: Map<string, HubPage>;
  landings: HubPage[];
  combos: HubPage[];
  companies: HubPage[];
  salaries: HubPage[];
  /** Company page by company slug. */
  companyBySlug: Map<string, HubPage>;
  /** Milliseconds the last build took. */
  buildMs: number;
}

// ---------------------------------------------------------------------------------------------
// Namespace

export interface NamespaceEntry {
  family: (typeof NAMESPACE_PRECEDENCE)[number];
  facet?: Facet;
}
export interface Collision {
  slug: string;
  winner: string;
  loser: string;
}

/** Candidates for /remote-jobs/{slug} from the static vocabulary, in precedence order. */
function firstSegmentCandidates(): (NamespaceEntry & { slug: string })[] {
  const out: (NamespaceEntry & { slug: string })[] = [];
  for (const family of NAMESPACE_PRECEDENCE) {
    if (family === 'reserved')
      for (const slug of RESERVED_SEGMENTS)
        out.push({
          family,
          slug,
          ...(slug === 'worldwide' ? { facet: { kind: 'worldwide', slug, key: slug } } : {}),
        });
    if (family === 'level')
      for (const { slug } of LEVELS)
        out.push({ family, slug, facet: { kind: 'level', slug, key: slug } });
    if (family === 'type')
      for (const { slug } of TYPES)
        out.push({ family, slug, facet: { kind: 'type', slug, key: slug } });
    if (family === 'role')
      for (const slug of Object.keys(ROLE_INFO))
        if (isEngineeringRole(slug))
          out.push({ family, slug, facet: { kind: 'role', slug, key: slug } });
    if (family === 'skill')
      for (const slug of Object.keys(TECH_LABELS))
        out.push({ family, slug, facet: { kind: 'skill', slug, key: slug } });
  }
  return out;
}

/**
 * The resolved first-segment namespace plus every collision the precedence had to settle. The test
 * suite asserts there are none, so precedence is a safety net, not a routine path.
 */
export function firstSegmentNamespace(): {
  map: Map<string, NamespaceEntry>;
  collisions: Collision[];
} {
  const map = new Map<string, NamespaceEntry>();
  const collisions: Collision[] = [];
  for (const { slug, ...entry } of firstSegmentCandidates()) {
    const existing = map.get(slug);
    if (existing) {
      collisions.push({ slug, winner: existing.family, loser: entry.family });
      continue;
    }
    map.set(slug, entry);
  }
  return { map, collisions };
}

/** Candidates for /remote-jobs/in/{place}, countries first. */
export function placeNamespace(): { map: Map<string, Facet>; collisions: Collision[] } {
  const map = new Map<string, Facet>();
  const collisions: Collision[] = [];
  for (const family of PLACE_PRECEDENCE) {
    const facets: Facet[] =
      family === 'country'
        ? COUNTRIES.map((country) => ({ kind: 'country', slug: country.slug, key: country.code }))
        : REGIONS.map((region) => ({ kind: 'region', slug: region.slug, key: region.slug }));
    for (const facet of facets) {
      const existing = map.get(facet.slug);
      if (existing) {
        collisions.push({ slug: facet.slug, winner: existing.kind, loser: facet.kind });
        continue;
      }
      map.set(facet.slug, facet);
    }
  }
  return { map, collisions };
}

// ---------------------------------------------------------------------------------------------
// Paths

export function facetPath(facet: Facet): string {
  if (facet.kind === 'country' || facet.kind === 'region') return `/remote-jobs/in/${facet.slug}`;
  return `/remote-jobs/${facet.slug}`;
}
export function comboPath(base: Facet, second: Facet): string {
  return second.kind === 'country' || second.kind === 'region'
    ? `/remote-jobs/${base.slug}/in/${second.slug}`
    : `/remote-jobs/${base.slug}/${second.slug}`;
}
export function companyPath(slug: string): string {
  return `/companies/${slug}`;
}
export function salaryPath(facet: Facet): string {
  return `/salaries/${facet.slug}`;
}
/** Feed URL for an indexable single-facet landing page. */
export function feedPath(page: Pick<HubPage, 'path'>): string {
  return `/feeds${page.path}.xml`;
}

/** The equivalent /jobs search (a noindex page) for a set of facets. */
export function searchHref(facets: Facet[]): string {
  const params = new URLSearchParams();
  let place = false;
  for (const facet of facets) {
    if (facet.kind === 'skill') params.set('skill', facet.key);
    if (facet.kind === 'role') params.set('role', facet.key);
    if (facet.kind === 'country') {
      params.set('country', facet.key);
      place = true;
    }
    if (facet.kind === 'region') {
      params.set('region', facet.key);
      place = true;
    }
    if (facet.kind === 'level' || facet.kind === 'type') {
      const value = [...LEVELS, ...TYPES].find((item) => item.slug === facet.slug)!;
      const [key, v] = value.search.split('=');
      params.set(key, v);
    }
  }
  if (place) params.set('strict', '1');
  const query = params.toString();
  return query ? `/jobs?${query}` : '/jobs';
}

// ---------------------------------------------------------------------------------------------
// Build

// The scraper's refresh time when known; the build time only as a fallback.
const INDEX_TIMES = generatedIndex as { snapshotAt?: string; generatedAt?: string };
const SNAPSHOT_AT: string =
  INDEX_TIMES.snapshotAt ?? INDEX_TIMES.generatedAt ?? new Date(0).toISOString();

// Parsed listing dates, cached per record (records are immutable within a catalog snapshot).
const postedTimes = new WeakMap<IndexedJob, number>();
function postedTime(job: IndexedJob): number {
  let time = postedTimes.get(job);
  if (time === undefined) postedTimes.set(job, (time = Date.parse(job.posted_at)));
  return time;
}
function newestDate(lists: IndexedJob[][]): string | null {
  let best = -Infinity;
  for (const list of lists)
    for (const job of list) {
      const time = postedTime(job);
      if (time > best) best = time;
    }
  return Number.isFinite(best) ? new Date(best).toISOString() : null;
}
const companyOf = (job: IndexedJob) => job.companySlug ?? companyKey(job.company);
function distinctCompanies(jobs: IndexedJob[]): number {
  const set = new Set<string>();
  for (const job of jobs) set.add(companyOf(job));
  return set.size;
}

// Region containment, precomputed: CONTAINING[a] = regions whose members include all of a's.
const CONTAINING = new Map(
  REGIONS.map((a) => {
    const members = regionMembers(a.slug);
    return [
      a.slug,
      REGIONS.filter((b) => {
        const outer = regionMembers(b.slug);
        return [...members].every((code) => outer.has(code));
      }).map((b) => b.slug),
    ];
  }),
);
/** Member-country count used to prefer the narrower of two near-identical places. */
function placeSize(facet: Facet): number {
  return facet.kind === 'country' ? 1 : regionMembers(facet.key).size;
}

/** Per-job facets, computed once per build and reused by the combination pass. */
interface JobFacets {
  levels: Facet[];
  /** Countries and regions the job counts for, and whether it targets them. */
  places: { facet: Facet; targeted: boolean }[];
}

interface Bucket {
  facet: Facet;
  jobs: IndexedJob[];
  targeted: number;
}
function bucketMap() {
  const map = new Map<Facet, Bucket>();
  return {
    map,
    add(facet: Facet, job: IndexedJob, targeted = false) {
      let bucket = map.get(facet);
      if (!bucket) map.set(facet, (bucket = { facet, jobs: [], targeted: 0 }));
      bucket.jobs.push(job);
      if (targeted) bucket.targeted++;
    },
  };
}

/** Jaccard similarity of two job sets is at least `share` (cheap size check first). */
function nearDuplicate(a: HubPage, b: { page: HubPage; set: Set<IndexedJob> }, share: number) {
  const small = Math.min(a.count, b.page.count),
    large = Math.max(a.count, b.page.count);
  if (small / large < share) return false;
  let shared = 0;
  for (const job of a.jobs) if (b.set.has(job)) shared++;
  return shared / (a.count + b.page.count - shared) >= share;
}
const isPlace = (facet: Facet) => facet.kind === 'country' || facet.kind === 'region';

/**
 * Near-duplicates: a page whose listings are at least NEAR_DUPLICATE_SHARE identical (Jaccard) to
 * another indexable page's adds nothing for a searcher. It stays for people but is noindex. The
 * larger page is kept, except between two places, where the narrower place is kept (Europe over
 * EMEA, Asia over APAC): same listings, more precise name. `pages` must be largest first.
 */
function markNearDuplicates(pages: HubPage[], placeOf: (page: HubPage) => Facet | undefined) {
  const kept: { page: HubPage; set: Set<IndexedJob> }[] = [];
  for (const page of pages) {
    if (!page.indexable) continue;
    // Only like with like: places against places, other facets against other facets (a role
    // page and a country page answer different searches even when their listings overlap).
    const index = kept.findIndex(
      (other) =>
        Boolean(placeOf(other.page)) === Boolean(placeOf(page)) &&
        nearDuplicate(page, other, NEAR_DUPLICATE_SHARE),
    );
    if (index < 0) {
      kept.push({ page, set: new Set(page.jobs) });
      continue;
    }
    const twin = kept[index].page;
    const mine = placeOf(page),
      theirs = placeOf(twin);
    if (mine && theirs && placeSize(mine) < placeSize(theirs)) {
      twin.indexable = false;
      twin.noindexReason = `Near-duplicate of ${page.path}`;
      kept[index] = { page, set: new Set(page.jobs) };
    } else {
      page.indexable = false;
      page.noindexReason = `Near-duplicate of ${twin.path}`;
    }
  }
}

const PRECEDENCE_ORDER: FacetKind[] = [
  'worldwide',
  'level',
  'type',
  'role',
  'skill',
  'country',
  'region',
];

function build(active: IndexedJob[]): HubRegistry {
  const started = performance.now();
  const jobs = sortJobs(active.filter(isIndexableJob), 'newest');
  const { map: firstSegment } = firstSegmentNamespace();
  const { map: places } = placeNamespace();
  const countryFacet = new Map<string, Facet>();
  const regionFacet = new Map<string, Facet>();
  for (const facet of places.values())
    (facet.kind === 'country' ? countryFacet : regionFacet).set(facet.key, facet);
  const facetFor = (kind: FacetKind, key: string): Facet | undefined => {
    const entry = firstSegment.get(key);
    return entry?.facet?.kind === kind ? entry.facet : undefined;
  };

  // 1. Single-facet buckets, one pass over the listings.
  const facts = new Map<IndexedJob, JobFacets>();
  const buckets = bucketMap();
  const worldwideAll: IndexedJob[] = [];
  const levelFacets = LEVELS.map((value) => [value, facetFor('level', value.slug)] as const);
  const typeFacets = TYPES.map((value) => [value, facetFor('type', value.slug)] as const);
  for (const job of jobs) {
    for (const skill of new Set(job.skills ?? [])) {
      const facet = facetFor('skill', skill);
      if (facet) buckets.add(facet, job);
    }
    const role = job.role && facetFor('role', job.role);
    if (role) buckets.add(role, job);
    const levels: Facet[] = [];
    for (const [value, facet] of levelFacets)
      if (facet && value.test(job)) {
        buckets.add(facet, job);
        levels.push(facet);
      }
    for (const [value, facet] of typeFacets) if (facet && value.test(job)) buckets.add(facet, job);

    // Places. Countries are strict (the listing names the country). Regions follow the /jobs
    // region filter: the listing names the region (or a nested one) or lists a member country.
    const countries = job.countries ?? [];
    const countriesTargeted = countries.length > 0 && countries.length <= TARGETED_MAX_COUNTRIES;
    const jobPlaces: JobFacets['places'] = [];
    const viaCountry = new Set<string>();
    for (const code of new Set(countries)) {
      const facet = countryFacet.get(code);
      if (facet) jobPlaces.push({ facet, targeted: countriesTargeted });
      for (const slug of regionsOfCountry(code)) viaCountry.add(slug);
    }
    const named = new Set<string>(),
      narrower = new Set<string>();
    for (const slug of job.regions ?? []) {
      for (const related of relatedRegions(slug)) named.add(related);
      for (const outer of CONTAINING.get(slug) ?? []) narrower.add(outer);
    }
    for (const slug of new Set([...named, ...viaCountry])) {
      const facet = regionFacet.get(slug);
      if (facet)
        jobPlaces.push({
          facet,
          targeted: narrower.has(slug) || (countriesTargeted && viaCountry.has(slug)),
        });
    }
    for (const { facet, targeted } of jobPlaces) buckets.add(facet, job, targeted);
    facts.set(job, { levels, places: jobPlaces });
    if (job.worldwide) worldwideAll.push(job);
  }
  const worldwideFacet = firstSegment.get('worldwide')?.facet;
  if (worldwideFacet) for (const job of worldwideAll) buckets.add(worldwideFacet, job);

  // 2. Single-facet pages.
  const landings: HubPage[] = [];
  for (const bucket of buckets.map.values()) {
    if (bucket.jobs.length < EXIST_MIN_JOBS) continue;
    const place = isPlace(bucket.facet);
    let worldwideJobs: IndexedJob[] | undefined;
    if (place) {
      const inside = new Set(bucket.jobs);
      worldwideJobs = worldwideAll.filter((job) => !inside.has(job));
    }
    const measure = place ? bucket.targeted : bucket.jobs.length;
    const indexable = measure >= INDEX_MIN_JOBS;
    landings.push({
      path: facetPath(bucket.facet),
      kind: 'landing',
      facets: [bucket.facet],
      jobs: bucket.jobs,
      count: bucket.jobs.length,
      companies: distinctCompanies(bucket.jobs),
      ...(place ? { worldwideJobs, targeted: bucket.targeted } : {}),
      indexable,
      ...(indexable
        ? {}
        : {
            noindexReason: place
              ? `Fewer than ${INDEX_MIN_JOBS} listings target this place`
              : `Fewer than ${INDEX_MIN_JOBS} live listings`,
          }),
      lastmod: newestDate([bucket.jobs, worldwideJobs ?? []]),
    });
  }
  // Largest first; ties by family precedence, then path (deterministic).
  landings.sort(
    (a, b) =>
      b.count - a.count ||
      PRECEDENCE_ORDER.indexOf(a.facets[0].kind) - PRECEDENCE_ORDER.indexOf(b.facets[0].kind) ||
      (a.path < b.path ? -1 : 1),
  );
  markNearDuplicates(landings, (page) => (isPlace(page.facets[0]) ? page.facets[0] : undefined));
  const pages = new Map<string, HubPage>(landings.map((page) => [page.path, page]));

  // 3. Combinations: skill or role × level or place. Places qualify only when their own page is
  // indexable: "Python jobs in Bouvet Island" (named only in long pan-regional lists) is noise.
  const comboPlaces = new Set(
    landings.filter((page) => page.indexable && isPlace(page.facets[0])).map((p) => p.facets[0]),
  );
  const combos: HubPage[] = [];
  for (const base of landings) {
    const baseFacet = base.facets[0];
    if (baseFacet.kind !== 'skill' && baseFacet.kind !== 'role') continue;
    if (base.count < COMBO_MIN_JOBS) continue;
    const groups = bucketMap();
    for (const job of base.jobs) {
      const jobFacts = facts.get(job)!;
      for (const facet of jobFacts.levels) groups.add(facet, job);
      for (const { facet, targeted } of jobFacts.places)
        if (comboPlaces.has(facet)) groups.add(facet, job, targeted);
    }
    const baseCombos: HubPage[] = [];
    for (const group of groups.map.values()) {
      if (group.jobs.length < COMBO_MIN_JOBS) continue;
      if (distinctCompanies(group.jobs) < COMBO_MIN_COMPANIES) continue;
      const second = group.facet;
      const place = isPlace(second);
      const secondPage = pages.get(facetPath(second));
      let worldwideJobs: IndexedJob[] | undefined;
      if (place) {
        const inside = new Set(group.jobs);
        worldwideJobs = base.jobs.filter((job) => job.worldwide && !inside.has(job));
      }
      let noindexReason: string | undefined;
      if (place && group.targeted < COMBO_MIN_JOBS)
        noindexReason = `Fewer than ${COMBO_MIN_JOBS} listings target this place`;
      else if (group.jobs.length / base.count >= NEAR_DUPLICATE_SHARE)
        noindexReason = `Near-duplicate of ${base.path}`;
      else if (secondPage && group.jobs.length / secondPage.count >= NEAR_DUPLICATE_SHARE)
        noindexReason = `Near-duplicate of ${secondPage.path}`;
      baseCombos.push({
        path: comboPath(baseFacet, second),
        kind: 'combo',
        facets: [baseFacet, second],
        jobs: group.jobs,
        count: group.jobs.length,
        companies: distinctCompanies(group.jobs),
        ...(place ? { worldwideJobs, targeted: group.targeted } : {}),
        indexable: !noindexReason,
        ...(noindexReason ? { noindexReason } : {}),
        lastmod: newestDate([group.jobs, worldwideJobs ?? []]),
        parents: [base.path, ...(secondPage ? [secondPage.path] : [])],
      });
    }
    baseCombos.sort((a, b) => b.count - a.count || (a.path < b.path ? -1 : 1));
    // Places under one base: "Python in EMEA" and "Python in Europe" are the same listings.
    markNearDuplicates(
      baseCombos.filter((page) => isPlace(page.facets[1])),
      (page) => page.facets[1],
    );
    combos.push(...baseCombos);
  }
  combos.sort((a, b) => b.count - a.count || (a.path < b.path ? -1 : 1));
  for (const page of combos) pages.set(page.path, page);

  // 4. Companies: every company with a live developer listing.
  const byCompany = new Map<string, IndexedJob[]>();
  for (const job of jobs) {
    const key = companyOf(job);
    const list = byCompany.get(key);
    if (list) list.push(job);
    else byCompany.set(key, [job]);
  }
  const otherJobs = new Map<string, number>();
  for (const job of active)
    if (!isIndexableJob(job)) {
      const key = companyOf(job);
      if (byCompany.has(key)) otherJobs.set(key, (otherJobs.get(key) ?? 0) + 1);
    }
  const companies: HubPage[] = [];
  const companyBySlug = new Map<string, HubPage>();
  for (const [slug, list] of byCompany) {
    const logos = new Map<string, number>();
    for (const job of list)
      if (job.companyLogo) logos.set(job.companyLogo, (logos.get(job.companyLogo) ?? 0) + 1);
    const logo = [...logos].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
    const indexable = list.length >= COMPANY_INDEX_MIN_JOBS;
    const page: HubPage = {
      path: companyPath(slug),
      kind: 'company',
      facets: [],
      jobs: list,
      count: list.length,
      companies: 1,
      indexable,
      ...(indexable
        ? {}
        : { noindexReason: `Fewer than ${COMPANY_INDEX_MIN_JOBS} open developer roles` }),
      lastmod: newestDate([list]),
      company: {
        slug,
        name: bestCompanyName(list.map((job) => job.company)),
        ...(logo ? { logo } : {}),
        otherJobs: otherJobs.get(slug) ?? 0,
      },
    };
    companies.push(page);
    companyBySlug.set(slug, page);
    pages.set(page.path, page);
  }
  companies.sort((a, b) => b.count - a.count || (a.company!.slug < b.company!.slug ? -1 : 1));

  // 5. Salary pages: skills and roles with enough annual USD pay.
  const salaries: HubPage[] = [];
  for (const base of landings) {
    const facet = base.facets[0];
    if (facet.kind !== 'skill' && facet.kind !== 'role') continue;
    const pay = salaryStats(base.jobs, SALARY_PAGE_MIN_SAMPLE).annualUsd;
    if (!pay) continue;
    const page: HubPage = {
      path: salaryPath(facet),
      kind: 'salary',
      facets: [facet],
      jobs: base.jobs,
      count: base.count,
      companies: base.companies,
      indexable: true,
      lastmod: base.lastmod,
      paySample: pay.n,
      parents: [base.path],
    };
    salaries.push(page);
    pages.set(page.path, page);
  }
  salaries.sort((a, b) => b.paySample! - a.paySample! || (a.path < b.path ? -1 : 1));

  return {
    snapshotAt: SNAPSHOT_AT,
    jobs,
    newest: newestDate([jobs]),
    pages,
    landings,
    combos,
    companies,
    salaries,
    companyBySlug,
    buildMs: performance.now() - started,
  };
}

// Memoised per isolate. The catalog recomputes archival once a minute and returns new arrays; the
// registry is rebuilt only when the set of live listings actually changed.
let memo: { signature: string; registry: HubRegistry } | undefined;
function signature(active: IndexedJob[]): string {
  let hash = 0;
  for (const job of active) hash = (hash * 31 + job.detail) | 0;
  return `${active.length}:${hash}`;
}
export function hubRegistry(): HubRegistry {
  const active = getActiveJobs();
  const key = signature(active);
  if (memo?.signature !== key) memo = { signature: key, registry: build(active) };
  return memo.registry;
}
/** Build without the memo (tests and timing). */
export function buildHubRegistry(active: IndexedJob[] = getActiveJobs()): HubRegistry {
  return build(active);
}

// ---------------------------------------------------------------------------------------------
// Lookups

export function findHub(path: string): HubPage | undefined {
  return hubRegistry().pages.get(path);
}
/** /remote-jobs/{...segments} → page, if it exists. */
export function findLanding(segments: string[]): HubPage | undefined {
  const page = findHub(`/remote-jobs/${segments.join('/')}`);
  return page && (page.kind === 'landing' || page.kind === 'combo') ? page : undefined;
}
export function findCompanyPage(slug: string): HubPage | undefined {
  return hubRegistry().companyBySlug.get(slug);
}
export function findSalaryPage(slug: string): HubPage | undefined {
  const page = findHub(`/salaries/${slug}`);
  return page?.kind === 'salary' ? page : undefined;
}
/** Every page that exists, including noindex ones. */
export function allHubPages(): HubPage[] {
  return [...hubRegistry().pages.values()];
}
export function indexableHubPages(): HubPage[] {
  return allHubPages().filter((page) => page.indexable);
}
/** Indexable single-facet landing pages carry an RSS feed. */
export function hasFeed(page: HubPage): boolean {
  return page.kind === 'landing' && page.indexable;
}
/**
 * Whether a page links to its feed: the "RSS feed" link in its header and the
 * `<link rel="alternate">` in its head.
 *
 * A feed only carries listings we may hand on (canSyndicate in sources.ts). A page whose listings
 * all come from sources that do not allow republishing therefore has a valid feed with no items;
 * on Dec 31 2026 that was India (142 jobs), Colombia, Chile and Peru. Those pages used to invite
 * visitors and feed readers to subscribe to a feed that never shows a job.
 *
 * Deliberately separate from hasFeed: the feed URL itself keeps working for every page hasFeed
 * accepts, so a reader that is already subscribed never gets a 404 when the mix of sources on a
 * page changes at the next data refresh. Only the invitation to subscribe is withheld.
 */
export function advertisesFeed(page: HubPage): boolean {
  return hasFeed(page) && page.jobs.some(canSyndicate);
}

/** Landing page for one facet, if it exists. */
export function facetPage(kind: FacetKind, key: string): HubPage | undefined {
  if (kind === 'country' || kind === 'region') {
    const facet = placeNamespace().map.get(
      kind === 'country' ? (countryByCode(key)?.slug ?? '') : key,
    );
    return facet?.kind === kind ? findHub(facetPath(facet)) : undefined;
  }
  if (kind === 'worldwide') return findHub('/remote-jobs/worldwide');
  const page = findHub(`/remote-jobs/${key}`);
  return page?.facets[0]?.kind === kind ? page : undefined;
}

/** Facet label for a place key (used in copy and tables). */
export function placeName(facet: Facet): string {
  return facet.kind === 'country'
    ? (countryByCode(facet.key)?.name ?? facet.key)
    : regionLabel(facet.key);
}
export const levelOrType = (slug: string): FacetValue | undefined =>
  [...LEVELS, ...TYPES].find((value) => value.slug === slug);
