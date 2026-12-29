import { generateJobSlug, hasOutlierAnnualUsd, type Job, type JobSummary } from './jobs';
import { closesAt } from './closed-jobs';
import { isIndexableJob, isIndexableJobPage } from './indexability';
import { countryByCode } from './locations';
import { canSyndicate } from './sources';

export const SITE_URL = 'https://www.devjobs.site';
export const SITE_NAME = 'DevJobs';
/** The brand line, used for Open Graph copy and the Organization description. */
export const BRAND_LINE = 'Remote developer jobs, with the facts up front.';
export const SITE_DESCRIPTION =
  'Find remote developer jobs, compare published salaries, and track your applications. Browse roles from established job boards with no account required.';
export const absoluteUrl = (path = '/') => new URL(path, SITE_URL).href;
export const serializeJsonLd = (data: unknown) =>
  JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
export const escapeXml = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(
      /[<>&"']/g,
      (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]!,
    );

/**
 * Site-wide entities, emitted once by the root layout. Real values only: no invented `sameAs`
 * profiles and no SearchAction (Google retired the sitelinks search box).
 */
export const organizationSchema = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${SITE_URL}/#organization`,
  name: SITE_NAME,
  url: `${SITE_URL}/`,
  logo: {
    '@type': 'ImageObject',
    url: absoluteUrl('/icon-512.png'),
    width: 512,
    height: 512,
  },
  description: BRAND_LINE,
};
export const siteSchema = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${SITE_URL}/#website`,
  name: SITE_NAME,
  url: `${SITE_URL}/`,
  description: SITE_DESCRIPTION,
  inLanguage: 'en',
  publisher: { '@id': `${SITE_URL}/#organization` },
};
export function breadcrumbSchema(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

/** Units Google accepts for `baseSalary.value.unitText`. */
const SALARY_UNITS = new Set(['HOUR', 'DAY', 'WEEK', 'MONTH', 'YEAR']);
const EMPLOYMENT_TYPES = new Set([
  'FULL_TIME',
  'PART_TIME',
  'CONTRACTOR',
  'TEMPORARY',
  'INTERN',
  'VOLUNTEER',
  'PER_DIEM',
  'OTHER',
]);

/**
 * ISO-2 countries a remote applicant may be in, or [] when that is not known as named countries.
 *
 * - Countries the source supplied as structured data (`applicantCountries`) are authoritative.
 * - Countries parsed from the listing's own location text (`geo: 'parsed' | 'mixed'`) count only
 *   when the text names no region and is not "worldwide". "EMEA, LATAM, Canada, USA" parses to
 *   [CA, US]; publishing only those two would understate who may apply, so such listings get no
 *   JobPosting at all rather than a wrong one. Regions are never expanded into countries.
 */
export function eligibleCountries(
  job: Pick<Job, 'applicantCountries' | 'countries' | 'regions' | 'worldwide' | 'geo'>,
): string[] {
  const source = job.applicantCountries.filter((code) => countryByCode(code));
  if (job.geo === 'parsed' || job.geo === 'mixed') {
    if (job.regions?.length || job.worldwide) return source.length ? source : [];
    return [...new Set([...source, ...(job.countries ?? [])])].filter((code) =>
      countryByCode(code),
    );
  }
  return [...new Set(source)];
}

/** Structured pay as Google documents it, or undefined when currency, unit or amount is missing. */
function baseSalary(job: Job) {
  const pay = job.salaryDetails;
  if (!pay || !/^[A-Z]{3}$/.test(pay.currency) || !SALARY_UNITS.has(pay.period)) return undefined;
  const { min, max } = pay;
  if (!min && !max) return undefined;
  if (hasOutlierAnnualUsd(pay)) return undefined;
  return {
    '@type': 'MonetaryAmount',
    currency: pay.currency,
    value: {
      '@type': 'QuantitativeValue',
      unitText: pay.period,
      ...(min && max && min === max
        ? { value: min }
        : { ...(min ? { minValue: min } : {}), ...(max ? { maxValue: max } : {}) }),
    },
  };
}

/**
 * schema.org JobPosting for Google's job search experience, or null when a required fact is
 * unknown. Every value is what the source supplied; nothing is guessed:
 * - only indexable listings (isIndexableJob) from sources that allow redistribution;
 * - `datePosted` only from a real publication date (never an update date);
 * - remote eligibility only as named countries (see eligibleCountries);
 * - `baseSalary` only from structured pay with currency and a Google-supported unit;
 * - `employmentType` only when the source states it;
 * - `validThrough` is when this page closes (closed-jobs.ts#closesAt), not a guess.
 */
export function jobSchema(job: Job) {
  const countries = eligibleCountries(job);
  if (
    !canSyndicate(job) ||
    !isIndexableJob(job) ||
    job.dateKind === 'updated' ||
    !job.posted_at ||
    Number.isNaN(Date.parse(job.posted_at)) ||
    !job.title.trim() ||
    !job.company.trim() ||
    !job.description.trim() ||
    !countries.length
  )
    return null;
  const salary = baseSalary(job);
  // Google asks for an expiry date so it can drop the job when it stops taking applicants. Few
  // sources send one, so use the moment this listing closes on its own: the source's date or the
  // age limit (MAX_JOB_AGE_DAYS), whichever is first. The page itself switches to the closed page
  // (no JobPosting, ClosedJob.tsx) at the next catalog refresh after that (catalog.ts#catalogNow),
  // so for a few hours an open page can carry a validThrough just past. Google reads that as
  // expired, which is the right answer; the CI audit pins its clock to the catalog's and passes.
  const closes = closesAt(job);
  const validThrough = closes === undefined ? undefined : new Date(closes).toISOString();
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: job.description
      .split(/\n+/)
      .filter((p) => p.trim())
      .map((p) => `<p>${escapeXml(p)}</p>`)
      .join(''),
    datePosted: job.posted_at,
    ...(validThrough ? { validThrough } : {}),
    url: absoluteUrl(`/jobs/${job.slug}`),
    identifier: { '@type': 'PropertyValue', name: job.source, value: job.id },
    directApply: false,
    hiringOrganization: {
      '@type': 'Organization',
      name: job.company,
      ...(job.companyLogo?.startsWith('https://') ? { logo: job.companyLogo } : {}),
    },
    jobLocationType: 'TELECOMMUTE',
    applicantLocationRequirements: countries.map((code) => ({
      '@type': 'Country',
      name: countryByCode(code)!.name,
    })),
    ...(job.sourceEmploymentType && EMPLOYMENT_TYPES.has(job.sourceEmploymentType)
      ? { employmentType: job.sourceEmploymentType }
      : {}),
    ...(salary ? { baseSalary: salary } : {}),
  };
}

