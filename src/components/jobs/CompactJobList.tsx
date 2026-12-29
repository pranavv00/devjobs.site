import Link from 'next/link';
import { displayLocation, type JobSummary } from '@/shared/jobs';
import { LinkPending } from '@/components/ui/LinkPending';
import { CompanyLogo } from './CompanyLogo';
import { compactSalary } from './format';
import styles from './CompactJobList.module.css';

/**
 * A short list of jobs for narrow columns (the job page aside, landing-page sidebars): logo,
 * title, company and place. Each title is the link; no save toggle, no tags.
 */
export function CompactJobList({ jobs, label }: { jobs: JobSummary[]; label?: string }) {
  return (
    <ul role="list" className={styles.list} aria-label={label} data-compact-jobs="">
      {jobs.map((job) => {
        const salary = compactSalary(job.salary);
        return (
          <li key={job.id} className={styles.item}>
            <CompanyLogo src={job.companyLogo} company={job.company} size={32} />
            <div className={styles.text}>
              <Link
                href={`/jobs/${job.slug}`}
                prefetch={false}
                className={styles.title}
                data-track-view={job.source}
                lang={job.lang || undefined}
              >
                {job.title}
                <LinkPending />
              </Link>
              <p className={styles.meta}>
                <span className={styles.company}>{job.company}</span>
                <span className={styles.place}>
                  {displayLocation(job) || 'Location not stated'}
                </span>
              </p>
              {salary && <p className={styles.salary}>{salary}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
