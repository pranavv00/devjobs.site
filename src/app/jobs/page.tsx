import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/metadata';
import { getActiveJobs, toSummary } from '@/shared/catalog';
import { filterJobs, filtersFromParams, type JobFilters } from '@/shared/jobs';
import { paginate } from '@/shared/pagination';
import { collectionSchema, serializeJsonLd } from '@/shared/seo';
import { JobsDirectory, type FacetSpec } from '@/components/directory/JobsDirectory';
import { ActiveFilters, jobsUrl, type ActiveFilter } from '@/components/directory/ActiveFilters';
import { JobList } from '@/components/jobs/JobRow';
import { facetCounts } from '@/components/jobs/stats';
import {
  currentTime,
  employmentLabel,
  experienceLabel,
  formatCount,
  sourceLabel,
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
      'Search remote developer jobs by skill, location, experience, job type, source, and published salary. Save your shortlist without signing up.',
    path: '/jobs',
    noindex: Object.keys(params).length > 0,
  });
}

const EXPERIENCE = ['intern', 'junior', 'mid', 'senior', 'lead'];
const TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'INTERN', 'TEMPORARY', 'VOLUNTEER', 'OTHER'];
const DAYS: Record<string, string> = {
  '': 'Last 30 days',
  '7': 'Last 7 days',
  '1': 'Last 24 hours',
};

export default async function JobsPage({ searchParams }: Props) {
  const values = await searchParams;
  const params = new URLSearchParams(
    Object.entries(values).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value]] : [],
    ),
  );
  const now = currentTime();
  const jobs = getActiveJobs().map(toSummary);
  const filters = filtersFromParams(params);
  const matching = filterJobs(jobs, filters, now);
  const results = paginate(matching, params.get('page') || undefined);
  const sources = [...new Set(jobs.map((job) => job.source))].sort((a, b) =>
    sourceLabel(a).localeCompare(sourceLabel(b)),
  );
  const counts = facetCounts(
    jobs,
    filters,
    {
      experience: ['', ...EXPERIENCE],
      employmentType: ['', ...TYPES],
      days: Object.keys(DAYS),
      salary: ['1'],
      source: ['', ...sources],
    },
    now,
  );
  const facets: FacetSpec[] = [
    {
      name: 'salary',
      field: 'salary',
      legend: 'Salary',
      type: 'checkbox',
      options: [{ value: '1', label: 'Salary listed', count: counts.salary['1'] }],
    },
    {
      name: 'days',
      field: 'days',
      legend: 'Posted or updated',
      options: Object.entries(DAYS).map(([value, label]) => ({
        value,
        label,
        count: counts.days[value],
      })),
    },
    {
      name: 'experience',
      field: 'experience',
      legend: 'Experience',
      options: [
        { value: '', label: 'Any experience', count: counts.experience[''] },
        ...EXPERIENCE.map((value) => ({
          value,
          label: experienceLabel(value),
          count: counts.experience[value],
        })),
      ],
    },
    {
      name: 'type',
      field: 'employmentType',
      legend: 'Job type',
      options: [
        { value: '', label: 'Any job type', count: counts.employmentType[''] },
        ...TYPES.map((value) => ({
          value,
          label: employmentLabel(value),
          count: counts.employmentType[value],
        })),
      ],
      note: 'Experience and job type use source fields when available, with text-based fallbacks.',
    },
    {
      name: 'source',
      field: 'source',
      legend: 'Source',
      options: [
        { value: '', label: 'All sources', count: counts.source[''] },
        ...sources.map((value) => ({
          value,
          label: sourceLabel(value),
          count: counts.source[value],
        })),
      ],
    },
  ];

  const candidates: (ActiveFilter | false | '')[] = [
    filters.query && { label: 'Search', value: `“${filters.query}”`, without: { query: '' } },
    filters.location && { label: 'Location', value: filters.location, without: { location: '' } },
    filters.salary && { label: 'Salary', value: 'Listed', without: { salary: false } },
    filters.days && {
      label: 'Posted',
      value: (DAYS[filters.days] ?? 'Last 30 days').replace('Last', 'last'),
      without: { days: '' },
    },
    filters.experience && {
      label: 'Experience',
      value: experienceLabel(filters.experience),
      without: { experience: '' },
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

  const pageFilters: JobFilters = filters;
  const heading = (
    <h2 id="results-heading" className={styles.heading} aria-live="polite" aria-atomic="true">
      <strong>{formatCount(results.total)}</strong> {results.total === 1 ? 'job' : 'jobs'}
      {filters.query && <> for “{filters.query}”</>}
      {filters.location && <> in “{filters.location}”</>}
    </h2>
  );

  return (
    <div className="container">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            collectionSchema('Remote developer jobs', '/jobs', results.items),
          ),
        }}
      />
      <PageHeader
        label="Directory"
        meta={`${formatCount(jobs.length)} active listings`}
        title="Remote developer jobs"
        lede="Search by what you do, filter by what matters, then apply at the source. Results are newest first unless you sort by company."
      />
      <JobsDirectory filters={filters} facets={facets} total={results.total} heading={heading}>
        <ActiveFilters filters={pageFilters} items={active} />
        {results.items.length ? (
          <>
            <JobList jobs={results.items} now={now} label="Job results" />
            <Pagination
              page={results.page}
              pages={results.pages}
              hrefFor={(page) => jobsUrl(filters, page)}
              label="Job results pages"
              summary={`Showing ${formatCount(results.start + 1)}–${formatCount(
                results.start + results.items.length,
              )} of ${formatCount(results.total)}`}
            />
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
                  <p className={styles.emptyAsideTitle}>Or start from a popular specialty</p>
                  <LinkGrid
                    minColumn="12rem"
                    items={[
                      { href: '/q/react-remote-jobs', label: 'React jobs' },
                      { href: '/q/python-remote-jobs', label: 'Python jobs' },
                      { href: '/jobs?salary=1', label: 'Jobs with a salary' },
                    ]}
                  />
                </>
              }
            >
              Try a broader skill or location, or remove a filter. Location only matches the
              employer’s own wording, so “Europe” and “Germany” can return different jobs.
            </EmptyState>
          </div>
        )}
      </JobsDirectory>
    </div>
  );
}
