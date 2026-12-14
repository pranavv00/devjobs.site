/**
 * SEO notification pipeline: wait for the deploy, diff the live sitemap against the last run,
 * tell IndexNow (and optionally Google) about added / changed / removed pages, write a report.
 *
 * Exit codes: 0 done (search-engine errors are reported as warnings, never fatal)
 *             1 unexpected internal error
 *             2 configuration error (flags, IndexNow key file, Google secret format)
 *             3 live site unreadable or suspicious (state left untouched; next run retries)
 *
 * Entry point: scripts/seo/notify.ts (`npm run seo:notify`), run by
 * .github/workflows/seo-notify.yml after each listings refresh and each push to main. The state
 * file (last sitemap, IndexNow and Google retry queues, Google quota use) lives between runs as an
 * Actions artifact. It is rewritten only at the end of a complete live run; a dry run or a failed
 * run leaves it as it was, so the next run diffs against the same baseline.
 */
import { appendFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { waitForDeploy, type DeployCheck } from './deploy';
import { diffSnapshots, isSuspiciousShrink, type SitemapDiff } from './diff';
import {
  DEFAULT_DAILY_BUDGET,
  getAccessToken,
  googleCandidates,
  parseServiceAccount,
  prepareQueue,
  quotaDay,
  remainingBudget,
  runGoogle,
  PUBLISH_URL,
  type ServiceAccount,
} from './google';
import {
  INDEXNOW_ENDPOINT,
  buildPayloads,
  loadIndexNowKey,
  submitIndexNow,
  verifyLiveKey,
} from './indexnow';
import { inspectPage } from './pages';
import { renderMarkdown, type RunReport } from './report';
import { ConfigError, SiteError, defaultRuntime, type Runtime } from './runtime';
import { readLiveSitemap } from './sitemap';
import { ensureDir, loadState, saveState, type NotifyState, type PendingUrl } from './state';

/** Environment variables as read by the notifier (process.env is assignable to this). */
export type Env = Record<string, string | undefined>;

export const EXIT = { ok: 0, internal: 1, config: 2, site: 3 } as const;
const PENDING_MAX_AGE_DAYS = 7;
const PENDING_MAX_URLS = 50_000;

export interface Options {
  dryRun: boolean;
  site: string;
  sitemapUrl: string;
  statusUrl: string;
  statePath: string;
  reportPath: string;
  publicDir: string;
  expectedSha: string | null;
  wait: boolean;
  deployTimeoutMs: number;
  fallbackWaitMs: number;
  firstRunWindowHours: number;
  staleHours: number;
  acceptMassRemoval: boolean;
  googlePreview: boolean;
  googleAccount: ServiceAccount | null;
  googleBudget: number;
  maxPageChecks: number;
  indexnowEndpoint: string;
  verbose: boolean;
  summaryPath: string | null;
  /** Shrinks every retry/backoff delay; tests only. */
  retryScale?: number;
  isAncestor?: (ancestor: string, descendant: string) => boolean;
}

const USAGE = `Usage: npm run seo:notify -- [options]

  --dry-run                 Print exactly what would be sent; send nothing, save no state
  --expect-sha <sha>        Wait until the live site reports this commit (env SEO_EXPECTED_SHA)
  --no-wait                 Do not wait for a deploy
  --state <file>            Diff state file (default .seo-state/state.json)
  --report <file>           JSON report file (default .seo-state/report.json)
  --site <origin>           Site origin (default https://www.devjobs.site)
  --sitemap <url>           Sitemap URL (default <site>/sitemap.xml)
  --deploy-timeout <sec>    Max wait for the expected commit (default 1200)
  --fallback-wait <sec>     Bounded wait when the site reports no SHA (default 480)
  --first-run-window <h>    Without state, treat pages with lastmod this recent as new (default 48)
  --accept-mass-removal     Allow submitting removals when over half the sitemap disappeared
  --google-preview          In a dry run, check pages and plan Google calls even without a secret
  --max-page-checks <n>     Live page checks per run for Google eligibility (default 600)
  --verbose                 Print every URL in dry-run payloads

Environment: GOOGLE_INDEXING_SERVICE_ACCOUNT (service-account JSON, optional),
GOOGLE_INDEXING_DAILY_BUDGET (default 200), INDEXNOW_ENDPOINT, GITHUB_STEP_SUMMARY.`;

function integer(name: string, raw: string | undefined, fallback: number, min = 0): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  if (!/^\d+$/.test(raw.trim()) || Number(raw) < min)
    throw new ConfigError(`${name} must be an integer >= ${min} (got "${raw}")`);
  return Number(raw);
}

