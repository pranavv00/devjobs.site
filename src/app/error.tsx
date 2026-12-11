'use client';
import { useEffect } from 'react';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button, ButtonLink } from '@/components/ui/Button';
import { RunningHead } from '@/components/ui/PageHeader';
import styles from './status-page.module.css';
import local from '@/components/content/StatusPage.module.css';

/**
 * Segment error boundary. `retry` (Next 16.2+) re-fetches and re-renders the segment, which is
 * what a reader expects from "Try again"; `reset` only re-renders and is kept as a fallback.
 */
export default function ErrorPage({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest =
    error && typeof error === 'object' && 'digest' in error && typeof error.digest === 'string'
      ? error.digest
      : undefined;
  return (
    <div className={`container ${styles.page}`}>
      <RunningHead label="Error" meta="Something went wrong" />
      <EmptyState
        level={1}
        role="alert"
        icon={<TriangleAlert size={20} />}
        title="This page didn’t load"
        actions={
          <>
            <Button variant="primary" onClick={() => (retry ?? reset)?.()}>
              <RotateCw size={16} aria-hidden="true" />
              Try again
            </Button>
            <ButtonLink href="/jobs" variant="secondary">
              Browse jobs
            </ButtonLink>
          </>
        }
        aside={
          <p className={local.small}>
            Your saved jobs and skills are stored in this browser and are unaffected. If this keeps
            happening, report it from the link in the footer
            {digest ? (
              <>
                {' '}
                and quote reference <code>{digest}</code>
              </>
            ) : null}
            .
          </p>
        }
      >
        Something failed on our side while preparing it. Trying again usually works.
      </EmptyState>
    </div>
  );
}
