/**
 * SEO audit report: the JSON document written to disk, plus plain-text (stdout) and Markdown
 * (GitHub job summary) renderings that group findings by check.
 */
import type { Finding, Level } from './audit-checks';

export interface AuditReport {
  baseUrl: string;
  startedAt: string;
  durationMs: number;
  options: { full: boolean; strict: boolean; crawlDepth: number; catalog: boolean };
  outcome: 'pass' | 'pass-with-warnings' | 'fail';
  exitCode: number;
  counts: Record<Level, number>;
  stats: {
    sitemap?: {
      shape: 'urlset' | 'index';
      files: number;
      urls: number;
      jobUrls: number;
      otherUrls: number;
    };
    pagesChecked: number;
    jobPagesChecked: number;
    jobPagesInSitemap: number;
    jobPostings: number;
    crawl?: { seeds: number; fetched: number; skippedByRobots: number; limitReached: boolean };
    taxonomy?: {
      total: number;
      noRole: number;
      noSkill: number;
      unmapped: { tag: string; jobs: number }[];
    };
    timings: Record<string, number>;
  };
  findings: Finding[];
}

const LABEL: Record<Level, string> = { error: 'Errors', warning: 'Warnings', info: 'Notes' };
const LIMIT: Record<Level, number> = { error: 10, warning: 5, info: 20 };

function grouped(findings: Finding[], level: Level) {
  const groups = new Map<string, Finding[]>();
  for (const item of findings.filter((f) => f.level === level))
    groups.set(item.check, [...(groups.get(item.check) ?? []), item]);
  return [...groups].sort((a, b) => b[1].length - a[1].length);
}

const pct = (part: number, whole: number) =>
  whole ? `${((part / whole) * 100).toFixed(1)}%` : '0%';
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

function statLines(report: AuditReport): string[] {
  const { stats } = report;
  const lines: string[] = [];
  if (stats.sitemap)
    lines.push(
      `Sitemap: ${stats.sitemap.shape === 'index' ? `index of ${stats.sitemap.files - 1} sitemap(s)` : 'single urlset'}, ${stats.sitemap.urls} URLs (${stats.sitemap.otherUrls} pages, ${stats.sitemap.jobUrls} job pages)`,
    );
  lines.push(
    `Pages checked: ${stats.pagesChecked} (${stats.jobPagesChecked} of ${stats.jobPagesInSitemap} job pages${report.options.full ? ', full run' : ', sampled'}); JobPosting markup on ${stats.jobPostings}`,
  );
  if (stats.crawl)
    lines.push(
      `Link crawl: ${stats.crawl.fetched} URLs from ${stats.crawl.seeds} seed pages, depth ${report.options.crawlDepth}; ${stats.crawl.skippedByRobots} robots-blocked links skipped${stats.crawl.limitReached ? ' (URL limit reached)' : ''}`,
    );
  if (stats.taxonomy) {
    const t = stats.taxonomy;
    lines.push(
      `Taxonomy: ${pct(t.noRole, t.total)} of ${t.total} live jobs have no role, ${pct(t.noSkill, t.total)} no skill. Commonest unmapped tags: ${
        t.unmapped
          .slice(0, 10)
          .map((u) => `${u.tag} (${u.jobs})`)
          .join(', ') || 'none'
      }`,
    );
  }
  lines.push(
    `Time: ${seconds(report.durationMs)} (${Object.entries(stats.timings)
      .map(([name, ms]) => `${name} ${seconds(ms)}`)
      .join(', ')})`,
  );
  return lines;
}

const VERDICT: Record<AuditReport['outcome'], string> = {
  pass: 'PASS',
  'pass-with-warnings': 'PASS with warnings',
  fail: 'FAIL',
};

export function renderText(report: AuditReport): string {
  const lines = [
    `SEO audit of ${report.baseUrl}: ${VERDICT[report.outcome]} — ${report.counts.error} error(s), ${report.counts.warning} warning(s)`,
    ...statLines(report).map((line) => `  ${line}`),
  ];
  for (const level of ['error', 'warning', 'info'] as const) {
    const groups = grouped(report.findings, level);
    if (!groups.length) continue;
    lines.push('', `${LABEL[level]}:`);
    for (const [check, items] of groups) {
      lines.push(`  [${check}] ${items.length}×`);
      for (const item of items.slice(0, LIMIT[level]))
        lines.push(`    - ${item.message}${item.url ? `  <${item.url}>` : ''}`);
      if (items.length > LIMIT[level])
        lines.push(`    … ${items.length - LIMIT[level]} more in the JSON report`);
    }
  }
  return lines.join('\n');
}

const md = (text: string) => text.replace(/\|/g, '\\|').replace(/</g, '&lt;');

export function renderMarkdown(report: AuditReport, reportPath: string): string {
  const icon = report.outcome === 'fail' ? '❌' : report.outcome === 'pass' ? '✅' : '⚠️';
  const lines = [
    `## ${icon} SEO audit: ${VERDICT[report.outcome]}`,
    '',
    `**${report.counts.error}** error(s), **${report.counts.warning}** warning(s), ${report.counts.info} note(s). ${
      report.outcome === 'fail'
        ? 'Errors block the refresh: the new snapshot is not published and the site keeps serving the previous data.'
        : 'Warnings never block a refresh.'
    }`,
    '',
    ...statLines(report).map((line) => `- ${md(line)}`),
  ];
  for (const level of ['error', 'warning', 'info'] as const) {
    const groups = grouped(report.findings, level);
    if (!groups.length) continue;
    lines.push(
      '',
      `### ${LABEL[level]}`,
      '',
      '| Check | Count | Examples |',
      '| --- | ---: | --- |',
    );
    for (const [check, items] of groups)
      lines.push(
        `| \`${check}\` | ${items.length} | ${items
          .slice(0, 3)
          .map((item) => md(`${item.message}${item.url ? ` (${item.url})` : ''}`))
          .join('<br>')} |`,
      );
  }
  lines.push('', `Full detail: \`${reportPath}\` (the **seo-audit-report** artifact in CI).`, '');
  return lines.join('\n');
}
