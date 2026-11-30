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
    document.addEventListener('submit', onSubmit);
    return () => document.removeEventListener('submit', onSubmit);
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