const PERIOD_SUFFIX: Record<string, string> = {
  HOUR: '/hr',
  DAY: '/day',
  WEEK: '/wk',
  FORTNIGHT: '/2wk',
  MONTH: '/mo',
  YEAR: '/yr',
};
const compactAmount = (value: number) =>
  value >= 1_000_000
    ? `${Math.round(value / 100_000) / 10}M`
    : value >= 1000
      ? `${Math.round(value / 100) / 10}k`
      : String(Math.round(value * 100) / 100);

/** "USD 108k–154.3k/yr" from structured pay; short source text otherwise; '' when unknown. */
export function shortSalary(job: Pick<Job, 'salary' | 'salaryDetails'>): string {
  const pay = job.salaryDetails;
  if (pay && hasOutlierAnnualUsd(pay)) return '';
  if (pay && (pay.min || pay.max)) {
    const low = pay.min ? compactAmount(pay.min) : '';
    const high = pay.max ? compactAmount(pay.max) : '';
    const amount = low && high && low !== high ? `${low}–${high}` : low || high;
    return `${pay.currency} ${amount}${PERIOD_SUFFIX[pay.period] ?? ''}`;
  }
  const text = job.salary.replace(/\s+/g, ' ').trim();
  return text.length <= 24 ? text : '';
}

