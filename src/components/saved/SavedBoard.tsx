'use client';
import { useState, useSyncExternalStore } from 'react';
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
          <div className={styles.board} data-saved-board="">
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
                          <JobRow job={job} now={now} />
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
