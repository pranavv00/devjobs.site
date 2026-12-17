import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Bookmark, Search } from 'lucide-react';
import { getActiveJobs, getAllJobs, toSummary } from '@/shared/catalog';
import { JobList, JobRow } from '@/components/jobs/JobRow';
import { SaveToggle } from '@/components/jobs/SaveToggle';
import { categoryLinks, sourceCounts } from '@/components/jobs/stats';
import { currentTime, formatCount } from '@/components/jobs/format';
import { SourcesTable } from '@/components/home/HomeSections';
import { PageHeader, RunningHead } from '@/components/ui/PageHeader';
import { Section } from '@/components/ui/Section';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Badge, Chip, RemovableChip } from '@/components/ui/Badge';
import { Notice } from '@/components/ui/Notice';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatGrid } from '@/components/ui/StatGrid';
import { LinkGrid } from '@/components/ui/LinkGrid';
import { Faq } from '@/components/ui/Faq';
import { Prose } from '@/components/ui/Prose';
import { Pagination } from '@/components/ui/Pagination';
import { JobDescription } from '@/components/jobs/JobDescription';
import { factRows, hubRegistry, relatedGroups } from '@/shared/hubs';
import { payBands, salaryRows } from '@/shared/hub-insights';
import { count, percent } from '@/shared/hub-format';
import { DataTable } from '@/components/ui/DataTable';
import {
  FactsTable,
  FeedLink,
  HeaderLinks,
  LetterIndex,
  MoreLink,
  Refreshed,
  RelatedLinks,
  ShareBar,
} from '@/components/hubs/HubParts';
import { PayTable } from '@/components/hubs/PayTable';
import { FilterDemo, FormDemo } from './Demos';
import styles from './styleguide.module.css';

// Never prerendered, and a 404 in production builds.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Style guide',
  robots: { index: false, follow: false },
};

const COLORS = [
  ['--color-bg', 'Page background'],
  ['--color-surface', 'Raised surface: panels, inputs'],
  ['--color-sunken', 'Sunken surface: chips, hover'],
  ['--color-ink', 'Primary text, strong rules'],
  ['--color-ink-2', 'Secondary text'],
  ['--color-ink-3', 'Tertiary text, metadata (AA)'],
  ['--color-rule', 'Hairlines (decorative)'],
  ['--color-rule-strong', 'Control borders (3:1)'],
  ['--color-accent', 'The one accent: primary action, current'],
  ['--color-accent-text', 'Accent as small text (AA)'],
  ['--color-accent-soft', 'Accent tint'],
  ['--color-positive', 'Status: positive'],
  ['--color-caution', 'Status: caution / archived'],
  ['--color-danger', 'Status: errors'],
];
const TYPE = [
  ['--text-4xl', 'display', 'Home headline'],
  ['--text-3xl', 'display', 'Page title (h1)'],
  ['--text-2xl', 'display', 'Section title (h2)'],
  ['--text-xl', 'sans', 'Sub-section (h3)'],
  ['--text-lg', 'sans', 'Lede and prose'],
  ['--text-md', 'sans', 'Body and row titles'],
  ['--text-sm', 'sans', 'Secondary text'],
  ['--text-xs', 'mono', 'Metadata: 3d ago · USD 120k'],
  ['--text-2xs', 'mono', 'LABELS AND LEGENDS'],
];

const SAMPLE_DESCRIPTION = `We build tools for infrastructure teams.
What you’ll do:
• Design and operate services in Go
• Own the on-call rotation for your area
Requirements
1. Five years of backend experience
2. Comfort with Kubernetes
ABOUT THE TEAM
Eight engineers across three time zones.`;

