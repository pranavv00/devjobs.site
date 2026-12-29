import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { hasOutlierAnnualUsd, type Job, type JobSummary } from '@/shared/jobs';
import { Breadcrumbs } from '@/components/ui/PageHeader';
import { Notice } from '@/components/ui/Notice';
import { Badge, Chip } from '@/components/ui/Badge';
import { buttonClass } from '@/components/ui/Button';
import { CompanyLogo } from './CompanyLogo';
import { SaveToggle } from './SaveToggle';
import { JobDescription } from './JobDescription';
import { MatchScore } from './MatchScore';
import { CompactJobList } from './CompactJobList';
import { BackToResults, JobsCrumb } from './BackToResults';
import { eligibilityView } from './eligibility';
import {
  listingHistory,
  absoluteDate,
  dateLabel,
  employmentLabel,
  experienceLabel,
  formatCount,
  isValidDate,
  listSummary,
  relativeAgeLong,
  sourceLabel,
  visibleTags,
} from './format';
import styles from './JobDetail.module.css';

export interface HubLink {
  href: string;
  label: string;
  count?: number;
}

export interface JobDetailProps {
  job: Job;
  summary: JobSummary;
  now: number;
  /** Landing pages for this job's skills, role and place. */
  hubLinks?: HubLink[];
  /** The company's page on this site. */
  companyHref?: string;
  /** ISO date the listing was last seen at its source. Falls back to the feed's last-seen date. */
  lastConfirmedOpen?: string;
  /** Logo we hold for this company from another listing, used when this one has none. */
  companyLogo?: string;
  /** Live primary listings for this company (including this one), when known. */
  companyJobCount?: number;
  /** Similar live roles (rows with logos already resolved). */
  related?: JobSummary[];
  /** When this page is a second copy of an opening: the copy shown in listings. */
  primary?: { href: string; source: string };
}

