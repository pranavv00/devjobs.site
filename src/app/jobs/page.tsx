import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getActiveJobs, toSummary } from '@/shared/catalog';
import {
  MIN_PAY_OPTIONS,
  TIMEZONE_OFFSETS,
  filterJobs,
  filtersFromParams,
  filtersToParams,
} from '@/shared/jobs';
import { countryStrictCounts, facetCounts } from '@/shared/facets';
import { countryByCode } from '@/shared/locations';
import { REGIONS, regionLabel } from '@/shared/regions';
import { roleLabel, techLabel } from '@/shared/vocabulary';
import { collectionSchema, serializeJsonLd } from '@/shared/seo';
import {
  JobsDirectory,
  type FacetSpec,
  type PlaceOption,
  type PlaceSpec,
  type TimezoneSpec,
} from '@/components/directory/JobsDirectory';
import { canSyndicate } from '@/shared/sources';
import { SearchAlert } from '@/components/directory/SearchAlert';
import { ActiveFilters, jobsUrl, type ActiveFilter } from '@/components/directory/ActiveFilters';
import { RememberSearch } from '@/components/directory/RememberSearch';
import { JobList } from '@/components/jobs/JobRow';
import { JobListKeys } from '@/components/jobs/JobListKeys';
import { withCompanyLogos } from '@/components/jobs/logos';
import {
  currentTime,
  employmentLabel,
  experienceLabel,
  formatCount,
  sourceLabel,
  utcOffset,
} from '@/components/jobs/format';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { EmptyState } from '@/components/ui/EmptyState';
import { ButtonLink } from '@/components/ui/Button';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { Search } from 'lucide-react';
import styles from './jobs.module.css';

export const revalidate = 3600;
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const params = await searchParams;
  return pageMetadata({
    title: 'Remote developer jobs',
    description:
      'Search remote developer jobs by skill, role, where you can work from, seniority, source and published salary. Save your shortlist without signing up.',
    path: '/jobs',
    // Any filtered, sorted or paged view stays out of the index.
    noindex: Object.keys(params).length > 0,
  });
}

/** Twenty rows: enough to scan a screenful and a half, small enough to keep HTML bounded. */
const PAGE_SIZE = 20;
const EXPERIENCE = ['intern', 'junior', 'mid', 'senior', 'lead'];
const TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'INTERN', 'TEMPORARY', 'VOLUNTEER', 'OTHER'];
const DAYS: [string, string][] = [
  ['', 'Any time'],
  ['7', 'Past week'],
  ['1', 'Past 24 hours'],
];

function paginate<T>(items: T[], requested: string | null) {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const parsed = Number(requested);
  const page = Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, pages) : 1;
  const start = (page - 1) * PAGE_SIZE;
  return { items: items.slice(start, start + PAGE_SIZE), page, pages, start, total: items.length };
}

/** Options by count (selected value kept even at zero), labelled on the server. */
function ranked(counts: Record<string, number>, label: (key: string) => string, selected?: string) {
  const entries = Object.entries(counts).filter(([key, n]) => n > 0 || key === selected);
  if (selected && !entries.some(([key]) => key === selected)) entries.push([selected, 0]);
  return entries
    .sort((a, b) => b[1] - a[1] || label(a[0]).localeCompare(label(b[0])))
    .map(([value, count]) => ({ value, label: label(value), count }));
}

/** "$100k+": label for a minimum pay option (annual USD, see `meetsMinPay`). */
const minPayLabel = (min: string) => `$${Number(min) / 1000}k+`;

const countryName = (code: string) => countryByCode(code)?.name ?? code;

