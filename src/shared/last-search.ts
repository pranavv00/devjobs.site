'use client';
import { useEffect, useSyncExternalStore } from 'react';

/**
 * Lets a job page return to the /jobs results it was opened from ("/jobs?skill=python&page=2")
 * instead of an empty directory.
 *
 * The /jobs page records its current URL, and a click on one of its result rows records which job
 * was opened. Only that job's page links back, so an old search doesn't take over the "Jobs"
 * breadcrumb of other jobs reached from Home, a hub or Saved.
 *
 * sessionStorage, not localStorage: it belongs to this tab and is gone when the tab closes.
 * Without JavaScript or storage, every link stays plain /jobs.
 */
const KEY = 'lastJobsSearch';
interface LastSearch {
  /** The /jobs URL the visitor was on (from jobsUrl). */
  from: string;
  /** Id of the job opened from those results, if any (ids stay put when a slug changes). */
  job?: string;
}

/** Only a /jobs URL on this site is ever linked to, whatever is in storage. */
function isJobsPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value === '/jobs' || value.startsWith('/jobs?')) &&
    value.length <= 4096
  );
}
function write(value: LastSearch) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Storage blocked or full: links keep pointing at /jobs.
  }
}
function read(): Partial<LastSearch> {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null');
    return value && typeof value === 'object' ? (value as Partial<LastSearch>) : {};
  } catch {
    return {};
  }
}
/** The results URL, when job `id` was opened from them; otherwise ''. */
function snapshot(id: string): string {
  const { from, job } = read();
  return job === id && isJobsPath(from) ? from : '';
}
// Storage is written on /jobs and read by a job page that mounts afterwards. pageshow covers a
// page restored from the browser's back/forward cache.
function subscribe(callback: () => void) {
  window.addEventListener('pageshow', callback);
  return () => window.removeEventListener('pageshow', callback);
}

/**
 * Records the /jobs URL being shown (`path`, from jobsUrl) and, when a result row's link is
 * clicked, the job it opens. One listener on the document, so JobRow needs no changes.
 */
export function useRememberJobsSearch(path: string) {
  useEffect(() => {
    // Same results again (e.g. Back from a job page): keep the opened job, so Forward still
    // shows the link. A new search starts over.
    const last = read();
    write(last.from === path ? { from: path, job: last.job } : { from: path });
    function onClick(event: MouseEvent) {
      // A modified click opens a new tab or window; this tab stays on the results.
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const row = (event.target as Element | null)
        ?.closest?.('[data-job-row] a[href^="/jobs/"]')
        ?.closest<HTMLElement>('[data-job-row]');
      if (row?.dataset.jobId) write({ from: path, job: row.dataset.jobId });
    }
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [path]);
}

/** The results to return to from the page of job `id`, or '' (links stay plain /jobs). */
export function useReturnToResults(id: string): string {
  return useSyncExternalStore(
    subscribe,
    () => snapshot(id),
    () => '',
  );
}
