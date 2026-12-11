import Link from 'next/link';
import { hubRegistry } from '@/shared/hubs';
import {
  countryRows,
  freshnessRows,
  levelPayRows,
  marketStats,
  payBands,
  roleRows,
  skillRows,
  sourceRows,
} from '@/shared/hub-insights';
import { count, longDate, monthYear, percent, shortDate, usd, usdK } from '@/shared/hub-format';
import {
  COMBO_MIN_COMPANIES,
  COMBO_MIN_JOBS,
  EXIST_MIN_JOBS,
  INDEX_MIN_JOBS,
  NEAR_DUPLICATE_SHARE,
  PAY_MIN_SAMPLE,
  SALARY_PAGE_MIN_SAMPLE,
  TARGETED_MAX_COUNTRIES,
} from '@/shared/hub-config';
import { pageMetadata } from '@/lib/metadata';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { Section } from '@/components/ui/Section';
import { DataTable } from '@/components/ui/DataTable';
import { Prose } from '@/components/ui/Prose';
import { JsonLd, Refreshed, ShareBar } from '@/components/hubs/HubParts';
import { PayTable } from '@/components/hubs/PayTable';
import { hubSchema, withFeed } from '@/components/hubs/hub-meta';
import styles from '@/components/hubs/hubs.module.css';

export const revalidate = 3600;

function copy() {
  const registry = hubRegistry();
  const stats = marketStats();
  const pay = stats.salary.annualUsd;
  const date = longDate(registry.snapshotAt);
  const sources = sourceRows().length;
  const answer = `On ${date} the index held ${count(stats.count)} live remote developer listings from ${count(registry.companies.length)} companies, gathered from ${sources} job boards. ${percent(stats.salary.disclosed.share)} state their pay${pay ? `; the median annual range midpoint in US dollars is ${usd(pay.median)} (${count(pay.n)} postings)` : ''}. ${count(stats.worldwide)} (${percent(stats.worldwide / stats.count)}) say they are open worldwide, and ${count(stats.new7d)} were posted or updated in the last seven days.`;
  const description = `${count(stats.count)} remote developer jobs on ${shortDate(registry.snapshotAt)}: ${percent(stats.salary.disclosed.share)} state pay${pay ? `, ${usdK(pay.median)} median` : ''}, ${percent(stats.worldwide / stats.count)} open worldwide. Skills, roles, countries, sources.`;
  return { registry, stats, pay, date, answer, description };
}

export function generateMetadata() {
  const { registry, description } = copy();
  return withFeed(
    pageMetadata({
      title: `Remote Developer Job Market: Data for ${monthYear(registry.snapshotAt)}`,
      description,
      path: '/insights',
      type: 'article',
    }),
  );
}

