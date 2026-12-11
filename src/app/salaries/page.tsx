import Link from 'next/link';
import { hubRegistry } from '@/shared/hubs';
import { marketStats, payBands, salaryRows } from '@/shared/hub-insights';
import { count, longDate, monthYear, percent, shortDate, usd, usdK } from '@/shared/hub-format';
import { SALARY_PAGE_MIN_SAMPLE } from '@/shared/hub-config';
import { pageMetadata } from '@/lib/metadata';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatGrid } from '@/components/ui/StatGrid';
import { Section } from '@/components/ui/Section';
import { DataTable } from '@/components/ui/DataTable';
import { JsonLd, MethodNote, Refreshed, ShareBar } from '@/components/hubs/HubParts';
import { PayTable } from '@/components/hubs/PayTable';
import { hubSchema, withFeed } from '@/components/hubs/hub-meta';

export const revalidate = 3600;

function copy() {
  const registry = hubRegistry();
  const stats = marketStats();
  const pay = stats.salary.annualUsd;
  const answer = pay
    ? `Across ${count(pay.n)} remote developer postings that state an annual range in US dollars, the median is ${usd(pay.median)} a year and the middle half falls between ${usd(pay.p25)} and ${usd(pay.p75)}, as of ${longDate(registry.snapshotAt)}. ${percent(stats.salary.disclosed.share)} of all ${count(stats.count)} listings state some pay. Medians by skill and role are below; each needs at least ${SALARY_PAGE_MIN_SAMPLE} postings.`
    : `Too few listings state annual pay in US dollars to give a market median as of ${longDate(registry.snapshotAt)}.`;
  const description = pay
    ? `Remote developer pay: ${usdK(pay.median)} median from ${count(pay.n)} postings (${shortDate(registry.snapshotAt)}). Medians for ${registry.salaries.length} skills and roles, with sample sizes.`
    : 'Remote developer salaries by skill and role, with sample sizes.';
  return { registry, stats, pay, answer, description };
}

export function generateMetadata() {
  const { registry, description } = copy();
  return withFeed(
    pageMetadata({
      title: `Remote Developer Salaries by Skill and Role (${monthYear(registry.snapshotAt)})`,
      description,
      path: '/salaries',
    }),
  );
}

export default function SalariesPage() {
  const { registry, stats, pay, answer, description } = copy();
  const crumbs = [{ name: 'Home', href: '/' }, { name: 'Salaries' }];
  const toRows = (kind: 'skill' | 'role') =>
    salaryRows(kind).map((row) => ({
      key: row.page.path,
      label: row.label,
      href: row.page.path,
      count: row.page.count,
      pay: row.pay,
    }));
  const bands = payBands(registry.jobs);
  return (
    <div className="container" data-hub-page="salaries">
      <JsonLd
        data={hubSchema({
          name: 'Remote developer salaries',
          description,
          path: '/salaries',
          dateModified: registry.newest,
          breadcrumbs: crumbs,
        })}
      />
      <PageHeader
        breadcrumbs={crumbs}
        label="Salaries"
        meta={<Refreshed at={registry.snapshotAt} />}
        title="Remote developer salaries"
        lede={<span data-direct-answer="">{answer}</span>}
      >
        {pay && (
          <StatGrid
            compact
            items={[
              {
                value: usdK(pay.median),
                label: 'Median (range midpoint)',
                note: `n = ${count(pay.n)}`,
              },
              { value: `${usdK(pay.p25)}–${usdK(pay.p75)}`, label: 'Middle half' },
              {
                value: percent(stats.salary.disclosed.share),
                label: 'Listings stating pay',
                note: `${count(stats.salary.disclosed.n)} of ${count(stats.count)}`,
              },
            ]}
          />
        )}
      </PageHeader>
      <Section id="skills" title="By skill">
        <PayTable caption="Remote developer pay by skill" header="Skill" rows={toRows('skill')} />
      </Section>
      <Section id="roles" title="By role">
        <PayTable caption="Remote developer pay by role" header="Role" rows={toRows('role')} />
      </Section>
      <Section
        id="bands"
        title="Distribution"
        description={`Range midpoints of ${count(bands.n)} postings.`}
      >
        <DataTable
          caption="Remote developer pay bands"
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
      </Section>
      <Section id="method" title="How these numbers are calculated" split>
        <MethodNote>
          <p>
            Only pay the source published as a structured annual range in US dollars is used; each
            posting contributes the midpoint of its range. Other currencies and hourly or monthly
            rates are not converted, and nothing is estimated. Skills and roles with fewer than{' '}
            {SALARY_PAGE_MIN_SAMPLE} such postings are left out.{' '}
            <Link href="/insights#method">Full method</Link>.
          </p>
        </MethodNote>
      </Section>
    </div>
  );
}
