import Link from 'next/link';
import { getAllJobs, toSummary } from '@/shared/catalog';
import { isEngineeringRole } from '@/shared/vocabulary';
import {
  directAnswer,
  factRows,
  hubRegistry,
  methodNote,
  pageDescription,
  pageNames,
  pagePay,
  pageQuestions,
  pageSearchHref,
  relatedGroups,
  type HubPage,
} from '@/shared/hubs';
import { count, longDate, plural, shortDate, usdK } from '@/shared/hub-format';
import { sourceLabel } from '@/components/jobs/format';
import { JobList } from '@/components/jobs/JobRow';
import { CompanyLogo } from '@/components/jobs/CompanyLogo';
import { currentTime } from '@/components/jobs/format';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { Section } from '@/components/ui/Section';
import { Faq } from '@/components/ui/Faq';
import { FactsTable, JsonLd, MethodNote, Refreshed, RelatedLinks } from './HubParts';
import { hubSchema } from './hub-meta';
import styles from './hubs.module.css';

const ARCHIVED_SHOWN = 10;
/** Rows shown before the rest of a large company's list is folded. */
const LIST_FIRST = 25;
/** Names longer than this (legal names with registration numbers) are set a size smaller. */
const LONG_NAME = 32;

export function CompanyHub({ page }: { page: HubPage }) {
  const now = currentTime();
  const { snapshotAt } = hubRegistry();
  const company = page.company!;
  const names = pageNames(page);
  const pay = pagePay(page);
  const sources = [...new Set(page.jobs.map((job) => job.source))].map(sourceLabel).sort();
  const archived = getAllJobs()
    .filter(
      (job) =>
        job.archived &&
        !job.duplicateOf &&
        job.companySlug === company.slug &&
        isEngineeringRole(job.role),
    )
    .sort((a, b) => Date.parse(b.posted_at) - Date.parse(a.posted_at))
    .slice(0, ARCHIVED_SHOWN);
  const rows = [
    ...factRows(page),
    {
      label: 'Found on',
      value: sources.join(', '),
      basis: 'Job boards carrying these listings',
    },
  ];
  const groups = relatedGroups(page);
  return (
    <div className="container" data-hub-page="company">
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
        label="Company"
        meta={<Refreshed at={snapshotAt} />}
        title={
          <span className={styles.companyTitle}>
            <CompanyLogo src={company.logo} company={company.name} size={56} />
            <span
              className={
                company.name.length > LONG_NAME
                  ? `${styles.companyName} ${styles.long}`
                  : styles.companyName
              }
            >
              {names.h1}
            </span>
          </span>
        }
        lede={<span data-direct-answer="">{directAnswer(page)}</span>}
        wide
      >
        <StatGrid
          compact
          items={[
            {
              value: count(page.count),
              label: page.count === 1 ? 'Open developer role' : 'Open developer roles',
            },
            {
              value: `${Math.round(pay.disclosed.share * 100)}%`,
              label: 'State their pay',
              note: `${count(pay.disclosed.n)} of ${count(page.count)}`,
            },
            ...(pay.annualUsd
              ? [
                  {
                    value: usdK(pay.annualUsd.median),
                    label: 'Median annual pay (USD)',
                    note: `n = ${count(pay.annualUsd.n)}`,
                  },
                ]
              : []),
            ...(page.lastmod ? [{ value: shortDate(page.lastmod), label: 'Newest listing' }] : []),
          ]}
        />
      </PageHeader>

      <Section
        id="listings"
        kicker={plural(page.count, 'listing')}
        title="Open developer roles"
        description="Newest first. Titles, pay and locations are shown as the employer published them."
      >
        <JobList
          jobs={page.jobs.slice(0, LIST_FIRST).map(toSummary)}
          now={now}
          label={`Open roles at ${company.name}`}
        />
        {page.jobs.length > LIST_FIRST && (
          // Every listing stays in the HTML (the page is the company's full list); the long tail
          // is folded so the facts and related pages are not 150 rows away.
          <details className={styles.fold} data-company-more="">
            <summary>Show the other {count(page.jobs.length - LIST_FIRST)} roles</summary>
            <JobList
              jobs={page.jobs.slice(LIST_FIRST).map(toSummary)}
              now={now}
              label={`More open roles at ${company.name}`}
            />
          </details>
        )}
        {company.otherJobs > 0 && (
          <p className={styles.afterList}>
            {company.name} also has {plural(company.otherJobs, 'live listing')} outside software
            engineering.{' '}
            <Link href={pageSearchHref(page)} prefetch={false} className={styles.cellLink}>
              Search all {company.name} listings
            </Link>
          </p>
        )}
      </Section>

      <Section
        id="facts"
        title="Key facts"
        description={`From the ${plural(page.count, 'live listing')} on ${longDate(snapshotAt)}. Nothing here comes from outside the listings.`}
      >
        <FactsTable caption={`${company.name}: key figures`} rows={rows} />
      </Section>

      {archived.length > 0 && (
        <Section
          id="archived"
          title="Recently closed roles"
          description="Listings that expired or were removed by the source. Kept for reference; they cannot be applied to."
        >
          <JobList jobs={archived.map(toSummary)} now={now} label="Recently closed roles" />
        </Section>
      )}

      {groups.length > 0 && (
        <Section id="related" title="Related pages">
          <RelatedLinks groups={groups} />
        </Section>
      )}

      <Section id="questions" title="Questions" split data-faq-section="">
        <Faq items={pageQuestions(page)} />
      </Section>

      <Section id="method" title="How these numbers are calculated" split>
        <MethodNote>
          <p>{methodNote(page)}</p>
          <p>
            We publish no company description or rating: this page only summarises the company’s own
            listings.
          </p>
        </MethodNote>
      </Section>
    </div>
  );
}
