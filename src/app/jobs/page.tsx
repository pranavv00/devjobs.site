import { JobsDirectoryPage, jobsMetadata } from './directory';

// The unfiltered directory is prerendered and refreshed hourly like the other listing pages, so
// a visit (or the header's "Jobs" link prefetching it on every page) is a cache hit instead of a
// full render on the Worker. Filtered views are rewritten to ./search (next.config.mjs).
export const revalidate = 3600;

export const metadata = jobsMetadata({ noindex: false });

export default function JobsPage() {
  return <JobsDirectoryPage values={{}} />;
}
