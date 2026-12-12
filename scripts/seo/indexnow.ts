/**
 * IndexNow bulk submission (https://www.indexnow.org/documentation).
 *
 * The key is public by design. Its single source of truth is the file `public/{key}.txt`, which the
 * site serves at `/{key}.txt`; this module discovers the key from that file instead of repeating it.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ConfigError, USER_AGENT, getText, requestWithRetry, type Runtime } from './runtime';

/** Shared endpoint; submissions are forwarded to every participating search engine. */
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_MAX_URLS = 10_000;
const KEY_FILE = /^([A-Za-z0-9-]{8,128})\.txt$/;

export interface IndexNowKey {
  key: string;
  file: string;
}

/** Find the one `public/{key}.txt` whose content is exactly its own name. */
export async function loadIndexNowKey(publicDir: string): Promise<IndexNowKey> {
  let names: string[];
  try {
    names = await readdir(publicDir);
  } catch {
    throw new ConfigError(`IndexNow key: cannot read ${publicDir}`);
  }
  const keys: IndexNowKey[] = [];
  for (const name of names) {
    const match = name.match(KEY_FILE);
    if (!match) continue;
    const content = (await readFile(join(publicDir, name), 'utf8')).trim();
    if (content === match[1]) keys.push({ key: match[1], file: join(publicDir, name) });
  }
  if (keys.length !== 1) {
    throw new ConfigError(
      `IndexNow key: expected exactly one public/{key}.txt containing its own key, found ${keys.length}`,
    );
  }
  return keys[0];
}

export interface IndexNowPayload {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
}

export function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

/** Split URLs into protocol-sized payloads. URLs on other hosts are returned separately. */
export function buildPayloads(
  urls: string[],
  site: { host: string; key: string; keyLocation: string },
  maxPerPost = INDEXNOW_MAX_URLS,
): { payloads: IndexNowPayload[]; foreign: string[] } {
  const own: string[] = [];
  const foreign: string[] = [];
  for (const url of new Set(urls)) {
    let host = '';
    try {
      host = new URL(url).host;
    } catch {
      // fall through to foreign
    }
    (host === site.host ? own : foreign).push(url);
  }
  return {
    payloads: chunk(own, maxPerPost).map((urlList) => ({
      host: site.host,
      key: site.key,
      keyLocation: site.keyLocation,
      urlList,
    })),
    foreign,
  };
}

export type IndexNowOutcome =
  | 'ok'
  | 'accepted'
  | 'bad-request'
  | 'forbidden'
  | 'unprocessable'
  | 'rate-limited'
  | 'server-error'
  | 'network-error'
  | 'unexpected';

export interface Classification {
  outcome: IndexNowOutcome;
  /** Success from our point of view (URLs need not be resent). */
  delivered: boolean;
  /** Keep the URLs and try again next run. */
  keepPending: boolean;
  message: string;
}

/** Interpret an IndexNow response status per the protocol documentation. */
export function classifyIndexNow(status: number | undefined): Classification {
  switch (true) {
    case status === undefined:
      return {
        outcome: 'network-error',
        delivered: false,
        keepPending: true,
        message: 'No response (network error); will retry next run',
      };
    case status === 200:
      return { outcome: 'ok', delivered: true, keepPending: false, message: 'OK: URLs submitted' };
    case status === 202:
      return {
        outcome: 'accepted',
        delivered: true,
        keepPending: false,
        message: 'Accepted: URLs received, key validation pending',
      };
    case status === 400:
      return {
        outcome: 'bad-request',
        delivered: false,
        keepPending: false,
        message: 'Bad request: invalid format; not retried',
      };
    case status === 403:
      return {
        outcome: 'forbidden',
        delivered: false,
        keepPending: true,
        message: 'Forbidden: key not valid (key file missing or wrong); will retry next run',
      };
    case status === 422:
      return {
        outcome: 'unprocessable',
        delivered: false,
        keepPending: false,
        message: "Unprocessable: URLs don't belong to the host or key mismatch; not retried",
      };
    case status === 429:
      return {
        outcome: 'rate-limited',
        delivered: false,
        keepPending: true,
        message: 'Too many requests: still rate-limited after retries; will retry next run',
      };
    case status! >= 500:
      return {
        outcome: 'server-error',
        delivered: false,
        keepPending: true,
        message: `Server error ${status} after retries; will retry next run`,
      };
    default:
      return {
        outcome: 'unexpected',
        delivered: false,
        keepPending: true,
        message: `Unexpected HTTP ${status}; will retry next run`,
      };
  }
}

export interface BatchResult {
  batch: number;
  urls: number;
  status: number | null;
  attempts: number;
  outcome: IndexNowOutcome | 'dry-run';
  message: string;
  responseBody?: string;
  /** URLs to carry over to the next run. */
  pending: string[];
}

export async function submitIndexNow(
  rt: Runtime,
  payloads: IndexNowPayload[],
  options: {
    endpoint: string;
    dryRun: boolean;
    retry?: { attempts?: number; baseDelayMs?: number; maxDelayMs?: number };
  },
): Promise<BatchResult[]> {
  const results: BatchResult[] = [];
  for (const [index, payload] of payloads.entries()) {
    const batch = index + 1;
    if (options.dryRun) {
      results.push({
        batch,
        urls: payload.urlList.length,
        status: null,
        attempts: 0,
        outcome: 'dry-run',
        message: 'Dry run: not sent',
        pending: [],
      });
      continue;
    }
    const result = await requestWithRetry(
      rt,
      options.endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'User-Agent': USER_AGENT },
        body: JSON.stringify(payload),
      },
      { attempts: 4, baseDelayMs: 15_000, maxDelayMs: 120_000, ...options.retry },
    );
    const status = result.response?.status;
    const verdict = classifyIndexNow(status);
    results.push({
      batch,
      urls: payload.urlList.length,
      status: status ?? null,
      attempts: result.attempts,
      outcome: verdict.outcome,
      message: result.error ? `${verdict.message} (${result.error})` : verdict.message,
      responseBody: result.body || undefined,
      pending: verdict.keepPending ? payload.urlList : [],
    });
    // A bad key will fail every batch the same way; do not hammer the endpoint.
    if (verdict.outcome === 'forbidden' || verdict.outcome === 'rate-limited') {
      for (const rest of payloads.slice(index + 1)) {
        results.push({
          batch: results.length + 1,
          urls: rest.urlList.length,
          status: null,
          attempts: 0,
          outcome: verdict.outcome,
          message: 'Not attempted after the previous batch failed; will retry next run',
          pending: rest.urlList,
        });
      }
      break;
    }
  }
  return results;
}

/** Confirm the live site serves the key file before submitting (avoids guaranteed 403s). */
export async function verifyLiveKey(
  rt: Runtime,
  keyLocation: string,
  key: string,
): Promise<{ ok: boolean; detail: string }> {
  try {
    const { status, body } = await getText(rt, keyLocation, { accept: 'text/plain' });
    if (status !== 200) return { ok: false, detail: `${keyLocation} returned HTTP ${status}` };
    if (body.toString('utf8').trim() !== key)
      return { ok: false, detail: `${keyLocation} does not contain the key` };
    return { ok: true, detail: `${keyLocation} serves the key` };
  } catch (error) {
    return {
      ok: false,
      detail: `${keyLocation} unreachable: ${error instanceof Error ? error.message : error}`,
    };
  }
}
