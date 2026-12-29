import Link from 'next/link';
import type { AnalyticsProvider } from '@/shared/site-analytics';
import { ArticleLayout } from './ArticleLayout';
import { ProseNote } from '@/components/ui/Prose';

const externalLink = { target: '_blank', rel: 'noopener noreferrer' } as const;

function UsageAnalytics({ provider }: { provider: AnalyticsProvider }) {
  if (provider === 'none') return <p>DevJobs does not currently run usage analytics.</p>;
  if (provider === 'cloudflare') {
    return (
      <p>
        Cloudflare Web Analytics counts page visits, including the page, referring site, device, and
        country. It does not use cookies. DevJobs loads it only on pages whose address contains no
        search parameters, and not on the job directory, where searches update the address. It
        reports only the page you opened, not later in-page navigation, so your search text is never
        sent. Referring addresses from DevJobs pages include only the site name. DevJobs honors the
        browser’s Do Not Track setting for these analytics. Read{' '}
        <a href="https://www.cloudflare.com/privacypolicy/" {...externalLink}>
          Cloudflare’s privacy policy
        </a>{' '}
        for more information.
      </p>
    );
  }
  return (
    <p>
      Vercel Web Analytics collects information about visits, such as the page, referring site,
      device, and country. Search parameters and URL fragments are removed from analytics events
      before sending. When engagement analytics is enabled, DevJobs also records actions such as
      searching, saving a job, and opening an application link. These events do not include your
      search text, saved skills, application materials, or the destination URL. A saved-job event
      records the action and source board, not your shortlist. DevJobs honors the browser’s Do Not
      Track setting for these analytics. Read{' '}
      <a href="https://vercel.com/docs/analytics/privacy-policy" {...externalLink}>
        Vercel’s analytics privacy documentation
      </a>{' '}
      for more information.
    </p>
  );
}

export function Privacy({ analytics = 'vercel' }: { analytics?: AnalyticsProvider }) {
  return (
    <ArticleLayout
      label="Privacy"
      title="Privacy policy"
      lede="How this version of DevJobs handles data."
      meta="Updated Dec 17, 2026"
    >
      <h2>Saved jobs and skills</h2>
      <p>
        Saved jobs, application statuses, skills, the country you last picked in the job search, and
        a light or dark theme if you chose one are stored in your browser’s local storage. The
        country is only offered back to you as a shortcut; picking “Any country” forgets it. The
        site does not send that data to a DevJobs account or database. It is not synced between
        devices. You can remove individual jobs and skills in the interface or clear this site’s
        data in your browser settings. Export a CSV first if you want a backup.
      </p>
      <h2>Requests and hosting</h2>
      <p>
        Like other websites, opening DevJobs sends requests to its hosting provider. Those requests
        can include an IP address, browser information, and the page address. Search filters are
        included in the URL so they can be shared; avoid putting private information into searches
        or shared links. DevJobs does not load advertising scripts.
      </p>
      <h2>Usage analytics</h2>
      <UsageAnalytics provider={analytics} />
      <h2>External websites</h2>
      <p>
        Job applications take place on external job boards or employer websites. Their privacy
        policies apply when you visit them. DevJobs does not collect your CV or application
        materials.
      </p>
      <h2>Questions</h2>
      <p>
        For site-related questions, use the{' '}
        <a
          href="https://github.com/pranavv00/devjobs.site/issues"
          target="_blank"
          rel="noopener noreferrer"
        >
          project’s issue tracker
        </a>
        . Do not post personal application information in a public issue.
      </p>
      <ProseNote>Last updated: November 1, 2026</ProseNote>
    </ArticleLayout>
  );
}
export function Terms() {
  return (
    <ArticleLayout
      label="Terms"
      title="Terms of service"
      lede="DevJobs helps you discover jobs and organize your own applications. By using the site, you agree to use it responsibly and to respect the original job sources."
      meta="Updated Oct 21, 2026"
    >
      <h2>Listings and applications</h2>
      <p>
        Job information comes from third-party sources. Openings, salaries, location requirements,
        and descriptions may change or become unavailable. Confirm the details on the original
        listing before applying. DevJobs is not the employer and does not process applications or
        guarantee an interview, offer, or hiring outcome.
      </p>
      <h2>Your saved data</h2>
      <p>
        The tracker uses browser storage and is provided without a synchronization or backup
        service. Export your saved jobs if you need a durable copy. Browser settings, device
        changes, or clearing site data can remove saved information.
      </p>
      <h2>Responsible use</h2>
      <p>
        Do not misuse the service, interfere with its operation, or use it to distribute harmful
        content. Source listings remain subject to their owners’ terms. The site links to those
        sources to support attribution and applications.
      </p>
      <h2>Availability and changes</h2>
      <p>
        The service is provided as available. Features and listings may change, and access may be
        interrupted. Material changes to these terms will be reflected on this page.
      </p>
      <h2>Privacy and questions</h2>
      <p>
        Read the <Link href="/privacy">privacy policy</Link> for details about browser storage and
        external links. Site feedback can be shared through the{' '}
        <a
          href="https://github.com/pranavv00/devjobs.site/issues"
          target="_blank"
          rel="noopener noreferrer"
        >
          project’s issue tracker
        </a>
        .
      </p>
      <ProseNote>Last updated: October 21, 2026</ProseNote>
    </ArticleLayout>
  );
}
