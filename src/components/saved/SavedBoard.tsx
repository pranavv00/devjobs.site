'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Bookmark, Download, GripVertical } from 'lucide-react';
import { csvCell } from '@/shared/jobs';
import { useSavedJobs, type JobStatus } from '@/shared/storage';
import { JobRow } from '@/components/jobs/JobRow';
import { currentTime } from '@/components/jobs/format';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Notice } from '@/components/ui/Notice';
import { FieldError, Select } from '@/components/ui/Field';
import styles from './SavedBoard.module.css';

const COLUMNS: { id: JobStatus; title: string }[] = [
  { id: 'saved', title: 'Saved' },
  { id: 'applied', title: 'Applied' },
  { id: 'interviewing', title: 'Interviewing' },
  { id: 'offer', title: 'Offer' },
];

const noop = () => () => {};

/**
 * Which saved jobs are no longer listed, from /saved/open-jobs.json (the IDs of open listings).
 * `checked` holds the saved IDs the list was fetched for: only those are judged. A job saved later
 * (in another tab, maybe from a newer deploy than the list) triggers a fresh download instead of
 * being judged against an older list, which could wrongly call it closed.
 * `no-cache` revalidates with the server, so right after a deploy a copy cached in this browser
 * isn't used. Failure is silent on purpose: no mark is better than a wrong one.
 */
