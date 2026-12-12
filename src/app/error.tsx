'use client';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button, ButtonLink } from '@/components/ui/Button';
import { RunningHead } from '@/components/ui/PageHeader';
import styles from './status-page.module.css';

export default function ErrorPage({ reset }: { reset: () => void }) {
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
            <Button variant="primary" onClick={reset}>
              <RotateCw size={16} aria-hidden="true" />
              Try again
            </Button>
            <ButtonLink href="/jobs" variant="secondary">
              Browse jobs
            </ButtonLink>
          </>
        }
      >
        Something failed on our side while preparing it. Trying again usually works; your saved jobs
        are unaffected.
      </EmptyState>
    </div>
  );
}
