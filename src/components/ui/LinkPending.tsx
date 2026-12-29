'use client';
import { useLinkStatus } from 'next/link';
import styles from './LinkPending.module.css';

/**
 * A thin progress bar along the bottom of the item whose link was just clicked, shown while the
 * next page loads.
 *
 * Why: job links use `prefetch={false}` (prefetching every row cost too much Worker CPU on the
 * Cloudflare Free plan), so a click waits for the server with no sign it registered. Next's docs
 * point to `useLinkStatus` for exactly this case; a `loading.tsx` fallback would not help, because
 * it only shows instantly when it has been prefetched.
 *
 * Use: render inside a `<Link>`. The bar is absolutely positioned, so the nearest positioned
 * ancestor (the row) must have `position: relative`. It is always rendered and only animates, so
 * it never shifts layout. It waits 120ms before showing, so fast navigations don't flash. Without
 * JavaScript it stays invisible and the browser's own loading indicator applies.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return (
    <span aria-hidden="true" className={styles.bar} data-link-pending={pending ? '' : undefined} />
  );
}
