/**
 * Google Indexing API (https://developers.google.com/search/apis/indexing-api/v3/using-api).
 *
 * Restricted by Google to pages with JobPosting (or livestream) structured data, so every URL is
 * checked on the live site first. The default quota is 200 publish requests per day per project.
 */
import { createSign } from 'node:crypto';
import type { Change } from './diff';
import type { PageInspection } from './pages';
import { ConfigError, USER_AGENT, requestWithRetry, type Runtime } from './runtime';
import type { GoogleAction, GoogleQueueItem, NotifyState } from './state';

export const INDEXING_SCOPE = 'https://www.googleapis.com/auth/indexing';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const PUBLISH_URL = 'https://indexing.googleapis.com/v3/urlNotifications:publish';
export const DEFAULT_DAILY_BUDGET = 200;
/** Queue hygiene: a posting nobody had budget for in two weeks is no longer worth a call. */
export const QUEUE_MAX_AGE_DAYS = 14;
export const QUEUE_MAX_ITEMS = 5_000;

export interface ServiceAccount {
  client_email: string;
  private_key: string;
  private_key_id?: string;
}

/** Parse the service-account JSON key. Malformed secrets are configuration errors (loud). */
export function parseServiceAccount(raw: string): ServiceAccount {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new ConfigError(
      'GOOGLE_INDEXING_SERVICE_ACCOUNT is not valid JSON (paste the whole key file)',
    );
  }
  const record = (value ?? {}) as Record<string, unknown>;
  if (record.type !== undefined && record.type !== 'service_account') {
    throw new ConfigError(
      'GOOGLE_INDEXING_SERVICE_ACCOUNT must be a service-account key (type "service_account")',
    );
  }
  if (typeof record.client_email !== 'string' || !record.client_email.includes('@')) {
    throw new ConfigError('GOOGLE_INDEXING_SERVICE_ACCOUNT is missing "client_email"');
  }
  if (typeof record.private_key !== 'string' || !record.private_key.includes('PRIVATE KEY')) {
    throw new ConfigError('GOOGLE_INDEXING_SERVICE_ACCOUNT is missing a PEM "private_key"');
  }
  return {
    client_email: record.client_email,
    private_key: record.private_key,
    private_key_id: typeof record.private_key_id === 'string' ? record.private_key_id : undefined,
  };
}

const base64url = (input: string | Buffer) => Buffer.from(input).toString('base64url');