function Fact({
  label,
  children,
  wide,
  className,
}: {
  label: string;
  children: React.ReactNode;
  wide?: boolean;
  className?: string;
}) {
  return (
    <div className={[styles.fact, wide && styles.factWide, className].filter(Boolean).join(' ')}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A long list in words, collapsed after a few names with a native disclosure for the rest. */
function PlaceList({ items, noun }: { items: string[]; noun: string }) {
  if (items.length <= 6) return <>{listSummary(items, items.length)}</>;
  return (
    <details className={styles.more}>
      <summary>
        {listSummary(items, 3)}
        <span className={styles.moreAction}>
          Show all {formatCount(items.length)} {noun}
        </span>
      </summary>
      <p className={styles.fullList}>{items.join(', ')}</p>
    </details>
  );
}

/**
 * The job page body. Grid areas: head / eligibility+description / apply / aside. The facts strip
 * answers the five questions at a glance; the aside holds what the strip does not: the apply
 * panel, provenance (source, exact dates, other boards), the company and where to go next. On
 * small screens the apply bar sticks to the bottom of the viewport while the listing is on screen.
 */
export function JobDetail({
  job,
  summary,
  now,
  hubLinks,
  companyHref,
  lastConfirmedOpen,
  companyLogo,
  companyJobCount,
  related = [],
  primary,
}: JobDetailProps) {
  const source = sourceLabel(job.source);
  const applyHref = job.archived ? job.url : job.applyUrl || job.url;
  const kind = dateLabel(job);
  const employment = employmentLabel(job.sourceEmploymentType || job.employmentType);
  const experience = job.experienceLevel || experienceLabel(job.experience);
  const place = eligibilityView(job);
  const { shown, hidden } = visibleTags(job.tags, 8);
  const logo = job.companyLogo || companyLogo;
  const confirmed = [lastConfirmedOpen, job.lastSeenAt].find(isValidDate);
  const history = listingHistory(job);
  const also = (job.alsoListedOn ?? []).filter((name) => name !== job.source).map(sourceLabel);
  const lang = job.lang || undefined;
  const companyName = companyHref ? (
    <Link href={companyHref} prefetch={false} className={styles.companyLink}>
      {job.company}
    </Link>
  ) : (
    job.company
  );

  return (
    <article className={styles.detail} data-job-detail="" data-archived={job.archived || undefined}>
      <div className={styles.head}>
        <Breadcrumbs
          items={[
            { name: 'Home', href: '/' },
            // Returns to the /jobs results this job was opened from (plain /jobs otherwise, and
            // without JS). The JSON-LD breadcrumb in the page stays /jobs.
            { name: 'Jobs', href: '/jobs', link: <JobsCrumb id={summary.id} /> },
            { name: job.title },
          ]}
        />
        {job.archived && (
          <div className={styles.notice}>
            <Notice
              tone="caution"
              title="This listing has closed"
              role="status"
              data-archived-notice=""
            >
              <p>
                It is older than our 30-day window or past the source’s expiry date, so it may no
                longer accept applications. The original listing may still say more.{' '}
                <Link href="/jobs" prefetch={false}>
                  Browse open jobs
                </Link>
                .
              </p>
            </Notice>
          </div>
        )}
        {primary && !job.archived && (
          <div className={styles.notice}>
            <Notice
              tone="info"
              title={`Also listed on ${sourceLabel(primary.source)}`}
              data-duplicate-notice=""
            >
              <p>
                The same opening appears on more than one job board. Listings show one copy;{' '}
                <Link href={primary.href} prefetch={false}>
                  see the {sourceLabel(primary.source)} copy
                </Link>
                . This page is the copy from {source}.
              </p>
            </Notice>
          </div>
        )}
        <header className={styles.header}>
          <div className={styles.identity}>
            <CompanyLogo src={logo} company={job.company} size={48} />
            <p className={styles.company}>{companyName}</p>
          </div>
          <h1 className={styles.title} lang={lang}>
            {job.title}
          </h1>
          <div className={styles.factsWrap}>
            <dl className={styles.facts} data-key-facts="">
              <Fact label="Work from" wide>
                <span className={place.unknown ? styles.quiet : undefined}>{place.summary}</span>
              </Fact>
              <Fact label="Salary" className={job.salary ? styles.factSalary : undefined}>
                {job.salaryDetails && hasOutlierAnnualUsd(job.salaryDetails) ? (
                  <span>Check with employer. The reported range looks unusual.</span>
                ) : job.salary ? (
                  <span className={styles.mono}>{job.salary}</span>
                ) : (
                  <span className={styles.quiet}>Not disclosed</span>
                )}
              </Fact>
              {employment && <Fact label="Type">{employment}</Fact>}
              {experience && <Fact label="Seniority">{experience}</Fact>}
              <Fact label={kind}>
                {isValidDate(job.posted_at) ? (
                  <time
                    dateTime={job.posted_at}
                    title={absoluteDate(job.posted_at)}
                    className={styles.nowrap}
                  >
                    {relativeAgeLong(job.posted_at, now)}
                  </time>
                ) : (
                  <span className={styles.quiet}>Not provided</span>
                )}
              </Fact>
            </dl>
          </div>
          {/* Always rendered: the match badge appears after hydration even on listings with no
              tags (most of them). An empty row is hidden by .tags:empty. */}
          <div className={styles.tags}>
            {job.archived && <Badge tone="caution">Closed</Badge>}
            <MatchScore job={summary} detailed />
            {shown.map((tag) => (
              <Chip key={tag}>{tag}</Chip>
            ))}
            {hidden > 0 && (
              <Chip more>
                +{hidden}
                <span className="sr-only"> more {hidden === 1 ? 'tag' : 'tags'}</span>
              </Chip>
            )}
          </div>
        </header>
      </div>

      <div className={styles.apply} data-apply-panel="">
        <a
          className={buttonClass(
            { variant: job.archived ? 'secondary' : 'primary', size: 'lg' },
            styles.applyButton,
          )}
          href={applyHref}
          target="_blank"
          rel="noopener noreferrer"
          data-apply=""
          {...(job.archived ? {} : { 'data-track-apply': job.source })}
        >
          <span className={styles.applyLabel}>
            {job.archived ? 'Check the original listing' : `Apply on ${source}`}
          </span>
          <ArrowUpRight size={18} aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        <SaveToggle job={summary} variant="labelled" />
        <p className={styles.applyNote}>
          Opens {source} in a new tab. DevJobs does not handle applications.
        </p>
      </div>

      <div className={styles.main}>
        {confirmed && !job.archived && now - Date.parse(confirmed) >= 7 * 86_400_000 && (
          <div className={styles.notice}>
            <Notice compact>
              Last confirmed on <time dateTime={confirmed}>{absoluteDate(confirmed)}</time>. Check
              that the role is still open before preparing your application.
            </Notice>
          </div>
        )}
        <section
          className={styles.eligibility}
          aria-labelledby="eligibility-heading"
          data-eligibility=""
        >
          <h2 id="eligibility-heading" className={styles.blockTitle}>
            Where you can work from
          </h2>
          <dl className={styles.rows}>
            {place.worldwide && (
              <div>
                <dt>Countries</dt>
                <dd>Open worldwide, as the listing states</dd>
              </div>
            )}
            {place.countries.length > 0 && (
              <div>
                <dt>
                  {place.countries.length === 1
                    ? 'Country'
                    : `Countries (${place.countries.length}${place.capped ? '+' : ''})`}
                </dt>
                <dd>
                  <PlaceList items={place.countries} noun="countries" />
                  {place.capped && (
                    <p className={styles.rowNote}>
                      The source’s list stops at {place.countries.length}; the listing may name
                      more.
                    </p>
                  )}
                </dd>
              </div>
            )}
            {place.regions.length > 0 && (
              <div>
                <dt>{place.regions.length === 1 ? 'Region' : 'Regions'}</dt>
                <dd>{listSummary(place.regions, place.regions.length)}</dd>
              </div>
            )}
            {place.timezones.length > 0 && (
              <div>
                <dt>Time zones</dt>
                <dd className={styles.mono}>{place.timezones.join(', ')}</dd>
              </div>
            )}
            {/*
              Set at build time from the listing's own words (shared/visa.ts), the same fields the
              visa=1 and relocation=1 filters read. The quote lets people check the listing instead
              of trusting a label. Silence shows nothing: it is never a "no".
            */}
            {job.visa && (
              <div data-visa={job.visa}>
                <dt>Visa</dt>
                <dd>
                  {job.visa === 'offered'
                    ? 'The listing says it sponsors visas'
                    : 'The listing says it can’t sponsor visas'}
                  {job.visaQuote && (
                    <p className={styles.rowNote}>
                      <q>{job.visaQuote}</q>
                    </p>
                  )}
                </dd>
              </div>
            )}
            {job.relocation && (
              <div data-relocation="">
                <dt>Relocation</dt>
                <dd>The listing offers relocation help</dd>
              </div>
            )}
            {!place.asWrittenRedundant && (
              <div>
                <dt>As written</dt>
                <dd>
                  {place.asWritten ? (
                    place.asWritten.length > 160 ? (
                      <details className={styles.more}>
                        <summary>
                          {place.asWritten.slice(0, 120).trimEnd()}…
                          <span className={styles.moreAction}>Show full text</span>
                        </summary>
                        <p className={styles.fullList}>{place.asWritten}</p>
                      </details>
                    ) : (
                      <q className={styles.asWritten}>{place.asWritten}</q>
                    )
                  ) : (
                    <span className={styles.quiet}>The source gave no location</span>
                  )}
                </dd>
              </div>
            )}
          </dl>
          <p className={styles.blockNote}>
            {place.unknown
              ? 'The listing names no country or region, and we do not guess one (a city or “Remote” alone is not treated as worldwide). '
              : ''}
            Confirm work authorisation and time-zone requirements on the original listing.
          </p>
        </section>

        <section className={styles.description} aria-labelledby="description-heading">
          <h2 id="description-heading" className={styles.sectionTitle}>
            About the role
          </h2>
          <div lang={lang} className={styles.descriptionBody}>
            <JobDescription text={job.description} />
          </div>
          <p className={styles.attribution}>
            Description supplied by{' '}
            <a href={job.url} target="_blank" rel="noopener noreferrer">
              {source}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            , shown as received.
          </p>
        </section>
      </div>

      <aside className={styles.aside} aria-label="About this listing">
        <section className={styles.block} aria-labelledby="listing-heading">
          <h2 id="listing-heading" className={styles.blockTitle}>
            About this listing
          </h2>
          <dl className={styles.rows}>
            <div>
              <dt>Source</dt>
              <dd>
                <a href={job.url} target="_blank" rel="noopener noreferrer">
                  {source}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </dd>
            </div>
            <div>
              <dt>{kind === 'Updated' ? 'Updated at source' : 'Posted'}</dt>
              <dd className={styles.mono}>
                {isValidDate(job.posted_at) ? (
                  <time dateTime={job.posted_at}>{absoluteDate(job.posted_at)}</time>
                ) : (
                  <span className={styles.quiet}>Not provided</span>
                )}
              </dd>
            </div>
            {history && (
              <div
                data-first-seen={
                  !history.redated ? '' : job.dateKind === 'updated' ? 'updated' : 'redated'
                }
              >
                <dt>First seen on DevJobs</dt>
                <dd>
                  <time className={styles.mono} dateTime={history.firstSeen}>
                    {absoluteDate(history.firstSeen)}
                  </time>
                  {history.redated && (
                    <p className={styles.rowNote}>
                      {/* Some sources only give a last-update date, which moves on any edit. */}
                      {job.dateKind === 'updated'
                        ? 'The date above is the source’s last update. The role has been listed since at least this day.'
                        : 'The source’s date is newer. This role was listed earlier and re-dated, so it has been open longer than its date suggests.'}
                    </p>
                  )}
                </dd>
              </div>
            )}
            {confirmed && !job.archived && (
              <div>
                <dt>
                  {lastConfirmedOpen && isValidDate(lastConfirmedOpen)
                    ? 'Last confirmed open'
                    : 'Last seen in source feed'}
                </dt>
                <dd className={styles.mono}>
                  <time dateTime={confirmed} title={absoluteDate(confirmed)}>
                    {relativeAgeLong(confirmed, now)}
                  </time>
                </dd>
              </div>
            )}
            {job.validThrough && isValidDate(job.validThrough) && (
              <div>
                <dt>
                  {Date.parse(job.validThrough) <= now
                    ? 'Source listing expired'
                    : 'Source listing expires'}
                </dt>
                <dd className={styles.mono}>
                  <time dateTime={job.validThrough}>{absoluteDate(job.validThrough)}</time>
                </dd>
              </div>
            )}
            {also.length > 0 && (
              <div data-also-listed="">
                <dt>Also listed on</dt>
                <dd>{listSummary(also, also.length)}</dd>
              </div>
            )}
          </dl>
        </section>

        <section className={styles.block} aria-labelledby="company-heading">
          <h2 id="company-heading" className={styles.blockTitle}>
            Company
          </h2>
          <div className={styles.companyCard}>
            <CompanyLogo src={logo} company={job.company} size={40} />
            <div className={styles.companyText}>
              <p className={styles.companyName}>{companyName}</p>
              {companyJobCount !== undefined && companyJobCount > 0 && (
                <p className={styles.companyMeta}>
                  {formatCount(companyJobCount)} open{' '}
                  {companyJobCount === 1 ? 'listing' : 'listings'} in the index
                </p>
              )}
            </div>
          </div>
          <ul role="list" className={styles.links}>
            {companyHref ? (
              <li>
                <Link href={companyHref} prefetch={false}>
                  All jobs at {job.company}
                </Link>
              </li>
            ) : (
              companyJobCount !== undefined &&
              companyJobCount > 1 && (
                <li>
                  <Link href={`/jobs?q=${encodeURIComponent(job.company)}`} prefetch={false}>
                    Search listings for {job.company}
                  </Link>
                </li>
              )
            )}
            {job.companyUrl && (
              <li>
                <a href={job.companyUrl} target="_blank" rel="noopener noreferrer">
                  Company website
                  <ArrowUpRight size={14} aria-hidden="true" />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </li>
            )}
          </ul>
        </section>

        {hubLinks && hubLinks.length > 0 && (
          <section className={styles.block} aria-labelledby="explore-heading" data-hub-links="">
            <h2 id="explore-heading" className={styles.blockTitle}>
              Explore
            </h2>
            <ul role="list" className={styles.hubs}>
              {hubLinks.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} prefetch={false} className={styles.hub}>
                    <span>{link.label}</span>
                    {link.count !== undefined && (
                      <span className={styles.hubCount}>
                        {formatCount(link.count)}
                        <span className="sr-only"> jobs</span>
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className={styles.block} aria-labelledby="related-heading" id="related-jobs">
          <h2 id="related-heading" className={styles.blockTitle}>
            Similar roles
          </h2>
          {related.length ? (
            <CompactJobList jobs={related} />
          ) : (
            <p className={styles.blockNote}>No close matches right now.</p>
          )}
          <p className={styles.blockMore}>
            <BackToResults id={summary.id} />
            <Link href="/jobs" prefetch={false}>
              Browse all jobs
            </Link>
          </p>
        </section>
      </aside>
    </article>
  );
}
