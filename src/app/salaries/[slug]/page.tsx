import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { toSummary } from '@/shared/catalog';
import { countryByCode } from '@/shared/locations';
import { salaryStats } from '@/shared/stats';
import {
  findHub,
  findSalaryPage,
  hubRegistry,
  pageDescription,
  pageNames,
  shownJobs,
  subjectText,
  type HubPage,
} from '@/shared/hubs';
import { levelPayRows, payBands, salaryRows } from '@/shared/hub-insights';
import { count, longDate, percent, shortDate, usd, usdK } from '@/shared/hub-format';
import { PAY_MIN_SAMPLE, SALARY_PAGE_MIN_SAMPLE } from '@/shared/hub-config';
import { JobList } from '@/components/jobs/JobRow';
import { currentTime } from '@/components/jobs/format';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { Section, SectionAction } from '@/components/ui/Section';
import { DataTable } from '@/components/ui/DataTable';
import { Faq } from '@/components/ui/Faq';
import { JsonLd, MethodNote, Refreshed, RelatedLinks, ShareBar } from '@/components/hubs/HubParts';
import { hubMetadata, hubSchema } from '@/components/hubs/hub-meta';
import styles from '@/components/hubs/hubs.module.css';

export const revalidate = 3600;
export const dynamicParams = true;
export function generateStaticParams() {
  return hubRegistry().salaries.map((page) => ({ slug: page.facets[0].slug }));
}
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findSalaryPage((await params).slug);
  if (!page) notFound();
  return hubMetadata(page);
}

const hasAnnualUsd = (job: HubPage['jobs'][number]) =>
  job.salaryDetails?.currency === 'USD' &&
  job.salaryDetails.period === 'YEAR' &&
  job.salaryDetails.min !== undefined &&
  job.salaryDetails.max !== undefined;
const figure = (n: number, value: number | undefined) =>
  n >= PAY_MIN_SAMPLE && value !== undefined ? usd(value) : '—';

