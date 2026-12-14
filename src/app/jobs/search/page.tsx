import { JobsDirectoryPage, jobsMetadata } from '../directory';

// Filtered, sorted and paged directory views. Reached through the rewrite of /jobs?… in
// next.config.mjs (`jobsSearchRewrites`); the browser URL stays /jobs?…. Every such view is
// noindex (canonical /jobs), as is this path opened directly.
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export const metadata = jobsMetadata({ noindex: true });

export default async function JobsSearchPage({ searchParams }: Props) {
  return <JobsDirectoryPage values={await searchParams} />;
}