/** RS256-signed JWT assertion for the OAuth 2.0 service-account flow (max lifetime one hour). */
export function buildJwt(account: ServiceAccount, nowSeconds: number): string {
  const header = {
    alg: 'RS256',
    typ: 'JWT',
    ...(account.private_key_id ? { kid: account.private_key_id } : {}),
  };
  const claims = {
    iss: account.client_email,
    scope: INDEXING_SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature = createSign('RSA-SHA256').update(unsigned).end().sign(account.private_key);
  return `${unsigned}.${base64url(signature)}`;
}

export async function getAccessToken(
  rt: Runtime,
  account: ServiceAccount,
): Promise<{ token: string } | { error: string }> {
  let assertion: string;
  try {
    assertion = buildJwt(account, Math.floor(rt.now() / 1000));
  } catch (error) {
    return {
      error: `could not sign the JWT with the service-account key: ${error instanceof Error ? error.message : error}`,
    };
  }
  const result = await requestWithRetry(rt, TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (result.response?.status === 200) {
    try {
      const token = (JSON.parse(result.body) as { access_token?: unknown }).access_token;
      if (typeof token === 'string' && token) return { token };
    } catch {
      // fall through
    }
    return { error: 'token endpoint returned 200 without an access_token' };
  }
  return {
    error: `token request failed (${result.response ? `HTTP ${result.response.status}: ${result.body.slice(0, 300)}` : result.error})`,
  };
}

/** Google's Indexing API quota resets at midnight Pacific Time. */
export function quotaDay(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

export function remainingBudget(
  usage: NotifyState['google']['usage'],
  budget: number,
  now: number,
): number {
  const used = usage.day === quotaDay(now) ? usage.count : 0;
  return Math.max(0, budget - used);
}

/** Job-page changes that may deserve a Google notification, subject to the live-page check. */
export function googleCandidates(
  changes: { added: Change[]; updated: Change[]; removed: Change[] },
  nowIso: string,
): GoogleQueueItem[] {
  const item = (change: Change, type: GoogleAction): GoogleQueueItem => ({
    url: change.url,
    type,
    lastmod: change.lastmod,
    queuedAt: nowIso,
  });
  return [
    ...[...changes.added, ...changes.updated]
      .filter((c) => c.type === 'job')
      .map((c) => item(c, 'URL_UPDATED')),
    ...changes.removed.filter((c) => c.type === 'job').map((c) => item(c, 'URL_DELETED')),
  ];
}

const time = (value: string | null) => (value ? Date.parse(value) || 0 : 0);

/**
 * Merge new candidates into the carried-over queue (the newest instruction per URL wins), drop
 * stale items, and order by priority: newest postings first, then removals oldest first.
 */
export function prepareQueue(
  carried: GoogleQueueItem[],
  candidates: GoogleQueueItem[],
  now: number,
): { queue: GoogleQueueItem[]; expired: number } {
  const byUrl = new Map<string, GoogleQueueItem>();
  for (const item of [...carried, ...candidates]) {
    const existing = byUrl.get(item.url);
    // Keep the original queue time when the instruction is unchanged, so age limits still apply.
    byUrl.set(
      item.url,
      existing && existing.type === item.type ? { ...item, queuedAt: existing.queuedAt } : item,
    );
  }
  const cutoff = now - QUEUE_MAX_AGE_DAYS * 86_400_000;
  const fresh = [...byUrl.values()].filter((item) => time(item.queuedAt) >= cutoff);
  const ordered = fresh.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'URL_UPDATED' ? -1 : 1;
    if (a.type === 'URL_UPDATED')
      return time(b.lastmod) - time(a.lastmod) || a.url.localeCompare(b.url);
    return time(a.queuedAt) - time(b.queuedAt) || a.url.localeCompare(b.url);
  });
  const queue = ordered.slice(0, QUEUE_MAX_ITEMS);
  return { queue, expired: byUrl.size - queue.length };
}

/** Whether the live page currently allows the given notification. */
export function eligibility(
  type: GoogleAction,
  page: PageInspection,
): { verdict: 'send' } | { verdict: 'drop' | 'retry-later'; reason: string } {
  if (page.status === null || page.status === 429 || page.status >= 500) {
    return {
      verdict: 'retry-later',
      reason: page.error ? `page check failed: ${page.error}` : `page returned HTTP ${page.status}`,
    };
  }
  if (type === 'URL_UPDATED') {
    if (page.status !== 200) return { verdict: 'drop', reason: `page returns HTTP ${page.status}` };
    if (page.noindex) return { verdict: 'drop', reason: 'page is noindex' };
    if (!page.jobPosting) return { verdict: 'drop', reason: 'no JobPosting structured data' };
    return { verdict: 'send' };
  }
  if (page.status === 404 || page.status === 410) return { verdict: 'send' };
  if (page.status === 200 && page.noindex) return { verdict: 'send' };
  return {
    verdict: 'drop',
    reason: `page still ${page.status === 200 ? 'live and indexable' : `returns HTTP ${page.status}`}`,
  };
}

export interface GoogleCall {
  url: string;
  type: GoogleAction;
  status: number | null;
  outcome: 'sent' | 'dry-run' | 'rejected' | 'failed';
  message?: string;
}

export interface GoogleRunResult {
  calls: GoogleCall[];
  skipped: { url: string; type: GoogleAction; reason: string }[];
  /** Queue to persist (unsent, still-wanted items). */
  queue: GoogleQueueItem[];
  /** Publish requests that count against today's quota. */
  used: number;
  pageChecks: number;
  stoppedBecause?: string;
  quotaExhausted: boolean;
}

export interface GoogleRunOptions {
  queue: GoogleQueueItem[];
  budget: number;
  dryRun: boolean;
  maxPageChecks: number;
  concurrency?: number;
  inspect: (url: string) => Promise<PageInspection>;
  /** Lazily obtains a token the first time something is actually sent. */
  token: () => Promise<{ token: string } | { error: string }>;
}

/**
 * Walk the prioritised queue: check each page on the live site, publish eligible ones until the
 * budget is spent, and carry everything still wanted to the next run.
 */
export async function runGoogle(rt: Runtime, options: GoogleRunOptions): Promise<GoogleRunResult> {
  const result: GoogleRunResult = {
    calls: [],
    skipped: [],
    queue: [],
    used: 0,
    pageChecks: 0,
    quotaExhausted: false,
  };
  const pending = [...options.queue];
  const concurrency = Math.max(1, options.concurrency ?? 4);
  let token: string | undefined;
  let stop: string | undefined;

  while (pending.length && !stop) {
    if (result.used >= options.budget) {
      stop = `daily budget of publish calls reached`;
      break;
    }
    if (result.pageChecks >= options.maxPageChecks) {
      stop = `page-check limit (${options.maxPageChecks}) for this run reached`;
      break;
    }
    const window = pending.splice(
      0,
      Math.min(concurrency, options.maxPageChecks - result.pageChecks),
    );
    const pages = await Promise.all(window.map((item) => options.inspect(item.url)));
    result.pageChecks += window.length;

    for (const [i, item] of window.entries()) {
      if (stop || result.used >= options.budget) {
        result.queue.push(item);
        continue;
      }
      const decision = eligibility(item.type, pages[i]);
      if (decision.verdict === 'drop') {
        result.skipped.push({ url: item.url, type: item.type, reason: decision.reason });
        continue;
      }
      if (decision.verdict === 'retry-later') {
        result.skipped.push({
          url: item.url,
          type: item.type,
          reason: `${decision.reason}; kept for next run`,
        });
        result.queue.push(item);
        continue;
      }
      if (options.dryRun) {
        result.calls.push({ url: item.url, type: item.type, status: null, outcome: 'dry-run' });
        result.used++;
        continue;
      }
      if (!token) {
        const auth = await options.token();
        if ('error' in auth) {
          stop = `authentication failed: ${auth.error}`;
          result.queue.push(item);
          continue;
        }
        token = auth.token;
      }
      const response = await requestWithRetry(
        rt,
        PUBLISH_URL,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'User-Agent': USER_AGENT,
          },
          body: JSON.stringify({ url: item.url, type: item.type }),
        },
        { attempts: 3, baseDelayMs: 5_000, retryStatus: (s) => s >= 500 },
      );
      const status = response.response?.status ?? null;
      const detail = response.body.slice(0, 300);
      if (status === 200) {
        result.used++;
        result.calls.push({ url: item.url, type: item.type, status, outcome: 'sent' });
      } else if (status === 429) {
        result.quotaExhausted = true;
        stop = 'Google reported the daily quota as exhausted (HTTP 429)';
        result.calls.push({
          url: item.url,
          type: item.type,
          status,
          outcome: 'failed',
          message: detail,
        });
        result.queue.push(item);
      } else if (status === 401 || status === 403) {
        stop =
          status === 403
            ? 'permission denied (HTTP 403): verify the service account is an Owner in Search Console and the Indexing API is enabled'
            : 'unauthorized (HTTP 401): the access token was rejected';
        result.calls.push({
          url: item.url,
          type: item.type,
          status,
          outcome: 'failed',
          message: detail,
        });
        result.queue.push(item);
      } else if (status !== null && status >= 400 && status < 500) {
        // The request itself is wrong for this URL; retrying will not help.
        result.used++;
        result.calls.push({
          url: item.url,
          type: item.type,
          status,
          outcome: 'rejected',
          message: detail,
        });
      } else {
        stop = `Google unavailable (${status === null ? response.error : `HTTP ${status}`}) after retries`;
        result.calls.push({
          url: item.url,
          type: item.type,
          status,
          outcome: 'failed',
          message: detail || response.error,
        });
        result.queue.push(item);
      }
    }
  }
  result.queue.push(...pending);
  result.stoppedBecause = stop;
  return result;
}