export default async function JobsPage({ searchParams }: Props) {
  const values = await searchParams;
  const params = new URLSearchParams(
    Object.entries(values).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value]] : [],
    ),
  );
  const now = currentTime();
  // Catalog records (not browser summaries) so region names, structured pay and quality are
  // available to filters, facets and the "highest pay" sort. Only the visible page is summarised.
  const catalog = getActiveJobs();
  const filters = filtersFromParams(params);
  const matching = filterJobs(catalog, filters, now);
  const results = paginate(matching, params.get('page'));
  // With a country selected, say how each row relates to it ("Germany and 33 more countries")
  // instead of a label that may not mention it at all.
  const inCountry = (job: (typeof results.items)[number]) => {
    const summary = toSummary(job);
    const code = filters.country;
    if (!code || !job.countries?.includes(code) || job.countries.length < 2) return summary;
    const others = job.countries.length - 1;
    const capped = /\d\+ countries/.test(summary.locationLabel ?? '') ? '+' : '';
    return {
      ...summary,
      locationLabel: `${countryName(code)} and ${others}${capped} more ${others === 1 ? 'country' : 'countries'}`,
    };
  };
  const rows = withCompanyLogos(results.items.map(inCountry));
  const counts = facetCounts(catalog, filters, now);
  const strict = Boolean(filters.strict);

  // ---------------------------------------------------------------- Where you can work from
  const countryOption = (code: string): PlaceOption => ({
    value: code,
    label: countryName(code),
    count: (counts.country[code] ?? 0) + (strict ? 0 : counts.worldwide),
  });
  const listed = Object.keys(counts.country).filter((code) => counts.country[code] > 0);
  if (filters.country && !listed.includes(filters.country)) listed.push(filters.country);
  const place: PlaceSpec = {
    topCountries: [...listed]
      .sort((a, b) => (counts.country[b] ?? 0) - (counts.country[a] ?? 0))
      .slice(0, 8)
      .map(countryOption),
    countries: listed.map(countryOption).sort((a, b) => a.label.localeCompare(b.label, 'en')),
    regions: REGIONS.flatMap((region) => {
      const facet = counts.region[region.slug];
      const named = facet.named + facet.viaCountries;
      if (!named && filters.region !== region.slug) return [];
      return [
        {
          value: region.slug,
          label: region.label,
          count: named + (strict ? 0 : counts.regionWorldwide),
        },
      ];
    }),
    worldwide: filters.country ? counts.worldwide : counts.regionWorldwide,
  };
  if (filters.country) {
    const name = countryName(filters.country);
    place.selectedLabel = name;
    // Not `named + counts.worldwide`: that is 0 worldwide when a region and "Named only" are also
    // set. countryStrictCounts explains the case and counts it correctly.
    place.strictCounts = countryStrictCounts(catalog, filters, counts, now);
    place.strictNote = `Named: the listing lists ${name}. Worldwide: the listing says it is open anywhere; “Remote” alone does not count.`;
  } else if (filters.region) {
    const facet = counts.region[filters.region];
    const named = facet ? facet.named + facet.viaCountries : 0;
    const name = regionLabel(filters.region);
    place.selectedLabel = name;
    place.strictCounts = { named, withWorldwide: named + counts.regionWorldwide };
    place.strictNote = `Named: the listing names ${name} or a country in it. Worldwide: the listing says it is open anywhere.`;
  }

  // ---------------------------------------------------------------------- Your time zone
  // Listings that state no time zones pass the filter unless `tz_only=1`.
  const unstated = filters.tzOnly ? 0 : counts.timezoneUnstated;
  const timezone: TimezoneSpec = {
    options: TIMEZONE_OFFSETS.map((offset) => ({
      value: String(offset),
      label: utcOffset(String(offset)),
      count: (counts.timezone[String(offset)] ?? 0) + unstated,
    })),
    unstated: counts.timezoneUnstated,
    ...(filters.tz !== undefined ? { statedOnly: counts.timezone[String(filters.tz)] ?? 0 } : {}),
  };

  // ------------------------------------------------------------------------------ Facets
  const skills = ranked(counts.skill, techLabel, filters.skill);
  const roles = ranked(counts.role, roleLabel, filters.role);
  const sources = ranked(counts.source, sourceLabel, filters.source);
  const facets: FacetSpec[] = [
    {
      name: 'skill',
      field: 'skill',
      legend: 'Skill',
      options: [{ value: '', label: 'Any skill' }, ...skills],
      collapseAfter: 10,
      moreLabel: `All ${skills.length} skills`,
    },
    {
      name: 'role',
      field: 'role',
      legend: 'Role',
      options: [{ value: '', label: 'Any role' }, ...roles],
      collapseAfter: 8,
      moreLabel: `All ${roles.length} roles`,
    },
    {
      name: 'experience',
      field: 'experience',
      legend: 'Seniority',
      options: [
        { value: '', label: 'Any seniority' },
        ...EXPERIENCE.map((value) => ({
          value,
          label: experienceLabel(value),
          count: counts.experience[value] ?? 0,
        })),
      ],
      note: 'From the source’s own field when it has one, otherwise from the job title.',
    },
    {
      name: 'salary',
      field: 'salary',
      legend: 'Pay',
      type: 'checkbox',
      options: [{ value: '1', label: 'Salary listed', count: counts.salary }],
      note: 'Only pay the listing states. Nothing is estimated.',
    },
    {
      // visa=1 / relocation=1: read from each listing's own words at build time (shared/visa.ts).
      name: 'visa',
      field: 'visa',
      legend: 'Visa sponsorship',
      type: 'checkbox',
      options: [{ value: '1', label: 'Says it sponsors visas', count: counts.visa }],
      note: 'Only listings that say so in their own text. Most listings don’t mention visas at all, and the job page quotes what each one says.',
    },
    {
      name: 'relocation',
      field: 'relocation',
      legend: 'Relocation',
      type: 'checkbox',
      options: [{ value: '1', label: 'Offers relocation help', count: counts.relocation }],
    },
    {
      // Radio group like the others; counts come from facetCounts (MIN_PAY_OPTIONS).
      name: 'min_pay',
      field: 'minPay',
      legend: 'Minimum pay (USD a year)',
      options: [
        { value: '', label: 'Any pay' },
        ...MIN_PAY_OPTIONS.map((value) => ({
          value,
          label: minPayLabel(value),
          count: counts.minPay[value] ?? 0,
        })),
      ],
      note: 'Listings that state yearly pay in US dollars, by the top of the range. Other currencies and hourly pay are never converted, so they are left out.',
    },
    {
      name: 'days',
      field: 'days',
      legend: 'Posted within',
      options: DAYS.map(([value, label]) => ({
        value,
        label,
        ...(value ? { count: counts.days[value] } : {}),
      })),
      note: 'Listings leave the index 30 days after they were posted or last updated.',
    },
    {
      name: 'type',
      field: 'employmentType',
      legend: 'Job type',
      options: [
        { value: '', label: 'Any job type' },
        ...TYPES.filter(
          (value) => counts.employmentType[value] || value === filters.employmentType,
        ).map((value) => ({
          value,
          label: employmentLabel(value),
          count: counts.employmentType[value] ?? 0,
        })),
      ],
    },
    {
      name: 'source',
      field: 'source',
      legend: 'Source',
      options: [{ value: '', label: 'All sources' }, ...sources],
    },
  ];

  // ----------------------------------------------------------------------- Active filters
  const candidates: (ActiveFilter | false | '' | undefined)[] = [
    filters.query && { label: 'Search', value: `“${filters.query}”`, without: { query: '' } },
    filters.country && {
      label: 'Work from',
      value: `${countryName(filters.country)}${strict ? ', named only' : ''}`,
      without: { country: undefined, ...(filters.region ? {} : { strict: undefined }) },
    },
    filters.region && {
      label: 'Region',
      value: `${regionLabel(filters.region)}${strict && !filters.country ? ', named only' : ''}`,
      without: { region: undefined, ...(filters.country ? {} : { strict: undefined }) },
    },
    filters.tz !== undefined && {
      label: 'Time zone',
      value: `${utcOffset(String(filters.tz))}${filters.tzOnly ? ', stated only' : ''}`,
      without: { tz: undefined, tzOnly: undefined },
    },
    filters.location && {
      label: 'Location text',
      value: filters.location,
      without: { location: '' },
    },
    filters.skill && {
      label: 'Skill',
      value: techLabel(filters.skill),
      without: { skill: undefined },
    },
    filters.role && { label: 'Role', value: roleLabel(filters.role), without: { role: undefined } },
    filters.experience && {
      label: 'Seniority',
      value: experienceLabel(filters.experience),
      without: { experience: '' },
    },
    filters.salary && { label: 'Pay', value: 'Salary listed', without: { salary: false } },
    filters.visa && { label: 'Visa', value: 'Sponsors visas', without: { visa: undefined } },
    filters.relocation && {
      label: 'Relocation',
      value: 'Relocation help',
      without: { relocation: undefined },
    },
    filters.minPay && {
      label: 'Minimum pay',
      value: `${minPayLabel(filters.minPay)} USD a year`,
      without: { minPay: undefined },
    },
    filters.days &&
      filters.days !== '30' && {
        label: 'Posted',
        value: filters.days === '1' ? 'past 24 hours' : 'past week',
        without: { days: '' },
      },
    filters.employmentType && {
      label: 'Job type',
      value: employmentLabel(filters.employmentType),
      without: { employmentType: '' },
    },
    filters.source && {
      label: 'Source',
      value: sourceLabel(filters.source),
      without: { source: '' },
    },
  ];
  const active = candidates.filter((item): item is ActiveFilter => Boolean(item));

  const alertQuery = filtersToParams({ ...filters, sort: 'newest' }).toString();
  const where = filters.country
    ? countryName(filters.country)
    : filters.region
      ? regionLabel(filters.region)
      : '';
  const heading = (
    <div className={styles.headingWrap}>
      <h2 id="results-heading" className={styles.heading} aria-live="polite" aria-atomic="true">
        <strong>{formatCount(results.total)}</strong> {results.total === 1 ? 'job' : 'jobs'}
        {filters.query && <> for “{filters.query}”</>}
        {where && (
          <>
            {' '}
            {strict ? 'naming' : 'you can apply to from'} {where}
          </>
        )}
        {filters.location && <> mentioning “{filters.location}”</>}
      </h2>
      {filters.sort === 'salary' && (
        <p className={styles.sortNote}>
          Highest annual USD pay first, then other stated pay in its own currency (never converted),
          then listings without pay.
        </p>
      )}
    </div>
  );

  return (
    <div className="container">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(collectionSchema('Remote developer jobs', '/jobs', rows)),
        }}
      />
      <PageHeader
        label="Directory"
        meta={`${formatCount(catalog.length)} open listings`}
        title="Remote developer jobs"
        lede="Narrow by skill, role and where you can work from, then apply at the source."
      />
      {/* So a job page's "Jobs" breadcrumb can return to this exact search and page. */}
      <RememberSearch path={jobsUrl(filters, results.page)} />
      <JobsDirectory
        filters={filters}
        facets={facets}
        place={place}
        timezone={timezone}
        total={results.total}
        heading={heading}
      >
        <ActiveFilters filters={filters} items={active} />
        {alertQuery && canSyndicate({ source: filters.source }) && (
          <SearchAlert key={alertQuery} path={`/api/alerts?${alertQuery}`} />
        )}
        {rows.length ? (
          <>
            <JobListKeys>
              <JobList jobs={rows} now={now} label="Job results" />
            </JobListKeys>
            <Pagination
              page={results.page}
              pages={results.pages}
              hrefFor={(page) => jobsUrl(filters, page)}
              label="Job results pages"
              summary={`Showing ${formatCount(results.start + 1)}–${formatCount(
                results.start + rows.length,
              )} of ${formatCount(results.total)}`}
            />
            <p className={styles.keysHint}>
              Keyboard: Tab to a job, then <kbd>j</kbd> and <kbd>k</kbd> move between jobs,{' '}
              <kbd>s</kbd> saves and <kbd>o</kbd> opens.
            </p>
          </>
        ) : (
          <div className={styles.empty}>
            <EmptyState
              level={3}
              icon={<Search size={20} />}
              title="No jobs match these filters"
              actions={
                <ButtonLink href="/jobs" prefetch={false} scroll={false} variant="primary">
                  Reset all filters
                </ButtonLink>
              }
              aside={
                <>
                  <p className={styles.emptyAsideTitle}>Or start from a common search</p>
                  <LinkGrid
                    minColumn="12rem"
                    items={[
                      { href: '/jobs?skill=react', label: 'React jobs' },
                      { href: '/jobs?skill=python', label: 'Python jobs' },
                      { href: '/jobs?salary=1', label: 'Jobs with a salary' },
                    ]}
                  />
                </>
              }
            >
              Remove a filter or try a broader skill. Choosing “Named or worldwide” under “Where you
              can work from” also counts jobs open in every country.
            </EmptyState>
          </div>
        )}
      </JobsDirectory>
    </div>
  );
}
