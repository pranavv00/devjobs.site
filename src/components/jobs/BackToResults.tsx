'use client';
import Link from 'next/link';
import { useReturnToResults } from '@/shared/last-search';

/** The "Jobs" breadcrumb: back to the results this job was opened from, else plain /jobs. */
export function JobsCrumb({ id }: { id: string }) {
  const results = useReturnToResults(id);
  return (
    <Link href={results || '/jobs'} prefetch={false}>
      Jobs
    </Link>
  );
}

/** "Back to results ·", only on the job opened from /jobs results ("Browse all jobs" follows). */
export function BackToResults({ id }: { id: string }) {
  const results = useReturnToResults(id);
  if (!results) return null;
  return (
    <>
      <Link href={results} prefetch={false} data-back-to-results="">
        Back to results
      </Link>
      <span aria-hidden="true"> · </span>
    </>
  );
}