function httpsUrl(name: string, raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') throw new Error();
    return url.href.replace(/\/$/, '');
  } catch {
    throw new ConfigError(`${name} must be an https URL (got "${raw}")`);
  }
}

const truthy = (value: string | undefined) => /^(1|true|yes)$/i.test(value?.trim() ?? '');

/** Parse flags and environment into Options. Throws ConfigError on anything invalid. */
export function parseOptions(argv: string[], env: Env): Options | 'help' {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        'dry-run': { type: 'boolean' },
        'expect-sha': { type: 'string' },
        'no-wait': { type: 'boolean' },
        state: { type: 'string' },
        report: { type: 'string' },
        site: { type: 'string' },
        sitemap: { type: 'string' },
        'public-dir': { type: 'string' },
        'deploy-timeout': { type: 'string' },
        'fallback-wait': { type: 'string' },
        'first-run-window': { type: 'string' },
        'accept-mass-removal': { type: 'boolean' },
        'google-preview': { type: 'boolean' },
        'max-page-checks': { type: 'string' },
        verbose: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    }));
  } catch (error) {
    throw new ConfigError(`${error instanceof Error ? error.message : error}\n\n${USAGE}`);
  }
  if (values.help) return 'help';

  const site = httpsUrl('--site', values.site ?? env.SEO_SITE_URL ?? 'https://www.devjobs.site');
  const expected = (values['expect-sha'] ?? env.SEO_EXPECTED_SHA ?? '').trim() || null;
  if (expected && !/^[0-9a-f]{7,40}$/i.test(expected))
    throw new ConfigError(`--expect-sha must be a git commit SHA (got "${expected}")`);
  const rawAccount = env.GOOGLE_INDEXING_SERVICE_ACCOUNT?.trim();

  return {
    dryRun: Boolean(values['dry-run']) || truthy(env.SEO_DRY_RUN),
    site,
    sitemapUrl: httpsUrl('--sitemap', values.sitemap ?? `${site}/sitemap.xml`),
    statusUrl: `${site}/api/status`,
    statePath: values.state ?? '.seo-state/state.json',
    reportPath: values.report ?? '.seo-state/report.json',
    publicDir: values['public-dir'] ?? 'public',
    expectedSha: expected,
    wait: !values['no-wait'],
    deployTimeoutMs:
      integer(
        '--deploy-timeout',
        values['deploy-timeout'] ?? env.SEO_DEPLOY_TIMEOUT_SECONDS,
        1200,
      ) * 1000,
    fallbackWaitMs:
      integer('--fallback-wait', values['fallback-wait'] ?? env.SEO_FALLBACK_WAIT_SECONDS, 480) *
      1000,
    firstRunWindowHours: integer(
      '--first-run-window',
      values['first-run-window'] ?? env.SEO_FIRST_RUN_WINDOW_HOURS,
      48,
      1,
    ),
    staleHours: integer('SEO_STALE_HOURS', env.SEO_STALE_HOURS, 36, 1),
    acceptMassRemoval:
      Boolean(values['accept-mass-removal']) || truthy(env.SEO_ACCEPT_MASS_REMOVAL),
    googlePreview: Boolean(values['google-preview']),
    googleAccount: rawAccount ? parseServiceAccount(rawAccount) : null,
    googleBudget: integer(
      'GOOGLE_INDEXING_DAILY_BUDGET',
      env.GOOGLE_INDEXING_DAILY_BUDGET,
      DEFAULT_DAILY_BUDGET,
    ),
    maxPageChecks: integer(
      '--max-page-checks',
      values['max-page-checks'] ?? env.SEO_MAX_PAGE_CHECKS,
      600,
    ),
    indexnowEndpoint: httpsUrl('INDEXNOW_ENDPOINT', env.INDEXNOW_ENDPOINT || INDEXNOW_ENDPOINT),
    verbose: Boolean(values.verbose),
    summaryPath: env.GITHUB_STEP_SUMMARY || null,
  };
}

