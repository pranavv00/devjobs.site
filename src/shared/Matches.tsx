'use client';
import { useEffect, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { matchScore, type JobSummary } from './jobs';
import { useSkills } from './storage';
import JobCard from './JobCard';
import TechStackInput from './TechStackInput';
/**
 * Pass `jobs` to embed listings in the page, or `jobsUrl` to download them only once the
 * visitor has skills to match (keeps the page small; matching still happens in the browser).
 */
type Props = { jobs: JobSummary[]; jobsUrl?: never } | { jobs?: never; jobsUrl: string };
export default function Matches({ jobs: embeddedJobs, jobsUrl }: Props) {
  const { skills } = useSkills();
  const [limit, setLimit] = useState(12);
  const [downloaded, setDownloaded] = useState<JobSummary[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const shouldDownload = Boolean(jobsUrl) && skills.length > 0 && !downloaded;
  useEffect(() => {
    if (!shouldDownload || !jobsUrl) return;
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
  }, [shouldDownload, jobsUrl]);
  const jobs = embeddedJobs ?? downloaded;
  const loading = skills.length > 0 && !jobs && !loadFailed;
  const failed = skills.length > 0 && !jobs && loadFailed;
  const matches = useMemo(
    () =>
      (jobs ?? [])
        .map((job) => ({ job, score: matchScore(job, skills) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score),
    [jobs, skills],
  );
  return (
    <div className="page-content">
      <div className="page-heading">
        <p className="eyebrow">A more personal search</p>
        <h1>Made for your skill set.</h1>
        <p>Start with what you know. Find opportunities that speak your language.</p>
      </div>
      <TechStackInput />
      <p className="results-summary" role="status">
        {!skills.length
          ? 'Add your first skill to see matching jobs.'
          : loading
            ? 'Finding jobs that match your skills…'
            : failed
              ? 'Jobs could not be loaded. Check your connection and reload the page.'
              : `${matches.length} jobs share skills with your stack.`}
      </p>
      {loading ? null : matches.length ? (
        <>
          <div className="jobs-grid">
            {matches.slice(0, limit).map(({ job }) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
          {limit < matches.length && (
            <div className="load-more">
              <button className="button button-secondary" onClick={() => setLimit(limit + 12)}>
                Show more matches
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="empty-state">
          <Sparkles size={32} aria-hidden="true" />
          <h2>
            {failed
              ? 'Jobs didn’t load.'
              : skills.length
                ? 'No matches just yet.'
                : 'Let’s find your kind of work.'}
          </h2>
          <p>
            {failed
              ? 'Reload the page to try again, or browse all available opportunities.'
              : skills.length
                ? 'Try another skill, or browse all available opportunities.'
                : 'Your skills stay in this browser. No profile or sign-up required.'}
          </p>
          <a href="/jobs" className="button button-secondary">
            Browse all jobs
          </a>
        </div>
      )}
    </div>
  );
}