export default function InsightsPage() {
  const { registry, stats, pay, date, answer, description } = copy();
  const crumbs = [{ name: 'Home', href: '/' }, { name: 'Insights' }];
  const total = stats.count;
  const bands = payBands(registry.jobs);
  const countries = countryRows(15);
  const levels = levelPayRows();
  return (
    <div className="container" data-hub-page="insights">
      <JsonLd
        data={hubSchema({
          name: `The remote developer job market, ${longDate(registry.snapshotAt)}`,
          description,
          path: '/insights',
          dateModified: registry.newest,
          breadcrumbs: crumbs,
        })}
      />
      <PageHeader
        breadcrumbs={crumbs}
        label="Insights"
        meta={<Refreshed at={registry.snapshotAt} />}
        title="The remote developer job market, by the numbers"
        lede={<span data-direct-answer="">{answer}</span>}
        wide
      >
        <StatGrid
          items={[
            {
              value: count(total),
              label: 'Live developer listings',
              note: `as of ${shortDate(registry.snapshotAt)}`,
            },
            { value: count(registry.companies.length), label: 'Companies hiring' },
            {
              value: percent(stats.salary.disclosed.share),
              label: 'State their pay',
              note: `${count(stats.salary.disclosed.n)} listings`,
            },
            ...(pay
              ? [
                  {
                    value: usdK(pay.median),
                    label: 'Median annual pay (USD)',
                    note: `n = ${count(pay.n)}`,
                  },
                ]
              : []),
          ]}
        />
      </PageHeader>

      <Section
        id="skills"
        title="Skills in demand"
        description={`Share of the ${count(total)} listings that ask for each technology, with pay where at least ${PAY_MIN_SAMPLE} postings state an annual USD range.`}
      >
        <PayTable
          caption={`Top skills in remote developer listings, ${date}`}
          header="Skill"
          rows={skillRows(20)}
        />
      </Section>

      <Section id="roles" title="Roles">
        <PayTable
          caption={`Remote developer listings by role, ${date}`}
          header="Role"
          rows={roleRows()}
        />
      </Section>

      <Section
        id="countries"
        title="Where you can work from"
        description={`A listing counts for a country only when it names it. “Targeted” listings name it among ${TARGETED_MAX_COUNTRIES} or fewer countries. Worldwide listings are counted once, separately.`}
      >
        <div className={styles.pair}>
          <DataTable
            caption={`Countries named most often, ${date}`}
            columns={[
              {
                key: 'country',
                header: 'Country',
                cell: (row) =>
                  row.href ? (
                    <Link href={row.href} prefetch={false} className={styles.cellLink}>
                      {row.label}
                    </Link>
                  ) : (
                    row.label
                  ),
              },
              { key: 'listed', header: 'Name it', numeric: true, cell: (row) => count(row.listed) },
              {
                key: 'targeted',
                header: 'Target it',
                numeric: true,
                cell: (row) => count(row.targeted),
              },
              {
                key: 'share',
                header: 'Share',
                numeric: true,
                cell: (row) => percent(row.listed / total),
              },
            ]}
            rows={countries}
            rowKey={(row) => row.code}
          />
          <DataTable
            caption="Eligibility, counted once per listing"
            columns={[
              { key: 'label', header: 'Listing says', cell: (row) => row.label },
              { key: 'n', header: 'Listings', numeric: true, cell: (row) => count(row.count) },
              {
                key: 'share',
                header: 'Share',
                numeric: true,
                cell: (row) => percent(row.count / total),
              },
            ]}
            rows={[
              { label: 'Open worldwide', count: stats.worldwide },
              {
                label: 'Names countries or regions',
                count: total - stats.worldwide - stats.unknownLocation,
              },
              { label: 'No location we can read', count: stats.unknownLocation },
            ]}
            rowKey={(row) => row.label}
          />
        </div>
      </Section>

      <Section
        id="pay"
        title="Pay"
        description={`Range midpoints of ${count(bands.n)} postings with an annual USD range.`}
      >
        <div className={styles.pair}>
          <DataTable
            caption="Pay bands"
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
            caption="Pay by seniority"
            columns={[
              { key: 'level', header: 'Seniority', cell: (row) => row.label },
              {
                key: 'listings',
                header: 'Listings',
                numeric: true,
                cell: (row) => count(row.count),
              },
              {
                key: 'share',
                header: 'State pay',
                numeric: true,
                cell: (row) => percent(row.payShare),
              },
              {
                key: 'median',
                header: 'Median',
                numeric: true,
                cell: (row) => (row.pay.annualUsd ? usdK(row.pay.annualUsd.median) : '—'),
              },
              { key: 'n', header: 'n', numeric: true, cell: (row) => count(row.annualN) },
            ]}
            rows={levels}
            rowKey={(row) => row.key || 'none'}
            footnote={`Medians need at least ${PAY_MIN_SAMPLE} postings; otherwise “—”.`}
          />
        </div>
      </Section>

      <Section id="sources" title="Sources and freshness">
        <div className={styles.pair}>
          <DataTable
            caption="Listings by source"
            columns={[
              { key: 'source', header: 'Job board', cell: (row) => row.label },
              { key: 'n', header: 'Listings', numeric: true, cell: (row) => count(row.count) },
              { key: 'share', header: 'Share', numeric: true, cell: (row) => percent(row.share) },
              {
                key: 'pay',
                header: 'State pay',
                numeric: true,
                cell: (row) => percent(row.payShare),
              },
            ]}
            rows={sourceRows()}
            rowKey={(row) => row.name}
            footnote="A listing cross-posted on several boards counts once, under its preferred source."
          />
          <DataTable
            caption="Listings by age"
            columns={[
              { key: 'age', header: 'Posted or updated', cell: (row) => row.label },
              { key: 'n', header: 'Listings', numeric: true, cell: (row) => count(row.count) },
              { key: 'share', header: 'Share', numeric: true, cell: (row) => percent(row.share) },
            ]}
            rows={freshnessRows()}
            rowKey={(row) => row.label}
            footnote="Some sources give only an update date; it is used where no publication date exists."
          />
        </div>
      </Section>

      <Section id="method" title="Methodology" split>
        <Prose compact>
          <p>
            <strong>Population.</strong> Live listings for software engineering, data and
            infrastructure roles from public job boards, refreshed twice a day. Listings disappear
            30 days after their posting date, at a stated expiry date, or when the source removes
            them. The same job posted on several boards is counted once. Job titles are shown as
            published.
          </p>
          <p>
            <strong>Pay.</strong> Only structured annual ranges in US dollars count towards pay
            figures; each posting contributes its range midpoint. Nothing is converted from other
            currencies, annualised or estimated. Amounts under $10,000 or over $1,000,000 a year are
            excluded. A figure needs at least {PAY_MIN_SAMPLE} postings, and every figure shows its
            sample.
          </p>
          <p>
            <strong>Places.</strong> A listing counts for a country only when the source or the
            listing’s own location text names that country. Region words are never expanded into
            countries, and listings that say they are open worldwide are counted separately, never
            added to each country.
          </p>
          <p>
            <strong>Pages.</strong> A skill, role, seniority or place page exists from{' '}
            {EXIST_MIN_JOBS} listings and is offered to search engines from {INDEX_MIN_JOBS} (for
            places, {INDEX_MIN_JOBS} listings that name the place among {TARGETED_MAX_COUNTRIES} or
            fewer countries). Combination pages need {COMBO_MIN_JOBS} listings from{' '}
            {COMBO_MIN_COMPANIES} companies. A page whose listings are{' '}
            {percent(NEAR_DUPLICATE_SHARE)} the same as another’s is kept out of search. Salary
            pages need {SALARY_PAGE_MIN_SAMPLE} postings with pay.
          </p>
          <p>
            <strong>Citing.</strong> Please cite “DevJobs remote developer job index, {date}” and
            link to this page. Snapshot time: {registry.snapshotAt}.
          </p>
        </Prose>
      </Section>
    </div>
  );
}
