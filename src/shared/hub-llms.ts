/** /llms.txt: what the site is, dated key facts, the important URLs and the honesty policy. */
import { absoluteUrl } from './seo';
import { PAY_MIN_SAMPLE } from './hub-config';
import { count, longDate, percent, shareOf, usd } from './hub-format';
import { pageNames } from './hub-copy';
import { marketStats, sourceRows } from './hub-insights';
import { advertisesFeed, feedPath, hubRegistry } from './hub-registry';

function marketFacts(): string[] {
  const registry = hubRegistry();
  const stats = marketStats();
  const pay = stats.salary.annualUsd;
  const date = longDate(registry.snapshotAt);
  return [
    `- ${count(stats.count)} live remote developer listings from ${count(registry.companies.length)} companies across ${sourceRows().length} sources on ${date}.`,
    `- ${count(stats.salary.disclosed.n)} listings (${percent(stats.salary.disclosed.share)}) state their pay${pay ? `; median annual range midpoint ${usd(pay.median)} in US dollars (${count(pay.n)} postings)` : ''}.`,
    `- ${count(stats.worldwide)} listings (${percent(shareOf(stats.worldwide, stats.count))}) say they are open worldwide; they are never counted towards any country.`,
    `- ${count(stats.new7d)} listings were posted or updated in the last 7 days.`,
  ];
}

export function insightsMarkdown(): string {
  const { snapshotAt } = hubRegistry();
  return [
    '# Remote developer job market',
    '',
    `Source: [DevJobs remote developer job index, ${longDate(snapshotAt)}](${absoluteUrl('/insights')}). Snapshot: ${snapshotAt}.`,
    '',
    ...marketFacts(),
    '',
    '## How DevJobs counts listings',
    '',
    'These figures cover live software engineering, data and infrastructure listings in the index. Cross-board duplicates count once. A source update can supply the date when the publication date is unknown.',
    '',
    `Pay disclosure includes any salary text or structured pay. The median uses the midpoint of each structured annual USD range with both bounds and requires at least ${PAY_MIN_SAMPLE} postings. No currency conversions or annualisation. Annual amounts below $10,000 or above $1,000,000 are excluded.`,
    '',
    'Remote roles may have location restrictions. Check eligibility and availability at the original posting before applying.',
    '',
    `[Sources and freshness](${absoluteUrl('/insights#sources')}) · [Methodology](${absoluteUrl('/insights#method')})`,
    '',
  ].join('\n');
}

export function llmsTxt(): string {
  const registry = hubRegistry();
  const top = registry.landings.filter((page) => page.indexable).slice(0, 8);
  // The example feed must be one that has items (advertisesFeed), not just the largest page.
  const feedExample = registry.landings.find(advertisesFeed);
  const lines = [
    '# DevJobs',
    '',
    `> DevJobs indexes remote software engineering, data and infrastructure jobs. Refreshes are scheduled twice daily. Every listing links to its source; nothing requires an account.`,
    '',
    `## Key facts (snapshot ${registry.snapshotAt})`,
    '',
    ...marketFacts(),
    '',
    '## Main pages',
    '',
    `- [Browse remote developer jobs](${absoluteUrl('/remote-jobs')}): every skill, role, seniority and place with live counts`,
    ...top.map(
      (page) => `- [${pageNames(page).h1}](${absoluteUrl(page.path)}): ${count(page.count)} open`,
    ),
    `- [Companies hiring](${absoluteUrl('/companies')}): ${count(registry.companies.length)} companies with live developer listings`,
    ...(registry.salaries.length
      ? [`- [Salaries](${absoluteUrl('/salaries')}): medians by skill and role, with sample sizes`]
      : []),
    `- [Insights](${absoluteUrl('/insights')}): the market in numbers, with methodology (citable)`,
    `- [Search all jobs](${absoluteUrl('/jobs')}): full directory with filters`,
    '',
    '## Machine-readable',
    '',
    `- [Market snapshot in Markdown](${absoluteUrl('/insights.md')}): dated figures, definitions and citation link`,
    `- [RSS feed](${absoluteUrl('/feed.xml')}): newest jobs; per-page feeds such as ${absoluteUrl(feedExample ? feedPath(feedExample) : '/feed.xml')}`,
    `- [JSON API](${absoluteUrl('/api/jobs')}): redistributable listings for applications and user requests`,
    `- [OpenAPI specification](${absoluteUrl('/api/openapi.json')}): parameters and response fields`,
    `- [Sitemap index](${absoluteUrl('/sitemap.xml')})`,
    '',
    '## Policy',
    '',
    '- Attribution: cite "DevJobs remote developer job index" with the snapshot date and link the page used. Each listing belongs to its employer and source job board; link to the original posting.',
    '- Honesty: titles are shown as published. Salaries, locations and dates are never invented or estimated; currencies are not converted; every statistic states its sample size.',
    '- Feeds and structured data exclude sources that do not permit syndication.',
    '',
  ];
  return lines.join('\n');
}