/** Scale retry delays (tests pass a tiny factor so backoff paths run instantly). */
function scaled(options: Options, ms: number) {
  return Math.round(ms * (options.retryScale ?? 1));
}

function freshnessNotes(
  diff: SitemapDiff,
  urls: Map<string, string | null>,
  options: Options,
  now: number,
  hadState: boolean,
) {
  const notes: string[] = [];
  const warnings: string[] = [];
  let newest = 0;
  for (const lastmod of urls.values())
    newest = Math.max(newest, lastmod ? Date.parse(lastmod) || 0 : 0);
  if (newest) {
    const hours = (now - newest) / 3_600_000;
    notes.push(
      `newest lastmod in the sitemap is ${new Date(newest).toISOString()} (${hours.toFixed(1)} h ago)`,
    );
    if (hours > options.staleHours) {
      warnings.push(
        `Sitemap looks stale: newest lastmod is ${hours.toFixed(0)} h old (threshold ${options.staleHours} h). The deploy may have failed; check Cloudflare Workers Builds.`,
      );
    }
  } else {
    notes.push('sitemap has no lastmod values to judge freshness');
  }
  if (hadState && !diff.added.length && !diff.updated.length && !diff.removed.length) {
    notes.push(
      'sitemap is unchanged since the last run; if the deploy was still in progress, the next run will notify its changes',
    );
  }
  return { notes, warnings };
}

