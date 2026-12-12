'use client';
import { useState } from 'react';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import type { JobSummary } from '@/shared/jobs';
import { useSavedJobs } from '@/shared/storage';
import { trackEvent } from '@/shared/analytics';
import { buttonClass } from '@/components/ui/Button';
import { FieldError } from '@/components/ui/Field';
import styles from './SaveToggle.module.css';

/**
 * Saves a job to this browser. `icon` is the 44px square used in rows; `labelled` is the full
 * button on the job page. The accessible name always includes the job title.
 */
export function SaveToggle({
  job,
  variant = 'icon',
  block = false,
}: {
  job: JobSummary;
  variant?: 'icon' | 'labelled';
  block?: boolean;
}) {
  const { savedJobs, toggleSave } = useSavedJobs();
  const saved = savedJobs.some((item) => item.id === job.id);
  const [error, setError] = useState('');
  const Icon = saved ? BookmarkCheck : Bookmark;
  return (
    <div className={variant === 'icon' ? styles.iconWrap : styles.labelledWrap}>
      <button
        type="button"
        className={
          variant === 'icon'
            ? styles.icon
            : buttonClass({ variant: 'secondary', block }, styles.labelled)
        }
        aria-label={`${saved ? 'Unsave' : 'Save'} ${job.title}`}
        aria-pressed={saved}
        data-save-toggle=""
        title={
          variant === 'icon' ? (saved ? 'Saved. Select to remove' : 'Save this job') : undefined
        }
        onClick={() => {
          const success = toggleSave(job);
          setError(success ? '' : 'Could not save. Browser storage may be full or disabled.');
          if (success) trackEvent(saved ? 'unsave_job' : 'save_job', { source: job.source });
        }}
      >
        <Icon size={18} aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />
        {variant === 'labelled' && <span>{saved ? 'Saved' : 'Save'}</span>}
      </button>
      {error && (
        <div className={variant === 'icon' ? styles.popover : styles.inlineError}>
          <FieldError>{error}</FieldError>
        </div>
      )}
    </div>
  );
}
