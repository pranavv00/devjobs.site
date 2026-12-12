'use client';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { RotateCw, Sparkles } from 'lucide-react';
import { matchScore, type JobSummary } from '@/shared/jobs';
import { useSkills } from '@/shared/storage';
import { JobList } from '@/components/jobs/JobRow';
import { currentTime, formatCount } from '@/components/jobs/format';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkillsInput } from './SkillsInput';
import styles from './Matches.module.css';

const PAGE = 12;
const noop = () => () => {};

/**
 * Jobs for the visitor's skills. Listings are downloaded only once there are skills to match;
 * matching runs entirely in the browser.
 */
export default function Matches({ jobsUrl }: { jobsUrl: string }) {
  const { skills } = useSkills();
  const ready = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const [limit, setLimit] = useState(PAGE);
  const [downloaded, setDownloaded] = useState<JobSummary[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const shouldDownload = skills.length > 0 && !downloaded;
  useEffect(() => {
    if (!shouldDownload) return;
    let cancelled = false;
    fetch(jobsUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data: unknown) => {
        if (!Array.isArray(data)) throw new Error('Unexpected listings format');
        if (!cancelled) setDownloaded(data as JobSummary[]);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldDownload, jobsUrl, attempt]);
  const loading = skills.length > 0 && !downloaded && !loadFailed;
  const failed = skills.length > 0 && !downloaded && loadFailed;
  const matches = useMemo(
    () =>
      (downloaded ?? [])
        .map((job) => ({ job, score: matchScore(job, skills) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score),
    [downloaded, skills],
  );
  const now = currentTime();

  let status = '';
  if (ready) {
    if (!skills.length) status = 'Add a skill to see matching jobs.';
    else if (loading) status = 'Finding jobs that match your skills…';
    else if (failed) status = 'Jobs could not be loaded.';
    else
      status = `${formatCount(matches.length)} ${matches.length === 1 ? 'job mentions' : 'jobs mention'} at least one of your skills.`;
  }

  return (
    <div className="container">
      <PageHeader
        label="For you"
        title="Jobs for your skills"
        lede="Add the technologies you work with. Jobs that mention them are ranked by how many they share. Your skills never leave this browser."
      />
      <div className={styles.layout}>
        <SkillsInput />
        <section aria-labelledby="matches-heading" className={styles.results}>
          <div className={styles.resultsHead}>
            <h2 id="matches-heading" className={styles.resultsTitle}>
              Matching jobs
            </h2>
            <p className={styles.status} role="status">
              {status}
            </p>
          </div>
          {!ready ? null : loading ? (
            <ul role="list" className={styles.skeleton} aria-hidden="true">
              {Array.from({ length: 4 }, (_, index) => (
                <li key={index}>
                  <span />
                  <span />
                  <span />
                </li>
              ))}
            </ul>
          ) : failed ? (
            <EmptyState
              level={3}
              role="alert"
              title="Listings didn’t load"
              actions={
                <>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setLoadFailed(false);
                      setAttempt((value) => value + 1);
                    }}
                  >
                    <RotateCw size={16} aria-hidden="true" />
                    Try again
                  </Button>
                  <ButtonLink href="/jobs" variant="secondary">
                    Browse all jobs
                  </ButtonLink>
                </>
              }
            >
              Check your connection and try again. Your skills are still saved.
            </EmptyState>
          ) : matches.length ? (
            <>
              <JobList
                jobs={matches.slice(0, limit).map(({ job }) => job)}
                now={now}
                label="Matching jobs"
              />
              <div className={styles.more}>
                <p className={styles.moreNote}>
                  Showing {formatCount(Math.min(limit, matches.length))} of{' '}
                  {formatCount(matches.length)}
                </p>
                {limit < matches.length && (
                  <Button variant="secondary" onClick={() => setLimit(limit + PAGE)}>
                    Show {Math.min(PAGE, matches.length - limit)} more
                  </Button>
                )}
              </div>
            </>
          ) : (
            <EmptyState
              level={3}
              icon={<Sparkles size={20} />}
              title={skills.length ? 'No matches for these skills' : 'Start with one skill'}
              data-matches-empty=""
              actions={
                <ButtonLink href="/jobs" variant="secondary">
                  Browse all jobs
                </ButtonLink>
              }
            >
              {skills.length
                ? 'No active listing mentions these words. Try a more common spelling (for example “Node.js” or “Postgres”) or add a related skill.'
                : 'Type a technology you use, such as React or Python, and press Add skill. No profile or sign-up required.'}
            </EmptyState>
          )}
        </section>
      </div>
    </div>
  );
}
