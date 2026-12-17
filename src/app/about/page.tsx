import { pageMetadata } from '@/lib/metadata';
import { getActiveJobs, toSummary } from '@/shared/catalog';
import { FAQS } from '@/shared/seo';
import { JOB_SOURCES } from '@/shared/sources';
import { ArticleLayout, AsideBlock } from '@/components/content/ArticleLayout';
import { SourcesTable } from '@/components/home/HomeSections';
import { sourceCounts } from '@/components/jobs/stats';
import { formatCount } from '@/components/jobs/format';
import { Section } from '@/components/ui/Section';
import { Faq } from '@/components/ui/Faq';

export const revalidate = 3600;
export const metadata = pageMetadata({
  title: 'About, sources & how it works',
  description:
    'Learn where DevJobs listings come from, how updates and skill matching work, and where your saved jobs are stored.',
  path: '/about',
});

const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

export default function AboutPage() {
  const jobs = getActiveJobs().map(toSummary);
  return (
    <ArticleLayout
      label="About"
      title="About DevJobs"
      lede="A remote job directory and a personal application tracker. Listings from external job boards in one place, so you can compare them, build a shortlist and keep track of your next steps."
      aside={
        <AsideBlock
          title="Active listings by source"
          note={`${formatCount(jobs.length)} active listings in total. Counts change with every refresh.`}
        >
          <SourcesTable counts={sourceCounts(jobs)} total={jobs.length} />
        </AsideBlock>
      }
      after={
        <Section id="faq" title="Questions" split data-faq-section="">
          <Faq items={FAQS.map((faq) => ({ question: faq.question, answer: faq.answer }))} />
        </Section>
      }
    >
      <h2>Where the jobs come from</h2>
      <p>
        Our aggregator reads public feeds and APIs from{' '}
        {JOB_SOURCES.map((source, index) => (
          <span key={source.name}>
            {index > 0 ? (index === JOB_SOURCES.length - 1 ? ' and ' : ', ') : ''}
            <a href={source.url} {...external}>
              {source.label}
            </a>
          </span>
        ))}
        . Available sources can vary between updates. Each listing names its source and links to the
        original page.
      </p>
      <h2>How listings are maintained</h2>
      <p>
        The data pipeline is scheduled twice a day. It removes duplicate source URLs, cleans
        descriptions, and keeps listings published or updated by a source in the last 30 days in
        discovery. Source update dates are labelled separately. Unknown dates are never replaced
        with today’s date. Known expiry dates are respected. Individual jobs may close before they
        leave our directory.
      </p>
      <p>
        Job titles, descriptions and compensation originate with the source. We do not independently
        verify employers or openings, and we do not rank listings by payments. Location eligibility
        must be checked with the employer: remote work is not necessarily available worldwide.
      </p>
      <h2>How matching and filtering work</h2>
      <p>
        We detect technologies from listing text and compare your selected skills with the title,
        detected technologies and short summary. Each job shows how many of your skills it mentions.
        That is keyword overlap and does not predict hiring outcomes. Experience and employment type
        filters use source text, so confirm those details on the original listing.
      </p>
      <h2>A tracker that stays with you</h2>
      <p>
        Your saved jobs, statuses and skills are stored in this browser. There is no account and no
        cross-device sync. Export your application board as CSV to keep a copy. Clearing browser
        data also clears your saved jobs.
      </p>
      <h2>Corrections and feedback</h2>
      <p>
        DevJobs is maintained by{' '}
        <a href="https://github.com/pranavv00" {...external}>
          Pranav Gawande
        </a>
        . Report listing corrections at the original source. For problems with this site, use the{' '}
        <a href="https://github.com/pranavv00/devjobs.site/issues" {...external}>
          project’s issue tracker
        </a>
        .
      </p>
    </ArticleLayout>
  );
}