export async function run(options: Options, rt: Runtime = defaultRuntime()): Promise<RunReport> {
  const startedAt = new Date(rt.now()).toISOString();
  const report: RunReport = {
    mode: options.dryRun ? 'dry-run' : 'live',
    site: options.site,
    startedAt,
    finishedAt: startedAt,
    exitCode: EXIT.ok,
    outcome: 'ok',
    state: { loaded: false, saved: false },
    warnings: [],
  };
  const log = (line: string) => rt.log(line);

  try {
    const { key } = await loadIndexNowKey(options.publicDir);
    const host = new URL(options.site).host;
    const keyLocation = `${options.site}/${key}.txt`;

    const loaded = await loadState(options.statePath, options.site);
    const previous: NotifyState | null = loaded.state;
    report.state = {
      loaded: Boolean(previous),
      problem: loaded.problem,
      previousSavedAt: previous?.savedAt,
      saved: false,
    };
    log(
      previous
        ? `State: loaded (${Object.keys(previous.urls).length} URLs, saved ${previous.savedAt})`
        : `State: ${loaded.problem}`,
    );
    if (loaded.problem && loaded.problem !== 'no saved state (first run or state lost)') {
      report.warnings.push(`Saved state was ignored (${loaded.problem}); first-run rules applied.`);
    }

    log(
      `Deploy: ${options.expectedSha && options.wait ? `waiting for ${options.expectedSha.slice(0, 12)}` : 'not waiting'}...`,
    );
    const deploy: DeployCheck = await waitForDeploy(rt, {
      statusUrl: options.statusUrl,
      expectedSha: options.expectedSha,
      wait: options.wait,
      timeoutMs: options.deployTimeoutMs,
      fallbackWaitMs: options.fallbackWaitMs,
      initialDelayMs: scaled(options, 15_000),
      maxDelayMs: scaled(options, 60_000),
      isAncestor: options.isAncestor,
    });
    report.deploy = deploy;
    log(`Deploy: ${deploy.mode}: ${deploy.message}`);
    // A missing SHA ('fallback') is reported in the deploy section, not as a warning: it is the
    // expected steady state if the build platform does not expose one. Stale sitemaps do warn.
    if (deploy.mode === 'timeout') report.warnings.push(deploy.message);

    log(`Sitemap: reading ${options.sitemapUrl}...`);
    const live = await readLiveSitemap(rt, options.sitemapUrl, {
      childDelayMs: scaled(options, 500),
    });
    report.sitemap = {
      url: options.sitemapUrl,
      shape: live.shape,
      children: live.children,
      urls: live.urls.size,
    };
    report.warnings.push(...live.warnings);
    log(
      `Sitemap: ${live.shape}${live.children.length ? ` (${live.children.length} children)` : ''}, ${live.urls.size} URLs`,
    );

    const now = rt.now();
    const diff = diffSnapshots(previous?.urls ?? null, live.urls, {
      now,
      firstRunWindowHours: options.firstRunWindowHours,
    });
    report.changes = {
      baseline: diff.baseline,
      firstRunWindowHours: diff.firstRunWindowHours,
      baselinedWithoutSubmitting: diff.baselinedWithoutSubmitting,
      added: diff.added,
      updated: diff.updated,
      removed: diff.removed,
    };
    log(
      `Changes: ${diff.added.length} new, ${diff.updated.length} changed, ${diff.removed.length} removed (${diff.baseline})`,
    );

    const previousCount = previous ? Object.keys(previous.urls).length : 0;
    // Over half of a 100+ URL sitemap gone usually means a broken deploy, not real removals.
    if (isSuspiciousShrink(previousCount, diff.removed.length) && !options.acceptMassRemoval) {
      throw new SiteError(
        `The sitemap lost ${diff.removed.length} of ${previousCount} URLs since the last run. This looks like a broken deploy, so nothing was sent and state was kept. If the removal is intentional, run the workflow manually with "accept_mass_removal" ticked.`,
      );
    }

    if (deploy.mode === 'fallback' || deploy.mode === 'timeout') {
      const fresh = freshnessNotes(diff, live.urls, options, now, Boolean(previous));
      report.freshness = fresh.notes;
      report.warnings.push(...fresh.warnings);
    }

    // ---- IndexNow -------------------------------------------------------------------------------
    const nowIso = new Date(now).toISOString();
    const pendingCutoff = now - PENDING_MAX_AGE_DAYS * 86_400_000;
    const carried = (previous?.indexnowPending ?? []).filter(
      (p) => Date.parse(p.since) >= pendingCutoff,
    );
    const changed = [...diff.added, ...diff.updated, ...diff.removed].map((c) => c.url);
    // Carried URLs keep their original age (so retries stop after 7 days) unless they changed again.
    const since = new Map(carried.map((p) => [p.url, p.since]));
    for (const url of changed) since.delete(url);
    const { payloads, foreign } = buildPayloads([...changed, ...carried.map((p) => p.url)], {
      host,
      key,
      keyLocation,
    });
    const submitted = payloads.reduce((n, p) => n + p.urlList.length, 0);
    let pending: PendingUrl[] = [];
    const indexnow: NonNullable<RunReport['indexnow']> = {
      endpoint: options.indexnowEndpoint,
      keyLocation,
      keyCheck: 'not checked (nothing to send)',
      carriedIn: carried.length,
      submitted,
      payloads,
      batches: [],
      carriedOver: 0,
      skipped: foreign.map((url) => ({ url, reason: `not on ${host}` })),
    };
    report.indexnow = indexnow;
    if (payloads.length) {
      const keyCheck = await verifyLiveKey(rt, keyLocation, key);
      indexnow.keyCheck = keyCheck.detail;
      if (!keyCheck.ok) {
        report.warnings.push(
          `IndexNow key file check failed: ${keyCheck.detail}. Deploy public/${key}.txt; until it is live, URLs are kept and retried next run.`,
        );
      }
      if (!keyCheck.ok && !options.dryRun) {
        indexnow.note =
          'Not submitted: the live site does not serve the IndexNow key file, so engines would answer 403. URLs are kept for the next run.';
        pending = payloads
          .flatMap((p) => p.urlList)
          .map((url) => ({ url, since: since.get(url) ?? nowIso, reason: 'key file not live' }));
      } else {
        if (options.dryRun) {
          for (const [i, payload] of payloads.entries()) {
            const shown = options.verbose ? payload.urlList : payload.urlList.slice(0, 10);
            log(
              `DRY RUN would POST ${options.indexnowEndpoint} (batch ${i + 1}/${payloads.length}, ${payload.urlList.length} URLs):`,
            );
            log(JSON.stringify({ ...payload, urlList: shown }, null, 2));
            if (shown.length < payload.urlList.length)
              log(
                `  ... ${payload.urlList.length - shown.length} more URLs in this batch (full list in the JSON report)`,
              );
          }
        }
        indexnow.batches = await submitIndexNow(rt, payloads, {
          endpoint: options.indexnowEndpoint,
          dryRun: options.dryRun,
          retry: { baseDelayMs: scaled(options, 15_000), maxDelayMs: scaled(options, 120_000) },
        });
        for (const batch of indexnow.batches) {
          log(
            `IndexNow batch ${batch.batch}: ${batch.urls} URLs -> ${batch.status ?? '-'} ${batch.outcome}`,
          );
          if (
            batch.outcome !== 'ok' &&
            batch.outcome !== 'accepted' &&
            batch.outcome !== 'dry-run'
          ) {
            report.warnings.push(
              `IndexNow batch ${batch.batch} (${batch.urls} URLs): ${batch.message}${batch.responseBody ? ` - ${batch.responseBody.slice(0, 200)}` : ''}`,
            );
          }
          for (const url of batch.pending)
            pending.push({ url, since: since.get(url) ?? nowIso, reason: batch.outcome });
        }
      }
    } else {
      log('IndexNow: nothing to submit');
    }
    if (pending.length > PENDING_MAX_URLS) pending = pending.slice(0, PENDING_MAX_URLS);
    indexnow.carriedOver = pending.length;

    // ---- Google Indexing API --------------------------------------------------------------------
    const candidates = googleCandidates(diff, nowIso);
    const google: NonNullable<RunReport['google']> = {
      enabled: Boolean(options.googleAccount),
      budget: options.googleBudget,
      usedBeforeRun: 0,
      usedThisRun: 0,
      candidates: candidates.length,
      queueBefore: 0,
      expired: 0,
      pageChecks: 0,
      calls: [],
      skipped: [],
      carriedOver: 0,
    };
    report.google = google;
    let googleState: NotifyState['google'] = previous?.google ?? {
      queue: [],
      usage: { day: '', count: 0 },
    };
    if (options.googleAccount || (options.dryRun && options.googlePreview)) {
      if (!options.googleAccount)
        google.note =
          'Preview only: no GOOGLE_INDEXING_SERVICE_ACCOUNT secret, so nothing would actually be sent.';
      // A preview without credentials starts from an empty queue and never updates Google state.
      const carriedQueue = options.googleAccount ? googleState.queue : [];
      google.queueBefore = carriedQueue.length;
      const remaining = remainingBudget(googleState.usage, options.googleBudget, now);
      google.usedBeforeRun = options.googleBudget - remaining;
      const { queue, expired } = prepareQueue(carriedQueue, candidates, now);
      google.expired = expired;
      log(`Google: ${queue.length} queued, budget left today ${remaining}; checking live pages...`);
      const account = options.googleAccount;
      const result = await runGoogle(rt, {
        queue,
        budget: remaining,
        dryRun: options.dryRun,
        maxPageChecks: options.maxPageChecks,
        inspect: (url) => inspectPage(rt, url),
        token: () =>
          account ? getAccessToken(rt, account) : Promise.resolve({ error: 'no service account' }),
      });
      google.usedThisRun = result.used;
      google.pageChecks = result.pageChecks;
      google.calls = result.calls;
      google.skipped = result.skipped;
      google.carriedOver = result.queue.length;
      google.stoppedBecause = result.stoppedBecause;
      if (options.dryRun) {
        const shown = options.verbose ? result.calls : result.calls.slice(0, 20);
        for (const call of shown)
          log(
            `DRY RUN would POST ${PUBLISH_URL} ${JSON.stringify({ url: call.url, type: call.type })}`,
          );
        if (shown.length < result.calls.length)
          log(
            `  ... ${result.calls.length - shown.length} more Google calls (full list in the JSON report)`,
          );
      }
      if (
        result.stoppedBecause &&
        /permission|unauthori|authentication|unavailable/.test(result.stoppedBecause)
      ) {
        report.warnings.push(
          `Google Indexing API: ${result.stoppedBecause}. Unsent URLs are kept for the next run.`,
        );
      }
      for (const call of result.calls.filter((c) => c.outcome === 'rejected')) {
        report.warnings.push(
          `Google rejected ${call.type} ${call.url} (HTTP ${call.status}): ${call.message ?? ''}`,
        );
      }
      if (options.googleAccount) {
        const day = quotaDay(now);
        // Quota days follow Pacific time (google.ts#quotaDay). A 429 counts as the whole budget
        // used, so later runs that day send nothing.
        const usedToday = googleState.usage.day === day ? googleState.usage.count : 0;
        googleState = {
          queue: result.queue,
          usage: {
            day,
            count:
              usedToday +
              (options.dryRun
                ? 0
                : result.used + (result.quotaExhausted ? options.googleBudget : 0)),
          },
        };
      }
    } else {
      google.note = `Not configured (no GOOGLE_INDEXING_SERVICE_ACCOUNT secret): ${candidates.length} job page change(s) not sent to Google. IndexNow and the sitemap still cover them.`;
      log(`Google: ${google.note}`);
    }

    // ---- State ----------------------------------------------------------------------------------
    if (!options.dryRun) {
      await saveState(options.statePath, {
        version: 1,
        site: options.site,
        savedAt: nowIso,
        liveCommit: deploy.live?.commit ?? previous?.liveCommit ?? null,
        urls: Object.fromEntries(live.urls),
        indexnowPending: pending,
        google: googleState,
      });
      report.state.saved = true;
    }
  } catch (error) {
    if (error instanceof ConfigError) {
      report.outcome = 'config-error';
      report.exitCode = EXIT.config;
    } else if (error instanceof SiteError) {
      report.outcome = 'site-error';
      report.exitCode = EXIT.site;
    } else {
      report.outcome = 'internal-error';
      report.exitCode = EXIT.internal;
    }
    report.error = error instanceof Error ? error.message : String(error);
    if (report.outcome === 'internal-error' && error instanceof Error && error.stack)
      log(error.stack);
  }
  report.finishedAt = new Date(rt.now()).toISOString();
  return report;
}

