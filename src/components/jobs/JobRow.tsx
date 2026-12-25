import Link from 'next/link';
import { displayLocation, type JobSummary } from '@/shared/jobs';
import { Badge, Chip } from '@/components/ui/Badge';
import { LinkPending } from '@/components/ui/LinkPending';
import { CompanyLogo } from './CompanyLogo';
import { MatchScore } from './MatchScore';
import { SaveToggle } from './SaveToggle';
import {
  absoluteDate,
  compactSalary,
  dateLabel,
  isValidDate,
  relativeAge,
  relativeAgeLong,
  sourceLabel,
  visibleTags,
} from './format';
import styles from './JobRow.module.css';

export function jobHref(job: Pick<JobSummary, 'slug'>): string {
  return `/jobs/${job.slug}`;
}

/** "Posted 3d ago" with a long form for screen readers and the absolute date on hover. */
export function JobAge({ job, now }: { job: JobSummary; now: number }) {
  const label = dateLabel(job);
  if (!isValidDate(job.posted_at)) return <span className={styles.age}>Date not provided</span>;
  return (
    <time
      className={styles.age}
      dateTime={job.posted_at}
      title={`${label} ${absoluteDate(job.posted_at)}`}
    >
      <span aria-hidden="true">
        {label === 'Updated' ? 'Updated ' : ''}
        {relativeAge(job.posted_at, now)}
      </span>
      <span className="sr-only">
        {label} {relativeAgeLong(job.posted_at, now)}
      </span>
    </time>
  );
}

/**
 * The job list item. Dense, aligned, and fully clickable: the title link stretches over the
 * row while the save toggle stays its own focus stop.
 *
 * Layout follows the width of its container, not the viewport: from 640px it is a single
 * aligned row with salary, age and source in a right-hand column; below that it stacks.
 *
 * Works in Server and Client Components; the interactive parts are small client islands.
 */
export function JobRow({
  job,
  now,
  headingLevel = 3,
}: {
  job: JobSummary;
  now: number;
  headingLevel?: 2 | 3 | 4;
}) {
  const Heading = `h${headingLevel}` as const;
  const salary = compactSalary(job.salary);
  const { shown, hidden } = visibleTags(job.tags);
  const location = displayLocation(job).trim() || 'Location not stated';
  return (
    <article
      className={styles.container}
      data-job-row=""
      data-job-id={job.id}
      data-archived={job.archived || undefined}
    >
      <div className={styles.row}>
        <div className={styles.logo}>
          <CompanyLogo src={job.companyLogo} company={job.company} size={40} />
        </div>
        <div className={styles.main}>
          <Heading className={styles.title}>
            <Link
              href={jobHref(job)}
              prefetch={false}
              className={styles.link}
              data-track-view={job.source}
            >
              {job.title}
              <LinkPending />
            </Link>
          </Heading>
          <p className={styles.meta}>
            <span className={styles.company}>{job.company}</span>
            <span
              className={styles.location}
              title={
                location !== job.location.trim() && job.location.trim() ? job.location : undefined
              }
            >
              <span className="sr-only">Location: </span>
              {location}
            </span>
          </p>
          {/* Hidden by :empty when there are no tags, no archive flag and no saved skills. */}
          <div className={styles.tags}>
            {job.archived && <Badge tone="caution">Archived</Badge>}
            <MatchScore job={job} />
            {shown.map((tag) => (
              <Chip key={tag}>{tag}</Chip>
            ))}
            {hidden > 0 && (
              <Chip more>
                +{hidden}
                <span className="sr-only"> more {hidden === 1 ? 'tag' : 'tags'}</span>
              </Chip>
            )}
          </div>
        </div>
        <div className={styles.facts}>
          {salary ? (
            <span className={styles.salary} title={job.salary}>
              <span className="sr-only">Salary: </span>
              {salary}
            </span>
          ) : (
            <span className={styles.noSalary} aria-hidden="true">
              —
            </span>
          )}
          <span className={styles.when}>
            <JobAge job={job} now={now} />
            <span className={styles.source}>
              <span className="sr-only">Source: </span>
              {sourceLabel(job.source)}
            </span>
          </span>
        </div>
        <div className={styles.save}>
          <SaveToggle job={job} />
        </div>
      </div>
    </article>
  );
}

/** Rows in a list with hairline separators. */
export function JobList({
  jobs,
  now,
  headingLevel = 3,
  label,
}: {
  jobs: JobSummary[];
  now: number;
  headingLevel?: 2 | 3 | 4;
  label?: string;
}) {
  return (
    <ul role="list" className={styles.list} aria-label={label} data-job-list="">
      {jobs.map((job) => (
        <li key={job.id} className={styles.item}>
          <JobRow job={job} now={now} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}
