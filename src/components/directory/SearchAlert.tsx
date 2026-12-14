'use client';

import { useState } from 'react';
import { Rss } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import styles from './SearchAlert.module.css';

export function SearchAlert({ path }: { path: string }) {
  const [message, setMessage] = useState('');
  return (
    <details className={styles.alert}>
      <summary>
        <Rss size={15} aria-hidden="true" /> Get job alerts via RSS
      </summary>
      <p>
        Paste this link into your RSS reader for the 25 newest matching engineering jobs. Your
        reader will see your filters. Some boards don’t allow sharing.
      </p>
      <div className={styles.actions}>
        <a href={path}>Open RSS feed</a>
        <Button
          size="sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
              setMessage('Feed link copied.');
            } catch {
              setMessage('Copy the Open RSS feed link manually.');
            }
          }}
        >
          Copy feed link
        </Button>
        <span role="status">{message}</span>
      </div>
    </details>
  );
}