/** Eligibility label for titles: "United States", "Worldwide", "Europe"; '' when unknown. */
export function eligibilityLabel(
  job: Pick<JobSummary, 'location' | 'locationLabel' | 'worldwide' | 'countries'>,
): string {
  if (job.worldwide) return 'Worldwide';
  const label = (job.locationLabel || job.location).replace(/\s+/g, ' ').trim();
  if (!label || /^remote\b/i.test(label) || /not specified|check location/i.test(label)) return '';
  return label;
}

export const TITLE_TARGET = 60;
const TITLE_LIMIT = 70;

export function jobPageTitle(
  job: Pick<
    Job,
    | 'title'
    | 'company'
    | 'salary'
    | 'salaryDetails'
    | 'location'
    | 'locationLabel'
    | 'worldwide'
    | 'countries'
  >,
  qualifier = '',
): string {
  const suffix = qualifier ? ` · ${qualifier}` : '';
  const budget = TITLE_LIMIT - suffix.length - ' at '.length;
  const company = clampText(job.company, Math.max(18, budget - Math.max(24, job.title.length)));
  const head = `${clampText(job.title, budget - company.length)} at ${company}`;
  if (suffix) return head + suffix;
  const place = eligibilityLabel(job);
  const salary = shortSalary(job);
  const candidates = [
    [head, place ? `Remote (${place})` : 'Remote', salary],
    [head, place ? `Remote (${place})` : 'Remote'],
    [head, 'Remote'],
    [head],
  ].map((parts) => parts.filter(Boolean).join(' · '));
  return candidates.find((title) => title.length <= TITLE_TARGET) ?? head;
}

const EMPLOYMENT_LABELS: Record<string, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  CONTRACTOR: 'Contract',
  TEMPORARY: 'Temporary',
  INTERN: 'Internship',
  VOLUNTEER: 'Volunteer',
};
export const DESCRIPTION_TARGET = 160;
/** Cut at a word boundary and mark the cut. */
export function clampText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '');
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}
/** "{Title} at {Company} · Remote (United States) · Full-time · USD 120k–150k/yr. {excerpt}" */
export function jobPageDescription(
  job: Pick<
    Job,
    | 'title'
    | 'company'
    | 'salary'
    | 'salaryDetails'
    | 'location'
    | 'locationLabel'
    | 'worldwide'
    | 'countries'
    | 'employmentType'
  >,
  excerpt: string,
  qualifier = '',
): string {
  const place = eligibilityLabel(job);
  // Role and company lead: employers reuse one boilerplate opening across all their listings,
  // so without them descriptions of different roles at one company would be identical.
  const facts = [
    qualifier ? jobPageTitle(job, qualifier) : `${job.title} at ${job.company}`,
    place ? `Remote (${place})` : 'Remote',
    EMPLOYMENT_LABELS[job.employmentType] ?? '',
    shortSalary(job),
  ].filter(Boolean);
  return clampText(`${facts.join(' · ')}. ${excerpt}`, DESCRIPTION_TARGET);
}

export function collectionSchema(name: string, path: string, jobs: JobSummary[]) {
  const items = jobs
    .filter(isIndexableJobPage)
    .slice(0, 12)
    .map((job, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: `${job.title} at ${job.company}`,
      url: absoluteUrl(`/jobs/${job.slug}`),
    }));
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    url: absoluteUrl(path),
    isPartOf: { '@id': siteSchema['@id'] },
    ...(items.length ? { mainEntity: { '@type': 'ItemList', itemListElement: items } } : {}),
  };
}
export const RSS_ITEM_LIMIT = 100;
/**
 * Feed items: live, redistributable, indexable listings (the same rule as the sitemap). The feed
 * route selects with this; `rssFeed` itself only enforces the redistribution rule.
 */
export function feedJobs<
  T extends Pick<Job, 'archived' | 'source' | 'allowSyndication' | 'role' | 'duplicateOf'>,
