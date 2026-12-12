/**
 * Side-effect boundary for the SEO notifier: every network call, sleep, clock read and log line
 * goes through a Runtime so tests can substitute a mocked fetch and a fake clock.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface Runtime {
  fetch: FetchLike;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (line: string) => void;
}

/** Generic, anonymous client identifier: no personal details. */
export const USER_AGENT = 'DevJobsSeoNotifier/1.0 (+https://www.devjobs.site/)';

export function defaultRuntime(): Runtime {
  return {
    fetch: (input, init) => globalThis.fetch(input, init),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    log: (line) => console.log(line),
  };
}

/** Thrown for problems the owner must fix locally (bad flags, key file, secret format). */
export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** Thrown when the live site cannot be read safely; state is left untouched. */
export class SiteError extends Error {
  override name = 'SiteError';
}

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  /** Statuses worth retrying. Defaults to 429 and 5xx. */
  retryStatus?: (status: number) => boolean;
}

export interface RetryResult {
  response?: Response;
  /** Body text, already consumed (truncated to 2,000 characters). */
  body: string;
  error?: string;
  attempts: number;
}

const defaultRetryStatus = (status: number) => status === 429 || status >= 500;

function retryAfterMs(response: Response): number | undefined {
  const header = response.headers.get('retry-after');
  if (!header) return undefined;
  if (/^\d+$/.test(header.trim())) return Number(header.trim()) * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

/**
 * Perform a request with bounded exponential backoff on network errors and retryable statuses.
 * Honors Retry-After (capped at maxDelayMs). Never throws for HTTP or network failures.
 */
export async function requestWithRetry(
  rt: Runtime,
  url: string,
  init: RequestInit,
  options: RetryOptions = {},
): Promise<RetryResult> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const base = options.baseDelayMs ?? 2_000;
  const max = options.maxDelayMs ?? 60_000;
  const retryStatus = options.retryStatus ?? defaultRetryStatus;
  let last: RetryResult = { body: '', attempts: 0 };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let wait = Math.min(max, base * 2 ** (attempt - 1));
    try {
      const response = await rt.fetch(url, {
        ...init,
        signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
      });
      const body = (await response.text()).slice(0, 2_000);
      last = { response, body, attempts: attempt };
      if (!retryStatus(response.status)) return last;
      wait = Math.min(max, retryAfterMs(response) ?? wait);
    } catch (error) {
      last = {
        body: '',
        error: error instanceof Error ? error.message : String(error),
        attempts: attempt,
      };
    }
    if (attempt < attempts) await rt.sleep(wait);
  }
  return last;
}

/** Read-only GET of a public page or document with our generic user agent. */
export async function getText(
  rt: Runtime,
  url: string,
  options: { timeoutMs?: number; redirect?: RequestRedirect; accept?: string } = {},
): Promise<{ status: number; headers: Headers; body: Buffer }> {
  const response = await rt.fetch(url, {
    method: 'GET',
    redirect: options.redirect ?? 'follow',
    cache: 'no-store',
    headers: { 'User-Agent': USER_AGENT, Accept: options.accept ?? '*/*' },
    signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
  });
  const body = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, body };
}
