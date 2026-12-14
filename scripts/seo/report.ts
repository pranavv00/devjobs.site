/**
 * Run report: a JSON document (uploaded as an artifact) and a Markdown rendering for the
 * GitHub Actions job summary and the console.
 */
import type { DeployCheck } from './deploy';
import type { Change } from './diff';
import type { GoogleCall } from './google';
import type { BatchResult, IndexNowPayload } from './indexnow';
import { PAGE_TYPE_LABELS, type PageType } from './sitemap';

export interface RunReport {
  mode: 'live' | 'dry-run';
  site: string;
  startedAt: string;
  finishedAt: string;
  exitCode: number;
  outcome: 'ok' | 'config-error' | 'site-error' | 'internal-error';
  error?: string;
  state: { loaded: boolean; problem?: string; previousSavedAt?: string; saved: boolean };
  deploy?: DeployCheck;
  freshness?: string[];
  sitemap?: { url: string; shape: 'urlset' | 'index'; children: string[]; urls: number };
  changes?: {
    baseline: 'previous-run' | 'first-run';
    firstRunWindowHours?: number;
    /** First run only: pages recorded in state but not submitted (lastmod outside the window). */
    baselinedWithoutSubmitting: number;
    added: Change[];
    updated: Change[];
    removed: Change[];
  };
  indexnow?: {
    endpoint: string;
    keyLocation: string;
    keyCheck: string;
    /** URLs retried from earlier runs; `submitted` includes them. */
    carriedIn: number;
    submitted: number;
    payloads: IndexNowPayload[];
    batches: BatchResult[];
    /** URLs saved for the next run (failed batches or key file not live), kept up to 7 days. */
    carriedOver: number;
    skipped: { url: string; reason: string }[];
    note?: string;
  };
  google?: {
    enabled: boolean;
    note?: string;
    budget: number;
    usedBeforeRun: number;
    usedThisRun: number;
    candidates: number;
    queueBefore: number;
    expired: number;
    pageChecks: number;
    calls: GoogleCall[];
    skipped: { url: string; type: string; reason: string }[];
    carriedOver: number;
    stoppedBecause?: string;
  };
  warnings: string[];
}

const TYPES: PageType[] = ['job', 'landing', 'company', 'page'];

function count(list: Change[] | undefined, type: PageType) {
  return list?.filter((c) => c.type === type).length ?? 0;
}

function urlList(title: string, urls: string[], limit = 50): string {
  if (!urls.length) return '';
  const shown = urls
    .slice(0, limit)
    .map((u) => `- ${u}`)
    .join('\n');
  const more =
    urls.length > limit ? `\n- ... and ${urls.length - limit} more (see the JSON report)` : '';
  return `\n<details><summary>${title} (${urls.length})</summary>\n\n${shown}${more}\n\n</details>\n`;
}

function tally(items: { reason: string }[]): string {
  const counts = new Map<string, number>();
  for (const { reason } of items) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([reason, n]) => `${n} x ${reason}`)
    .join('; ');
}