export default function StyleguidePage() {
  if (process.env.NODE_ENV === 'production') notFound();
  const now = currentTime();
  const active = getActiveJobs().map(toSummary);
  const withEverything = active.find((job) => job.companyLogo && job.salary && job.tags.length > 3);
  const bare = active.find((job) => !job.companyLogo && !job.salary && !job.tags.length);
  const longLocation = active.find((job) => job.location.split(',').length > 20);
  const longTitle = [...active].sort((a, b) => b.title.length - a.title.length)[0];
  const updated = active.find((job) => job.dateKind === 'updated' && job.salary);
  const archived = getAllJobs().find((job) => job.archived);
  const fixtures = [withEverything, bare, longLocation, longTitle, updated]
    .filter((job) => job !== undefined)
    .map((job) => toSummary(job));
  const broken = withEverything
    ? {
        ...toSummary(withEverything),
        id: 'styleguide-broken-logo',
        companyLogo: 'https://invalid.example/logo.png',
      }
    : undefined;

  return (
    <div className="container">
      <PageHeader
        label="Design system"
        meta="Not shown in production"
        title="DevJobs style guide"
        lede="Tokens and components in their real states, using live catalog data. See docs/DESIGN.md for usage rules."
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Style guide' }]}
      />

      <Section
        id="color"
        title="Colour"
        description="Toggle the theme in the header to check both."
      >
        <ul role="list" className={styles.swatches}>
          {COLORS.map(([token, use]) => (
            <li key={token} className={styles.swatch}>
              <span className={styles.chipColor} style={{ background: `var(${token})` }} />
              <code>{token}</code>
              <span>{use}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="type" title="Type">
        <ul role="list" className={styles.typeList}>
          {TYPE.map(([token, family, use]) => (
            <li key={token} className={styles.typeRow}>
              <code>{token}</code>
              <span
                style={{
                  fontSize: `var(${token})`,
                  fontFamily: `var(--font-${family})`,
                  fontWeight: family === 'display' ? 500 : undefined,
                  lineHeight: 1.2,
                }}
              >
                {use}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="buttons" title="Buttons, badges and chips">
        <div className={styles.row}>
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ink">Ink</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
          <Button variant="secondary" size="sm">
            Small
          </Button>
          <Button variant="primary" size="lg">
            <Search size={18} aria-hidden="true" />
            Large with icon
          </Button>
          <Button variant="secondary" iconOnly aria-label="Icon-only example">
            <Bookmark size={18} aria-hidden="true" />
          </Button>
          <ButtonLink href="/jobs" variant="secondary">
            Link as button
          </ButtonLink>
        </div>
        <div className={styles.row}>
          <Badge>Neutral</Badge>
          <Badge tone="accent">2 of 3 skills</Badge>
          <Badge tone="positive">Offer</Badge>
          <Badge tone="caution">Archived</Badge>
          <Badge tone="danger">Failed</Badge>
          <Chip>TypeScript</Chip>
          <Chip>Kubernetes</Chip>
          <Chip more>+3</Chip>
          <RemovableChip href="/styleguide" label="Experience" value="Senior" />
        </div>
      </Section>

      <Section
        id="job-row"
        title="Job row"
        description="All logo, salary, tag, date and length states, from real listings. The second-to-last row has a logo URL that fails (fixture)."
      >
        <JobList jobs={fixtures} now={now} label="Job row states" />
        {broken && (
          <div className={styles.single}>
            <JobRow job={broken} now={now} />
          </div>
        )}
        {archived && (
          <div className={styles.single}>
            <JobRow job={toSummary(archived)} now={now} />
          </div>
        )}
        <h3 className={styles.subhead}>Narrow container (stacks below 640px)</h3>
        <div className={styles.narrow}>
          {withEverything && <JobRow job={toSummary(withEverything)} now={now} />}
        </div>
        <h3 className={styles.subhead}>Labelled save</h3>
        {withEverything && (
          <div style={{ maxWidth: '16rem' }}>
            <SaveToggle job={toSummary(withEverything)} variant="labelled" block />
          </div>
        )}
      </Section>

      <Section id="headers" title="Running head, stats and tables">
        <RunningHead label="Running head" meta="Live metadata" />
        <StatGrid
          items={[
            { value: formatCount(active.length), label: 'Active listings' },
            { value: sourceCounts(active).length, label: 'Sources' },
            {
              value: formatCount(active.filter((job) => job.salary).length),
              label: 'With salary',
              note: 'Optional note line',
            },
          ]}
        />
        <div className={styles.split}>
          <SourcesTable counts={sourceCounts(active)} total={active.length} />
        </div>
      </Section>

      <Section
        id="landing"
        title="Landing-page parts"
        description="From src/components/hubs, fed by the largest skill page in the registry. Server components only: they read the registry, so client code never imports them."
      >
        <LandingDemo />
      </Section>

      <Section id="links" title="Link grid with counts">
        <LinkGrid items={categoryLinks(active)} />
      </Section>

      <Section id="notices" title="Notices and empty states">
        <div className={styles.stack}>
          <Notice title="Information">Neutral context about the page or data.</Notice>
          <Notice tone="caution" title="This listing is archived">
            It may no longer be open.
          </Notice>
          <Notice tone="danger" title="Could not save">
            Browser storage may be full or disabled.
          </Notice>
          <Notice tone="positive" compact>
            Compact positive notice.
          </Notice>
          <EmptyState
            level={3}
            icon={<Search size={20} />}
            title="No jobs match these filters"
            actions={
              <ButtonLink href="/jobs" variant="primary">
                Reset all filters
              </ButtonLink>
            }
          >
            Say what is missing, why, and what to do next.
          </EmptyState>
        </div>
      </Section>

      <Section id="forms" title="Form controls and filters">
        <div className={styles.columns}>
          <FormDemo />
          <FilterDemo />
        </div>
      </Section>

      <Section id="pagination" title="Pagination">
        <Pagination
          page={3}
          pages={480}
          hrefFor={(page) => `/styleguide?page=${page}`}
          summary="Showing 25–36 of 5,754"
          label="Example pagination"
        />
      </Section>

      <Section id="prose" title="Prose and parsed descriptions" split>
        <JobDescription text={SAMPLE_DESCRIPTION} />
        <Prose>
          <h2>Prose heading</h2>
          <p>
            Long-form text is set at 18px with a 1.65 line height and a 42rem measure.{' '}
            <a href="#prose">Links</a> carry an accent underline.
          </p>
        </Prose>
      </Section>

      <Section id="faq" title="FAQ accordion" split>
        <Faq
          items={[
            { question: 'Does it work without JavaScript?', answer: 'Yes. It is native details.' },
            { question: 'Can answers hold markup?', answer: <p>Yes, pass React nodes.</p> },
          ]}
        />
      </Section>
    </div>
  );
}

/** Landing-page furniture with real registry data (the largest skill page). */
function LandingDemo() {
  const registry = hubRegistry();
  const page =
    registry.landings.find((hub) => hub.facets[0].kind === 'skill' && hub.indexable) ??
    registry.landings[0];
  if (!page) return <p>No landing pages in this build.</p>;
  const groups = relatedGroups(page).slice(0, 2);
  const bands = payBands(page.jobs);
  const pay = salaryRows('skill')
    .slice(0, 4)
    .map((row) => ({
      key: row.page.path,
      label: row.label,
      href: row.page.path,
      count: row.page.count,
      pay: row.pay,
      share: row.page.count / registry.jobs.length,
    }));
  return (
    <div className={styles.stack}>
      <RunningHead label="Remote jobs · Skill" meta={<Refreshed at={registry.snapshotAt} />} />
      <HeaderLinks>
        <FeedLink href="/feed.xml" label="all jobs" />
      </HeaderLinks>
      <StatGrid
        compact
        items={[
          { value: count(page.count), label: 'Open roles' },
          {
            value: '—',
            label: 'Median annual pay (USD)',
            note: 'No listing states pay',
          },
        ]}
      />
      <FactsTable caption="FactsTable: label, value, sample" rows={factRows(page).slice(0, 5)} />
      <PayTable
        caption="PayTable with a share column; “—” below the minimum sample"
        header="Skill"
        rows={pay}
      />
      <DataTable
        caption="DataTable with ShareBar cells (distributions only)"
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
      <MoreLink href={page.path} note="MoreLink: a note and a secondary button under a list.">
        Filter all {count(page.count)} in the directory
      </MoreLink>
      {groups.length > 0 && <RelatedLinks groups={groups} />}
      <LetterIndex letters={['A', 'B', 'C', 'D', 'E', '#']} label="LetterIndex example" />
    </div>
  );
}