export default async function SalaryPage({ params }: Props) {
  const page = findSalaryPage((await params).slug);
  if (!page) notFound();
  const now = currentTime();
  const { snapshotAt } = hubRegistry();
  const names = pageNames(page);
  const facet = page.facets[0];
  const subject = subjectText(facet);
  const stats = salaryStats(page.jobs, SALARY_PAGE_MIN_SAMPLE);
  const pay = stats.annualUsd!;
  const landing = findHub(page.parents![0]);
  const answer = `The median advertised salary for remote ${subject} jobs is ${usd(pay.median)} a year, from ${count(pay.n)} postings that state an annual range in US dollars, as of ${longDate(snapshotAt)}. The middle half of ranges falls between ${usd(pay.p25)} and ${usd(pay.p75)}; ${percent(stats.disclosed.share)} of all ${count(page.count)} listings state some pay.`;
  const levels = levelPayRows(page.jobs);
  const bands = payBands(page.jobs);
  const countries = new Map<string, typeof page.jobs>();
  for (const job of page.jobs.filter(hasAnnualUsd))
    for (const code of job.countries ?? [])
      countries.set(code, [...(countries.get(code) ?? []), job]);
  const countryRows = [...countries]
    .map(([code, jobs]) => ({ code, jobs, pay: salaryStats(jobs, PAY_MIN_SAMPLE) }))
    .filter((row) => row.pay.annualUsd)
    .sort((a, b) => b.jobs.length - a.jobs.length)
    .slice(0, 8);
  const paid = shownJobs(page.jobs.filter(hasAnnualUsd));
  const others = salaryRows(facet.kind as 'skill' | 'role')
    .filter((row) => row.page.path !== page.path)
    .slice(0, 12);
  return (
    <div className="container" data-hub-page="salary">
      <JsonLd
        data={hubSchema({
          name: names.h1,
          description: pageDescription(page),
          path: page.path,
          dateModified: page.lastmod,
          breadcrumbs: names.breadcrumbs,
        })}
      />
      <PageHeader
        breadcrumbs={names.breadcrumbs}
        label="Salaries"
        meta={<Refreshed at={snapshotAt} />}
        title={names.h1}
        lede={<span data-direct-answer="">{answer}</span>}
      >
        <StatGrid
          compact
          items={[
            {
              value: usdK(pay.median),
              label: 'Median (range midpoint)',
              note: `n = ${count(pay.n)}`,
            },
            { value: `${usdK(pay.p25)}–${usdK(pay.p75)}`, label: 'Middle half' },
            ...(pay.typicalMin
              ? [
                  {
                    value: usdK(pay.typicalMin.value),
                    label: 'Typical minimum',
                    note: `n = ${count(pay.typicalMin.n)}`,
                  },
                ]
              : []),
            ...(pay.typicalMax
              ? [
                  {
                    value: usdK(pay.typicalMax.value),
                    label: 'Typical maximum',
                    note: `n = ${count(pay.typicalMax.n)}`,
                  },
                ]
              : []),
          ]}
        />
      </PageHeader>

      <Section
        id="bands"
        title="Distribution"
        description={`Range midpoints of ${count(bands.n)} postings.`}
      >
        <div className={styles.pair}>
          <DataTable
            caption={`Remote ${subject} pay bands`}
            columns={[
              { key: 'band', header: 'Annual pay (USD)', cell: (row) => row.label },
              { key: 'n', header: 'Postings', numeric: true, cell: (row) => count(row.count) },
              {
                key: 'share',
                header: 'Share',
                numeric: true,
                cell: (row) => <ShareBar share={row.share} label={percent(row.share)} />,
              },
            ]}
            rows={bands.bands}
            rowKey={(row) => row.label}
          />
          <DataTable
            caption={`Remote ${subject} pay by seniority`}
            columns={[
              { key: 'level', header: 'Seniority', cell: (row) => row.label },
              {
                key: 'median',
                header: 'Median',
                numeric: true,
                cell: (row) => figure(row.annualN, row.pay.annualUsd?.median),
              },
              {
                key: 'n',
                header: 'With annual USD pay',
                numeric: true,
                cell: (row) => count(row.annualN),
              },
              {
                key: 'listings',
                header: 'Listings',
                numeric: true,
                cell: (row) => count(row.count),
              },
            ]}
            rows={levels}
            rowKey={(row) => row.key || 'none'}
            footnote={`A median is shown only with at least ${PAY_MIN_SAMPLE} postings; otherwise “—”.`}
          />
        </div>
      </Section>

      {countryRows.length > 0 && (
        <Section
          id="countries"
          title="By country named"
          description="Postings with annual USD pay that name the country. A posting naming several countries counts for each."
        >
          <DataTable
            caption={`Remote ${subject} pay by country`}
            columns={[
              {
                key: 'country',
                header: 'Country',
                cell: (row) => countryByCode(row.code)?.name ?? row.code,
              },
              {
                key: 'median',
                header: 'Median',
                numeric: true,
                cell: (row) => usd(row.pay.annualUsd!.median),
              },
              {
                key: 'mid',
                header: 'Middle half',
                numeric: true,
                cell: (row) => `${usdK(row.pay.annualUsd!.p25)}–${usdK(row.pay.annualUsd!.p75)}`,
              },
              {
                key: 'n',
                header: 'Postings',
                numeric: true,
                cell: (row) => count(row.pay.annualUsd!.n),
              },
            ]}
            rows={countryRows}
            rowKey={(row) => row.code}
          />
        </Section>
      )}

      <Section
        id="listings"
        title="Listings with published pay"
        kicker={`${paid.length} newest`}
        action={
          landing ? (
            <SectionAction href={landing.path}>
              All {count(page.count)} {subject} jobs
            </SectionAction>
          ) : undefined
        }
      >
        <JobList jobs={paid.map(toSummary)} now={now} label="Listings with published pay" />
      </Section>

      {others.length > 0 && (
        <Section id="related" title="Related pages">
          <RelatedLinks
            groups={[
              ...(landing
                ? [
                    {
                      id: 'jobs',
                      title: 'Jobs',
                      links: [
                        { href: landing.path, label: pageNames(landing).h1, count: landing.count },
                      ],
                    },
                  ]
                : []),
              {
                id: 'salaries',
                title: facet.kind === 'skill' ? 'Other skills' : 'Other roles',
                links: others.map((row) => ({
                  href: row.page.path,
                  label: row.label,
                  description: `${usdK(row.pay.annualUsd!.median)} median · n = ${count(row.pay.annualUsd!.n)}`,
                })),
              },
            ]}
          />
        </Section>
      )}

      <Section id="questions" title="Questions" split data-faq-section="">
        <Faq
          items={[
            {
              question: `What is the average salary for a remote ${subject} job?`,
              answer: `The median of advertised ranges is ${usd(pay.median)} a year, from ${count(pay.n)} postings with annual pay in US dollars (${shortDate(snapshotAt)}). We report the median, not the mean, so a few very high ranges do not pull it up.`,
            },
            {
              question: 'How many listings state their pay?',
              answer: `${count(stats.disclosed.n)} of ${count(page.count)} (${percent(stats.disclosed.share)}). ${count(pay.otherUnits)} give pay in another currency or period and are not converted; ${count(pay.excluded)} were excluded as implausible annual amounts.`,
            },
          ]}
        />
      </Section>

      <Section id="method" title="How these numbers are calculated" split>
        <MethodNote>
          <p>
            Only pay the source published as a structured annual range in US dollars is used. Each
            posting contributes the midpoint of its range; nothing is converted from other
            currencies, annualised from hourly rates or estimated. Amounts under $10,000 or over
            $1,000,000 a year are excluded. A salary page exists only with at least{' '}
            {SALARY_PAGE_MIN_SAMPLE} postings. <Link href="/insights#method">Full method</Link>.
          </p>
        </MethodNote>
      </Section>
    </div>
  );
}
