import type { Metadata } from 'next';
import Link from 'next/link';
import { permanentRedirect } from 'next/navigation';
import { pageMetadata } from '@/lib/metadata';
import { findClosedJob, getActiveJobs, toSummary, type ClosedJob } from '@/shared/catalog';
import { closedSummary } from '@/shared/closed-jobs';
import { MAX_JOB_AGE_DAYS } from '@/shared/jobs';
import { relatedJobs } from '@/shared/related-jobs';
import { roleLabel, techLabel } from '@/shared/vocabulary';
import { hubRegistry } from '@/shared/hubs';
import { companyKey } from '@/shared/companies';
import { Breadcrumbs } from '@/components/ui/PageHeader';
import { Notice } from '@/components/ui/Notice';
import { Chip } from '@/components/ui/Badge';
import { Section, SectionAction } from '@/components/ui/Section';
import { JobList } from './JobRow';
import { absoluteDate, currentTime, isValidDate, sourceLabel } from './format';
import styles from './ClosedJob.module.css';

/** Why the listing closed, in plain words. Never claims more than the recorded evidence. */
function reasonText(job: ClosedJob): string {
  const source = sourceLabel(job.source);
  if (job.reason === 'expired') return `Its closing date on ${source} has passed.`;
  if (job.reason === 'aged')
    return `It was listed more than ${MAX_JOB_AGE_DAYS} days ago. We stop showing listings at that age because most have been filled by then.`;
  if (job.evidence === 'feed_absence') return `${source} no longer lists it.`;
  return `${source} has taken the listing down: its page was gone on two separate checks.`;
}

/**
 * Resolve a slug to a closed listing still in its grace period, redirecting stale slugs to the
 * canonical one. Returns undefined when nothing matches (the caller answers 404).
 */
async function resolve(slug: string): Promise<ClosedJob | undefined> {
  const job = await findClosedJob(slug);
  if (job && slug !== job.slug) permanentRedirect(`/jobs/${job.slug}`);
  return job;
}

/** Metadata for a closed listing's URL: never indexed. */
export async function closedJobMetadata(slug: string): Promise<Metadata | undefined> {
  const job = await resolve(slug);
  if (!job) return undefined;
  return pageMetadata({
    title: `Closed: ${job.title} at ${job.company}`,
    description: `This ${job.title} role at ${job.company} has closed. See similar remote roles that are still open.`,
    path: `/jobs/${job.slug}`,
    noindex: true,
  });
}

/** "This role has closed" page with similar open roles; no JobPosting markup, no apply link. */
export async function closedJobPage(slug: string): Promise<React.ReactElement | undefined> {
  const job = await resolve(slug);
  if (!job) return undefined;
  const now = currentTime();
  // Full records, as on the job page: summaries drop the regions related-jobs.ts judges by.
  const related = relatedJobs(closedSummary(job), getActiveJobs()).map(toSummary);
  const skills = (job.skills ?? []).slice(0, 8);
  const posted = job.dateKind === 'updated' ? 'Last updated at source' : 'Posted';
  // Link the company only when it has a page now, using the registry's own company key.
  const companyPage = hubRegistry().companyBySlug.get(companyKey(job.company));
  return (
    <div className="container">
      <article className={styles.closed} data-closed-job="" data-reason={job.reason}>
        <Breadcrumbs
          items={[
            { name: 'Home', href: '/' },
            { name: 'Jobs', href: '/jobs' },
            { name: job.title },
          ]}
        />
        <div className={styles.notice}>
          <Notice tone="caution" title="This role has closed" role="status" data-closed-notice="">
            <p>
              {reasonText(job)} It is no longer open for applications through DevJobs.{' '}
              <Link href="/jobs">Browse open jobs</Link>.
            </p>
          </Notice>
        </div>
        <header className={styles.header}>
          <p className={styles.company}>
            {companyPage ? (
              <Link href={companyPage.path} prefetch={false}>
                {job.company}
              </Link>
            ) : (
              job.company
            )}
          </p>
          <h1 className={styles.title}>{job.title}</h1>
        </header>
        <dl className={styles.facts}>
          <div>
            <dt>Source</dt>
            <dd>{sourceLabel(job.source)}</dd>
          </div>
          <div>
            <dt>{posted}</dt>
            <dd className={styles.mono}>
              {isValidDate(job.posted_at) ? (
                <time dateTime={job.posted_at}>{absoluteDate(job.posted_at)}</time>
              ) : (
                'Not provided'
              )}
            </dd>
          </div>
          {job.lastConfirmedOpen && isValidDate(job.lastConfirmedOpen) && (
            <div>
              <dt>Last confirmed open</dt>
              <dd className={styles.mono}>
                <time dateTime={job.lastConfirmedOpen}>{absoluteDate(job.lastConfirmedOpen)}</time>
              </dd>
            </div>
          )}
          <div>
            <dt>Closed</dt>
            <dd className={styles.mono}>
              <time dateTime={job.closedAt} data-closed-at="">
                {absoluteDate(job.closedAt)}
              </time>
            </dd>
          </div>
          {job.role && (
            <div>
              <dt>Role</dt>
              <dd>{roleLabel(job.role)}</dd>
            </div>
          )}
        </dl>
        {skills.length > 0 && (
          <div className={styles.skills} aria-label="Skills">
            {skills.map((skill) => (
              <Chip key={skill}>{techLabel(skill)}</Chip>
            ))}
          </div>
        )}
        <Section
          id="similar-open-roles"
          title={related.length ? 'Similar open roles' : 'Keep exploring'}
          description={
            related.length
              ? 'Matched on shared skills and role. Check each employer’s location requirements.'
              : 'No close matches right now. The full directory is one click away.'
          }
          action={<SectionAction href="/jobs">Browse all jobs</SectionAction>}
        >
          {related.length > 0 && <JobList jobs={related} now={now} label="Similar open roles" />}
          <ul role="list" className={styles.more} aria-label="More open roles">
            {companyPage && (
              <li>
                <Link href={companyPage.path} prefetch={false}>
                  {companyPage.count === 1
                    ? `1 open role at ${job.company}`
                    : `${companyPage.count.toLocaleString('en-US')} open roles at ${job.company}`}
                </Link>
              </li>
            )}
            {job.role && (
              <li>
                <Link href={`/jobs?role=${encodeURIComponent(job.role)}`} prefetch={false}>
                  All open {roleLabel(job.role)} roles
                </Link>
              </li>
            )}
            {skills.slice(0, 2).map((skill) => (
              <li key={skill}>
                <Link href={`/jobs?skill=${encodeURIComponent(skill)}`} prefetch={false}>
                  Open roles using {techLabel(skill)}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </article>
    </div>
  );
}