type ListingCheck = { open: Set<string>; checked: Set<string> };
function useListingCheck(savedIds: string[]): ListingCheck | null {
  const [check, setCheck] = useState<ListingCheck | null>(null);
  // A string, so the effect re-runs when the saved IDs change, not on every render.
  const key = savedIds.join(' ');
  const stale = !check || savedIds.some((id) => !check.checked.has(id));
  useEffect(() => {
    if (!key || !stale) return;
    let cancelled = false;
    const checked = new Set(key.split(' '));
    fetch('/saved/open-jobs.json', { cache: 'no-cache' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        const list = (data as { ids?: unknown } | null)?.ids;
        // An empty list means a broken build, not "everything closed": ignore it.
        if (!cancelled && Array.isArray(list) && list.length > 0)
          setCheck({
            open: new Set(list.filter((id): id is string => typeof id === 'string')),
            checked,
          });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key, stale]);
  return check;
}

/** Application tracker: saved jobs grouped by status, stored only in this browser. */
export default function SavedBoard() {
  const { savedJobs, jobStatuses, updateJobStatus } = useSavedJobs();
  // False during server render and hydration, true after: avoids flashing the empty state.
  const ready = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState<JobStatus | null>(null);
  const now = currentTime();
  const check = useListingCheck(ready ? savedJobs.map((job) => job.id) : []);
  // Saved copies keep the summary from when they were saved. Once a job is checked, today's list
  // decides the site's usual "Archived" badge (JobRow), as its own page decides open or closed:
  // missing means closed, and a listing that reopened loses a stale saved mark.
  const isChecked = (id: string) => check !== null && check.checked.has(id);
  const isClosed = (id: string) => isChecked(id) && !check?.open.has(id);
  const closedCount = savedJobs.filter((job) => isClosed(job.id)).length;

  function move(id: string, status: JobStatus) {
    setError(
      updateJobStatus(id, status)
        ? ''
        : 'Could not update the status. Browser storage may be full or disabled.',
    );
  }
  function exportCsv() {
    const rows = [
      ['Title', 'Company', 'Location', 'Salary', 'Status', 'Source URL', 'Tags'],
      ...savedJobs.map((job) => [
        job.title,
        job.company,
        job.location,
        job.salary,
        jobStatuses[job.id] || 'saved',
        job.url,
        job.tags.join(', '),
      ]),
    ];
    const blob = new Blob(['﻿', rows.map((row) => row.map(csvCell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob),
      link = document.createElement('a');
    link.href = url;
    link.download = 'devjobs-applications.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const total = savedJobs.length;
  return (
    <div className="container">
      <PageHeader
        label="Application tracker"
        meta={ready && total ? `${total} saved` : undefined}
        title="Saved jobs"
        lede="Your shortlist and where each application stands. Stored in this browser only: no account, no sync."
        actions={
          total > 0 ? (
            <Button variant="secondary" onClick={exportCsv}>
              <Download size={16} aria-hidden="true" />
              Export CSV
            </Button>
          ) : undefined
        }
      />
      {error && (
        <div className={styles.error}>
          <FieldError>{error}</FieldError>
        </div>
      )}
      {!ready ? (
        <p className={styles.loading} role="status">
          Loading your saved jobs…
        </p>
      ) : total ? (
        <>
          <Notice compact>
            Clearing this site’s browser data removes your list. Export a CSV to keep a copy. Move a
            job with its status menu, or drag it to another column on wide screens.
          </Notice>
          <div
            className={styles.board}
            data-saved-board=""
            data-listings-checked={check ? '' : undefined}
          >
            {COLUMNS.map((column) => {
              const jobs = savedJobs.filter(
                (job) => (jobStatuses[job.id] || 'saved') === column.id,
              );
              return (
                <section
                  className={styles.column}
                  key={column.id}
                  aria-label={`${column.title} jobs`}
                  data-column={column.id}
                  data-drag-over={dragOver === column.id || undefined}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(column.id);
                  }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragOver(null);
                    const id = event.dataTransfer.getData('text/plain');
                    if (savedJobs.some((job) => job.id === id)) move(id, column.id);
                  }}
                >
                  <h2 className={styles.columnTitle} id={`column-${column.id}`}>
                    {column.title}
                    <span className={styles.columnCount}>{jobs.length}</span>
                  </h2>
                  {jobs.length ? (
                    <ul role="list" className={styles.items}>
                      {jobs.map((job) => (
                        <li
                          className={styles.item}
                          key={job.id}
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.setData('text/plain', job.id);
                            event.dataTransfer.effectAllowed = 'move';
                          }}
                        >
                          <JobRow
                            job={isChecked(job.id) ? { ...job, archived: isClosed(job.id) } : job}
                            now={now}
                          />
                          <div className={styles.controls}>
                            <GripVertical size={16} className={styles.grip} aria-hidden="true" />
                            <label className={styles.status}>
                              <span className={styles.statusLabel}>Status</span>
                              <Select
                                inline
                                aria-label={`Status for ${job.title}`}
                                value={column.id}
                                onChange={(event) => move(job.id, event.target.value as JobStatus)}
                              >
                                {COLUMNS.map((c) => (
                                  <option value={c.id} key={c.id}>
                                    {c.title}
                                  </option>
                                ))}
                              </Select>
                            </label>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={styles.columnEmpty}>
                      Nothing{' '}
                      {column.id === 'saved' ? 'waiting' : `in ${column.title.toLowerCase()}`} yet.
                    </p>
                  )}
                </section>
              );
            })}
          </div>
          {/* Below the board, so appearing after the download doesn't push the jobs down. */}
          {closedCount > 0 && (
            <div className={styles.closed}>
              <Notice compact tone="caution" data-saved-closed="">
                {closedCount === 1
                  ? '1 saved job is no longer listed on DevJobs. It is marked Archived.'
                  : `${closedCount} saved jobs are no longer listed on DevJobs. They are marked Archived.`}{' '}
                The role may be filled or closed, so check the original listing before you apply.
              </Notice>
            </div>
          )}
        </>
      ) : (
        <EmptyState
          icon={<Bookmark size={20} />}
          title="No saved jobs yet"
          data-saved-empty=""
          actions={
            <ButtonLink href="/jobs" variant="primary">
              Browse jobs
            </ButtonLink>
          }
        >
          Select the bookmark on any listing to add it here. Then track it from Saved to Applied,
          Interviewing and Offer. Nothing leaves this browser.
        </EmptyState>
      )}
    </div>
  );
}
