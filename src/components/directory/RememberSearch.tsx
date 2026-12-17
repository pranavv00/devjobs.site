'use client';
import { useRememberJobsSearch } from '@/shared/last-search';

/** Renders nothing. Lets a job opened from these results link back to them (shared/last-search). */
export function RememberSearch({ path }: { path: string }) {
  useRememberJobsSearch(path);
  return null;
}
