import { pageMetadata } from '@/lib/metadata';
import { Privacy } from '@/components/content/Legal';
import { analyticsProvider } from '@/shared/site-analytics';
export const metadata = pageMetadata({
  title: 'Privacy policy',
  description: 'How DevJobs handles browser storage, saved jobs, skills, and external websites.',
  path: '/privacy',
});
export default function PrivacyPage() {
  return <Privacy analytics={analyticsProvider()} />;
}
