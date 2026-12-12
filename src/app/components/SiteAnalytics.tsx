'use client';
import { Analytics } from '@vercel/analytics/next';
import { useEffect } from 'react';
import { trackEvent } from '@/shared/analytics';
import {
  CLOUDFLARE_ANALYTICS_TOKEN,
  CLOUDFLARE_BEACON_URL,
  canLoadCloudflareBeacon,
  type AnalyticsProvider,
} from '@/shared/site-analytics';

export default function SiteAnalytics({ provider }: { provider: AnalyticsProvider }) {
  useEffect(() => {
    function onSubmit(event: SubmitEvent) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || form.dataset.trackSearch !== 'home') return;
      trackEvent('search_jobs', {
        has_query: Boolean(new FormData(form).get('q')),
        has_location: false,
        salary: false,
      });
    }
    // Job rows and apply buttons are Server Components; they mark links with data attributes
    // instead of shipping a click handler per link.
    function onClick(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>(
        'a[data-track-view], a[data-track-apply]',
      );
      if (!link) return;
      if (link.dataset.trackApply) trackEvent('apply_click', { source: link.dataset.trackApply });
      else if (link.dataset.trackView) trackEvent('view_job', { source: link.dataset.trackView });
    }
    document.addEventListener('submit', onSubmit);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('submit', onSubmit);
      document.removeEventListener('click', onClick);
    };
  }, []);
  useEffect(() => {
    if (provider !== 'cloudflare' || !canLoadCloudflareBeacon(location, navigator.doNotTrack)) {
      return;
    }
    if (document.querySelector(`script[src="${CLOUDFLARE_BEACON_URL}"]`)) return;
    const script = document.createElement('script');
    script.defer = true;
    script.src = CLOUDFLARE_BEACON_URL;
    // spa: false stops it from following client-side navigation to URLs with search parameters.
    script.dataset.cfBeacon = JSON.stringify({ token: CLOUDFLARE_ANALYTICS_TOKEN, spa: false });
    document.body.append(script);
  }, [provider]);
  if (provider !== 'vercel') return null;
  return (
    <Analytics
      beforeSend={(event) => {
        if (navigator.doNotTrack === '1') return null;
        const url = new URL(event.url);
        url.search = '';
        url.hash = '';
        return { ...event, url: url.toString() };
      }}
    />
  );
}
