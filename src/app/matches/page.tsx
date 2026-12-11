import { pageMetadata } from '@/lib/metadata';
import Matches from '@/components/matches/Matches';
export const metadata = pageMetadata({
  title: 'Jobs for your skills',
  description:
    'Find remote jobs that mention your skills. Keyword matching is local to your browser.',
  path: '/matches',
  noindex: true,
});
export default function MatchesPage() {
  return <Matches jobsUrl="/matches/jobs.json" />;
}
