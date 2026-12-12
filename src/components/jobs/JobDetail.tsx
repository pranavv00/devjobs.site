import { ArrowUpRight } from 'lucide-react';
import type { Job, JobSummary } from '@/shared/jobs';
import { Breadcrumbs } from '@/components/ui/PageHeader';
import { Notice } from '@/components/ui/Notice';
import { Badge, Chip } from '@/components/ui/Badge';
import { buttonClass } from '@/components/ui/Button';
import { CompanyLogo } from './CompanyLogo';
import { SaveToggle } from './SaveToggle';
import { JobDescription } from './JobDescription';
import { MatchScore } from './MatchScore';
import {
  absoluteDate,
  dateLabel,
  employmentLabel,
  experienceLabel,
  isValidDate,
  locationCount,
  locationLabel,
  relativeAgeLong,
  sourceLabel,
  visibleTags,
} from './format';
import styles from './JobDetail.module.css';
import Link from 'next/link';

function KeyFact({
  label,
  children,
  wide,
}: {
  label: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? `${styles.fact} ${styles.factWide}` : styles.fact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * The job page body. Grid areas: head / apply / description / details. On small screens the
 * description comes before the secondary details, and the apply bar sticks to the bottom of
 * the viewport for as long as the listing is on screen.
 */
export function JobDetail({ job, summary, now }: { job: Job; summary: JobSummary; now: number }) {
  const source = sourceLabel(job.source);
  const applyHref = job.archived ? job.url : job.applyUrl || job.url;
  const kind = dateLabel(job);
  const employment = employmentLabel(job.sourceEmploymentType || job.employmentType);
  const experience = job.experienceLevel || experienceLabel(job.experience);
  const countries = job.applicantCountries;
  const { shown, hidden } = visibleTags(job.tags, 8);
  const places = locationCount(job.location);

  return (
    <article className={styles.detail} data-job-detail="" data-archived={job.archived || undefined}>
      <div className={styles.head}>
        <Breadcrumbs
          items={[
            { name: 'Home', href: '/' },
            { name: 'Jobs', href: '/jobs' },
            { name: job.title },
          ]}
        />
        {job.archived && (
          <div className={styles.archived}>
            <Notice
              tone="caution"
              title="This listing is archived"
              role="status"
              data-archived-notice=""
            >
              <p>
                It is older than our 30-day discovery window or past the source’s expiry date, so it
                may no longer be open. Check the original listing for availability, or{' '}
                <Link href="/jobs">browse current jobs</Link>.
              </p>
            </Notice>
          </div>
        )}
        <header className={styles.header}>
          <div className={styles.identity}>
            <CompanyLogo src={job.companyLogo} company={job.company} size={56} />
            <p className={styles.company}>{job.company}</p>
          </div>
          <h1 className={styles.title}>{job.title}</h1>
          <div className={styles.keyFactsWrap}>
            <dl className={styles.keyFacts} data-key-facts="">
              <KeyFact label="Location" wide={places > 1 || job.location.length > 24}>
                <span title={places > 3 ? job.location : undefined}>
                  {locationLabel(job.location)}
                </span>
              </KeyFact>
              <KeyFact label="Salary">
                {job.salary ? (
                  <span className={styles.mono}>{job.salary}</span>
                ) : (
                  <span className={styles.quiet}>Not disclosed</span>
                )}
              </KeyFact>
              {employment && <KeyFact label="Type">{employment}</KeyFact>}
              {experience && <KeyFact label="Seniority">{experience}</KeyFact>}
              <KeyFact label={kind}>
                {isValidDate(job.posted_at) ? (
                  <time dateTime={job.posted_at} className={styles.mono}>
                    {absoluteDate(job.posted_at)}
                    <span className={styles.quiet}> · {relativeAgeLong(job.posted_at, now)}</span>
                  </time>
                ) : (
                  <span className={styles.quiet}>Not provided</span>
                )}
              </KeyFact>
              <KeyFact label="Source">{source}</KeyFact>
            </dl>
          </div>
          {(shown.length > 0 || job.archived) && (
            <div className={styles.tags}>
              {job.archived && <Badge tone="caution">Archived</Badge>}
              <MatchScore job={summary} />
              {shown.map((tag) => (
                <Chip key={tag}>{tag}</Chip>
              ))}
              {hidden > 0 && <Chip more>+{hidden}</Chip>}
            </div>
          )}
        </header>
      </div>

      <div className={styles.apply} data-apply-panel="">
        <a
          className={buttonClass(
            { variant: job.archived ? 'secondary' : 'primary', size: 'lg' },
            styles.applyButton,
          )}
          href={applyHref}
          target="_blank"
          rel="noopener noreferrer"
          data-apply=""
          {...(job.archived ? {} : { 'data-track-apply': job.source })}
        >
          {job.archived ? 'Check the original listing' : `Apply on ${source}`}
          <ArrowUpRight size={18} aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        <SaveToggle job={summary} variant="labelled" />
        <p className={styles.applyNote}>
          Opens {source} in a new tab. DevJobs does not handle applications.
        </p>
      </div>

      <section className={styles.description} aria-labelledby="description-heading">
        <h2 id="description-heading" className={styles.sectionTitle}>
          About the role
        </h2>
        <JobDescription text={job.description} />
        <p className={styles.attribution}>
          Description supplied by{' '}
          <a href={job.url} target="_blank" rel="noopener noreferrer">
            {source}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
          . Confirm requirements, location eligibility and availability on the original listing.
        </p>
      </section>

      <aside className={styles.details} aria-labelledby="details-heading">
        <h2 id="details-heading" className={styles.detailsTitle}>
          Listing details
        </h2>
        <dl className={styles.detailList}>
          <div>
            <dt>Company</dt>
            <dd>{job.company}</dd>
          </div>
          <div>
            <dt>Location in listing</dt>
            <dd>
              {places > 6 ? (
                <details className={styles.more}>
                  <summary>
                    {locationLabel(job.location)}{' '}
                    <span className={styles.quiet}>· show all {places}</span>
                  </summary>
                  <p>{job.location}</p>
                </details>
              ) : (
                job.location || 'Not stated'
              )}
            </dd>
          </div>
          {countries.length > 0 && (
            <div>
              <dt>Eligible countries (source)</dt>
              <dd>
                {countries.length > 6 ? (
                  <details className={styles.more}>
                    <summary>
                      {countries.slice(0, 3).join(', ')}{' '}
                      <span className={styles.quiet}>· show all {countries.length}</span>
                    </summary>
                    <p>{countries.join(', ')}</p>
                  </details>
                ) : (
                  countries.join(', ')
                )}
              </dd>
            </div>
          )}
          {Boolean(job.timezoneRestrictions?.length) && (
            <div>
              <dt>Time zones (UTC offsets)</dt>
              <dd className={styles.mono}>{job.timezoneRestrictions!.join(', ')}</dd>
            </div>
          )}
          <div>
            <dt>Salary</dt>
            <dd className={job.salary ? styles.mono : styles.quiet}>
              {job.salary || 'Not disclosed'}
            </dd>
          </div>
          <div>
            <dt>{kind === 'Updated' ? 'Updated at source' : 'Posted'}</dt>
            <dd className={styles.mono}>
              {isValidDate(job.posted_at) ? (
                <time dateTime={job.posted_at}>{absoluteDate(job.posted_at)}</time>
              ) : (
                'Not provided'
              )}
            </dd>
          </div>
          {job.lastSeenAt && isValidDate(job.lastSeenAt) && (
            <div>
              <dt>Last seen in source feed</dt>
              <dd className={styles.mono}>
                <time dateTime={job.lastSeenAt}>{absoluteDate(job.lastSeenAt)}</time>
              </dd>
            </div>
          )}
          {job.validThrough && isValidDate(job.validThrough) && (
            <div>
              <dt>Source listing expires</dt>
              <dd className={styles.mono}>
                <time dateTime={job.validThrough}>{absoluteDate(job.validThrough)}</time>
              </dd>
            </div>
          )}
          <div>
            <dt>Source</dt>
            <dd>
              <a href={job.url} target="_blank" rel="noopener noreferrer">
                {source}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </dd>
          </div>
        </dl>
        <p className={styles.detailsNote}>
          Remote roles can have country, time zone or work authorisation requirements.
        </p>
      </aside>
    </article>
  );
}
