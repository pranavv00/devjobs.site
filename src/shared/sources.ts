/** Source attribution and redistribution rules also apply to older snapshots. */
export const JOB_SOURCES = [
  { name: 'WeWorkRemotely', label: 'We Work Remotely', url: 'https://weworkremotely.com' },
  { name: 'Remotive', label: 'Remotive', url: 'https://remotive.com' },
  { name: 'RemoteOK', label: 'Remote OK', url: 'https://remoteok.com' },
  { name: 'WorkingNomads', label: 'Working Nomads', url: 'https://www.workingnomads.com' },
  { name: 'Jobicy', label: 'Jobicy', url: 'https://jobicy.com' },
  { name: 'Himalayas', label: 'Himalayas', url: 'https://himalayas.app' },
  { name: 'Arbeitnow', label: 'Arbeitnow', url: 'https://www.arbeitnow.com' },
  { name: 'Arbeitnow UK', label: 'Arbeitnow UK', url: 'https://www.arbeitnow.co.uk' },
  // Employers' own job boards, read through their applicant tracking system (agent/ats.py).
  { name: 'Greenhouse', label: 'Greenhouse', url: 'https://www.greenhouse.com' },
  { name: 'Lever', label: 'Lever', url: 'https://www.lever.co' },
  { name: 'Ashby', label: 'Ashby', url: 'https://www.ashbyhq.com' },
] as const;

/**
 * Sources whose listings we show but never hand on (public API, RSS). Remotive and Himalayas ask
 * for that; the ATS APIs are meant for employers' own careers pages. Kept here as well as in each
 * record's `allow_syndication` so older snapshots and source-level docs follow the same rule.
 */
const NOT_SYNDICATED = ['remotive', 'himalayas', 'greenhouse', 'lever', 'ashby'];

export function canSyndicate(job: { source: string; allowSyndication?: boolean }): boolean {
  return (
    job.allowSyndication !== false && !NOT_SYNDICATED.includes(job.source.trim().toLowerCase())
  );
}