>(jobs: T[]): T[] {
  return jobs.filter((job) => !job.archived && canSyndicate(job) && isIndexableJob(job));
}
export function rssFeed(
  jobs: Job[],
  channel = {
    title: 'DevJobs — Remote developer jobs',
    path: '/',
    self: '/feed.xml',
  },
): string {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${escapeXml(channel.title)}</title><link>${escapeXml(absoluteUrl(channel.path))}</link><description>${escapeXml(SITE_DESCRIPTION)}</description><language>en-us</language><atom:link href="${escapeXml(absoluteUrl(channel.self))}" rel="self" type="application/rss+xml"/>${jobs
    .filter((job) => !job.archived && canSyndicate(job))
    .slice(0, RSS_ITEM_LIMIT)
    .map((job) => {
      const url = escapeXml(absoluteUrl(`/jobs/${generateJobSlug(job)}`));
      return `<item><title>${escapeXml(`${job.title} at ${job.company}`)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid>${job.posted_at ? `<pubDate>${new Date(job.posted_at).toUTCString()}</pubDate>` : ''}<description>${escapeXml(job.description)}</description></item>`;
    })
    .join('')}</channel></rss>`;
}

/**
 * Crawlers we welcome, by robots.txt token. `kind` decides the rules of its group:
 * - `crawler`: automated crawling for search or AI. Same rules as `*`: public pages yes, filtered
 *   searches and API parameter permutations no; the OpenAPI document is readable.
 * - `user`: fetches made on behalf of a person (an assistant opening a page or calling the API for
 *   them). Everything public, including the API and filtered searches.
 * - `token`: a robots.txt-only control token with no user agent of its own (Google-Extended,
 *   Applebot-Extended); same rules as `crawler`.
 * `ua` is the substring that appears in the crawler's User-Agent header; next.config.mjs serves
 * those agents blocking metadata (htmlLimitedBots) because they do not run JavaScript.
 */
export const AI_AGENTS: readonly {
  token: string;
  kind: 'crawler' | 'user' | 'token';
  ua?: string;
}[] = [
  { token: 'OAI-SearchBot', kind: 'crawler', ua: 'OAI-SearchBot' },
  { token: 'ChatGPT-User', kind: 'user', ua: 'ChatGPT-User' },
  { token: 'GPTBot', kind: 'crawler', ua: 'GPTBot' },
  { token: 'Claude-SearchBot', kind: 'crawler', ua: 'Claude-SearchBot' },
  { token: 'Claude-User', kind: 'user', ua: 'Claude-User' },
  { token: 'ClaudeBot', kind: 'crawler', ua: 'ClaudeBot' },
  { token: 'PerplexityBot', kind: 'crawler', ua: 'PerplexityBot' },
  { token: 'Perplexity-User', kind: 'user', ua: 'Perplexity-User' },
  { token: 'Google-Extended', kind: 'token' },
  { token: 'Applebot-Extended', kind: 'token' },
  { token: 'Amazonbot', kind: 'crawler', ua: 'Amazonbot' },
  { token: 'DuckAssistBot', kind: 'crawler', ua: 'DuckAssistBot' },
  { token: 'MistralAI-User', kind: 'user', ua: 'MistralAI-User' },
  { token: 'meta-externalagent', kind: 'crawler', ua: 'meta-externalagent' },
  { token: 'CCBot', kind: 'crawler', ua: 'CCBot' },
];
export const CONTENT_SIGNAL = 'search=yes, ai-input=yes, ai-train=yes';
/** Rules every crawler group shares (a named group replaces `*`, so each group repeats them). */
export const CRAWLER_RULES: readonly string[] = [
  'Allow: /',
  // Filtered and paginated searches: infinite parameter permutations, all `noindex`.
  'Disallow: /jobs?',
  // JSON for programs, not pages. Also sent with `X-Robots-Tag: noindex`.
  'Disallow: /api/',
  'Allow: /api/openapi.json$',
  'Disallow: /matches/jobs.json',
  'Disallow: /saved/open-jobs.json',
];
/** Agents acting for a person may read everything public, including the API and searches. */
export const USER_AGENT_RULES: readonly string[] = ['Allow: /'];

export function robotsTxt(): string {
  const group = (agents: string[], rules: readonly string[]) =>
    [
      ...agents.map((agent) => `User-agent: ${agent}`),
      ...rules,
      `Content-Signal: ${CONTENT_SIGNAL}`,
    ].join('\n');
  const groups = [
    group(['*'], CRAWLER_RULES),
    ...AI_AGENTS.map(({ token, kind }) =>
      group([token], kind === 'user' ? USER_AGENT_RULES : CRAWLER_RULES),
    ),
  ];
  return `${[
    '# DevJobs robots.txt (generated by src/app/robots.txt/route.ts; see docs/SEO-AUTOPILOT.md).',
    '# Content signals (https://contentsignals.org/): search = building a search index and',
    '# showing results; ai-input = using pages as input to answer a question; ai-train =',
    '# training or fine-tuning AI models. "yes" grants the use.',
    '#',
    '# See /llms.txt for dated market facts and /api/openapi.json for the job API.',
    '',
    groups.join('\n\n'),
    '',
    `Sitemap: ${absoluteUrl('/sitemap.xml')}`,
  ].join('\n')}\n`;
}

export const CATEGORIES = [
  {
    slug: 'react-remote-jobs',
    title: 'Remote React jobs',
    query: 'React',
    description:
      'Explore frontend and full stack roles that mention React. Check each employer’s requirements for React experience, related tooling, and eligible locations.',
  },
  {
    slug: 'python-remote-jobs',
    title: 'Remote Python jobs',
    query: 'Python',
    description:
      'Find Python roles across backend engineering, data, and machine learning. Compare source descriptions and published compensation before applying.',
  },
  {
    slug: 'frontend-remote-jobs',
    title: 'Remote frontend jobs',
    query: 'frontend',
    description:
      'Browse remote frontend engineering roles. Review the required frameworks, accessibility responsibilities, and location restrictions in each listing.',
  },
  {
    slug: 'backend-remote-jobs',
    title: 'Remote backend jobs',
    query: 'backend',
    description:
      'Explore backend roles covering APIs, services, infrastructure, and databases. Check the original listing for seniority and working hours.',
  },
  {
    slug: 'node-remote-jobs',
    title: 'Remote Node.js jobs',
    query: 'Node.js',
    description:
      'Discover roles mentioning Node.js, from backend services to full stack applications. Employer descriptions provide the complete requirements.',
  },
  {
    slug: 'react-native-remote',
    title: 'Remote React Native jobs',
    query: 'React Native',
    description:
      'Find mobile engineering roles using React Native. Review platform expectations, release responsibilities, and location eligibility with the employer.',
  },
  {
    slug: 'data-analyst-remote',
    title: 'Remote data analyst jobs',
    query: 'data analyst',
    description:
      'Explore data analyst roles. Compare the required analytics tools, business responsibilities, and published salaries.',
  },
  {
    slug: 'technical-lead-remote',
    title: 'Remote technical lead jobs',
    query: 'lead',
    description:
      'Browse engineering leadership roles. Check each listing for team responsibilities, technical scope, and seniority expectations.',
  },
] as const;
export const FAQS = [
  {
    question: 'What is DevJobs?',
    answer:
      'DevJobs brings remote job listings from established job boards into one searchable directory. You can filter roles, save interesting jobs, and track your application progress without creating an account.',
  },
  {
    question: 'Can I work from any country?',
    answer:
      'Remote does not always mean worldwide. Employers may limit eligible countries, time zones, or work authorization. Check the location requirements in the full description and on the original job board before applying.',
  },
  {
    question: 'How fresh are the listings?',
    answer:
      'The aggregation workflow is scheduled twice a day. Discovery includes listings published or updated by the source within the last 30 days; update dates are labeled separately. Known expiry dates are respected. A recent date or appearance in a feed does not guarantee that a role is still open; confirm availability at the source.',
  },
  {
    question: 'How does skill matching work?',
    answer:
      'Matching compares your saved skills with the title, tags and detected technologies of each job. Each job shows how many of your skills it mentions. That is keyword overlap, not your chance of getting hired. You can edit your skills at any time.',
  },
  {
    question: 'Where are my saved jobs stored?',
    answer:
      'Saved jobs, application statuses, skills, and the country you last picked in the job search stay in this browser’s local storage. They are not synced between devices. Export your jobs as CSV for a backup before clearing browser data.',
  },
];