async function writeOutputs(
  report: RunReport,
  options: Pick<Options, 'reportPath' | 'summaryPath'>,
  rt: Runtime,
) {
  const markdown = renderMarkdown(report);
  try {
    await ensureDir(dirname(options.reportPath));
    await writeFile(options.reportPath, JSON.stringify(report, null, 2));
    rt.log(`Report: ${options.reportPath}`);
  } catch (error) {
    rt.log(`Could not write the JSON report: ${error instanceof Error ? error.message : error}`);
  }
  if (options.summaryPath) {
    try {
      await appendFile(options.summaryPath, markdown);
    } catch (error) {
      rt.log(`Could not write the job summary: ${error instanceof Error ? error.message : error}`);
    }
  }
  return markdown;
}

/** Escape a message for a GitHub Actions workflow command. */
const annotation = (text: string) =>
  text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export async function main(
  argv: string[],
  env: Env,
  rt: Runtime = defaultRuntime(),
): Promise<number> {
  let options: Options | 'help';
  try {
    options = parseOptions(argv, env);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (env.GITHUB_ACTIONS === 'true')
      rt.log(`::error title=SEO notify configuration::${annotation(message.split('\n')[0])}`);
    rt.log(`Configuration error: ${message}`);
    return EXIT.config;
  }
  if (options === 'help') {
    rt.log(USAGE);
    return EXIT.ok;
  }
  rt.log(
    `SEO notify${options.dryRun ? ' (DRY RUN: nothing will be sent)' : ''} for ${options.site}`,
  );
  const report = await run(options, rt);
  const markdown = await writeOutputs(report, options, rt);
  rt.log('');
  rt.log(markdown);
  if (env.GITHUB_ACTIONS === 'true') {
    for (const warning of report.warnings)
      rt.log(`::warning title=SEO notify::${annotation(warning)}`);
    if (report.error)
      rt.log(`::error title=SEO notify ${report.outcome}::${annotation(report.error)}`);
  }
  return report.exitCode;
}
