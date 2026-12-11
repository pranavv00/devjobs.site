/** /llms.txt: what the site is, dated key facts, the important URLs and the honesty policy. */
import { absoluteUrl } from './seo';
import { JOB_SOURCES } from './sources';
import { count, longDate, percent, usd } from './hub-format';
import { pageNames } from './hub-copy';
import { marketStats } from './hub-insights';
import { feedPath, hubRegistry } from './hub-registry';

export function llmsTxt(): string {
  const registry = hubRegistry();
  const stats = marketStats();
  const pay = stats.salary.annualUsd;
  const date = longDate(registry.snapshotAt);
  const top = registry.landings.filter((page) => page.indexable).slice(0, 8);
  const lines = [
    '# DevJobs',
    '',
    `> The honest remote developer job index: live remote software engineering, data and infrastructure jobs from ${JOB_SOURCES.length} public job boards, refreshed twice a day. Every listing links to its source; nothing requires an account.`,
    '',
    `## Key facts (snapshot ${registry.snapshotAt})`,
    '',
    `- ${count(stats.count)} live remote developer listings from ${count(registry.companies.length)} companies on ${date}.`,
    `- ${percent(stats.salary.disclosed.share)} state their pay${pay ? `; median annual range midpoint ${usd(pay.median)} in US dollars (${count(pay.n)} postings)` : ''}.`,
    `- ${count(stats.worldwide)} listings (${percent(stats.worldwide / stats.count)}) say they are open worldwide; they are never counted towards any country.`,
    `- ${count(stats.new7d)} listings were posted or updated in the last 7 days.`,
    '',
    '## Main pages',
    '',
    `- [Browse remote developer jobs](${absoluteUrl('/remote-jobs')}): every skill, role, seniority and place with live counts`,
    ...top.map(
      (page) => `- [${pageNames(page).h1}](${absoluteUrl(page.path)}): ${count(page.count)} open`,
    ),
    `- [Companies hiring](${absoluteUrl('/companies')}): ${count(registry.companies.length)} companies with live developer listings`,
    `- [Salaries](${absoluteUrl('/salaries')}): medians by skill and role, with sample sizes`,
    `- [Insights](${absoluteUrl('/insights')}): the market in numbers, with methodology (citable)`,
    `- [Search all jobs](${absoluteUrl('/jobs')}): full directory with filters`,
    '',
    '## Machine-readable',
    '',
    `- [RSS feed](${absoluteUrl('/feed.xml')}): newest jobs; per-page feeds such as ${absoluteUrl(top[0] ? feedPath(top[0]) : '/feed.xml')}`,
    `- [JSON API](${absoluteUrl('/api/jobs')}): listings as JSON; described at ${absoluteUrl('/api/openapi.json')}`,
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