export function renderMarkdown(report: RunReport): string {
  const lines: string[] = [];
  const title =
    report.mode === 'dry-run'
      ? 'SEO notify: DRY RUN (nothing was sent, state not saved)'
      : 'SEO notify';
  lines.push(`## ${title}`, '');
  lines.push(
    `Site: ${report.site} | Finished: ${report.finishedAt} | Result: **${report.outcome}** (exit ${report.exitCode})`,
    '',
  );
  if (report.error)
    lines.push(
      `> **${report.outcome === 'config-error' ? 'Configuration error' : 'Stopped'}:** ${report.error}`,
      '',
    );

  if (report.deploy) {
    lines.push('### Deploy check', '', `- ${report.deploy.mode}: ${report.deploy.message}`);
    const live = report.deploy.live;
    if (live)
      lines.push(
        `- Live fingerprint: commit ${live.commit ?? 'unknown'}, built ${live.builtAt ?? 'unknown'}, ${live.activeJobs ?? '?'} active jobs`,
      );
    for (const note of report.freshness ?? []) lines.push(`- Freshness: ${note}`);
    lines.push('');
  }

  if (report.sitemap) {
    const s = report.sitemap;
    lines.push(
      '### Sitemap',
      '',
      `- ${s.url}: ${s.shape === 'index' ? `sitemap index with ${s.children.length} child sitemap(s)` : 'single urlset'}, ${s.urls} URLs`,
    );
    lines.push(
      `- Compared with: ${report.state.loaded ? `state saved ${report.state.previousSavedAt || 'earlier'}` : `nothing (${report.state.problem}); first-run rules applied`}`,
      '',
    );
  }

  const c = report.changes;
  if (c) {
    lines.push('### What changed', '');
    if (c.baseline === 'first-run') {
      lines.push(
        `First run (or lost state): only pages with a lastmod in the last ${c.firstRunWindowHours} hours are treated as new; ${c.baselinedWithoutSubmitting} other pages were recorded as the baseline without being submitted, and no removals are sent.`,
        '',
      );
    }
    lines.push('| Page type | New | Changed | Removed |', '|---|---:|---:|---:|');
    for (const type of TYPES) {
      lines.push(
        `| ${PAGE_TYPE_LABELS[type]} | ${count(c.added, type)} | ${count(c.updated, type)} | ${count(c.removed, type)} |`,
      );
    }
    lines.push(
      `| **Total** | **${c.added.length}** | **${c.updated.length}** | **${c.removed.length}** |`,
      '',
    );
    lines.push(
      urlList(
        'New pages',
        c.added.map((x) => x.url),
      ),
    );
    lines.push(
      urlList(
        'Changed pages',
        c.updated.map((x) => x.url),
      ),
    );
    lines.push(
      urlList(
        'Removed pages',
        c.removed.map((x) => x.url),
      ),
    );
  }

  const n = report.indexnow;
  if (n) {
    lines.push('### IndexNow (Bing, Yandex, Seznam, Naver and other participating engines)', '');
    lines.push(`- Endpoint: ${n.endpoint} | key file: ${n.keyLocation} (${n.keyCheck})`);
    if (n.note) lines.push(`- ${n.note}`);
    lines.push(
      `- URLs to submit: ${n.submitted} (${n.carriedIn} carried over from earlier runs) in ${n.payloads.length} POST(s) of at most 10,000`,
    );
    for (const b of n.batches) {
      lines.push(
        `- Batch ${b.batch}: ${b.urls} URLs -> ${b.status ?? '-'} ${b.outcome}: ${b.message}${b.attempts > 1 ? ` (${b.attempts} attempts)` : ''}`,
      );
    }
    if (n.skipped.length) lines.push(`- Skipped: ${tally(n.skipped)}`);
    lines.push(`- Carried over to next run: ${n.carriedOver}`, '');
  }

  const g = report.google;
  if (g) {
    lines.push('### Google Indexing API (job pages with JobPosting data only)', '');
    if (!g.enabled && g.note) lines.push(`- ${g.note}`);
    if (g.enabled || g.calls.length || g.pageChecks) {
      const updated = g.calls.filter((x) => x.type === 'URL_UPDATED');
      const deleted = g.calls.filter((x) => x.type === 'URL_DELETED');
      const verb = report.mode === 'dry-run' ? 'Would send' : 'Sent';
      lines.push(
        `- Daily budget: ${g.budget} publish calls (Pacific day); used before this run: ${g.usedBeforeRun}; used now: ${g.usedThisRun}`,
      );
      lines.push(
        `- Candidates this run: ${g.candidates}; queue carried in: ${g.queueBefore}; expired from queue: ${g.expired}; live pages checked: ${g.pageChecks}`,
      );
      lines.push(`- ${verb}: ${updated.length} URL_UPDATED, ${deleted.length} URL_DELETED`);
      const problems = g.calls.filter((x) => x.outcome === 'failed' || x.outcome === 'rejected');
      for (const p of problems.slice(0, 10))
        lines.push(
          `  - ${p.type} ${p.url} -> HTTP ${p.status ?? '-'} ${p.outcome}: ${p.message ?? ''}`,
        );
      if (g.skipped.length) lines.push(`- Not sent: ${tally(g.skipped)}`);
      if (g.stoppedBecause) lines.push(`- Stopped early: ${g.stoppedBecause}`);
      lines.push(`- Carried over to next run: ${g.carriedOver}`);
      lines.push(
        urlList(
          `${verb} to Google`,
          g.calls.map((x) => `${x.type} ${x.url}${x.status ? ` (${x.status})` : ''}`),
        ),
      );
    }
    lines.push('');
  }

  if (report.warnings.length) {
    lines.push('### Warnings', '', ...report.warnings.map((w) => `- ${w}`), '');
  }
  lines.push(
    `State: ${report.state.saved ? 'saved for the next run' : 'not saved (the next run compares against the previous state again)'}`,
  );
  // Collapse repeated blank lines (empty sections push '').
  return lines.filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n') + '\n';
}
