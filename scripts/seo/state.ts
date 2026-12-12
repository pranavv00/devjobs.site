/**
 * Diff state persisted between runs (the workflow stores it as an artifact).
 * Missing, corrupt or foreign state is treated as "lost": the run degrades to first-run rules.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Snapshot } from './diff';

export type GoogleAction = 'URL_UPDATED' | 'URL_DELETED';

export interface GoogleQueueItem {
  url: string;
  type: GoogleAction;
  lastmod: string | null;
  queuedAt: string;
}

export interface PendingUrl {
  url: string;
  since: string;
  reason: string;
}

export interface NotifyState {
  version: 1;
  site: string;
  savedAt: string;
  liveCommit: string | null;
  urls: Snapshot;
  /** IndexNow submissions that failed transiently; retried next run. */
  indexnowPending: PendingUrl[];
  google: {
    queue: GoogleQueueItem[];
    /** Publish calls made on `day` (America/Los_Angeles, when Google's quota resets). */
    usage: { day: string; count: number };
  };
}

export type LoadedState =
  { state: NotifyState; problem?: undefined } | { state: null; problem: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateState(value: unknown, site: string): LoadedState {
  if (!isRecord(value) || value.version !== 1)
    return { state: null, problem: 'unknown state format' };
  if (value.site !== site)
    return { state: null, problem: `state belongs to ${String(value.site)}` };
  if (!isRecord(value.urls)) return { state: null, problem: 'state has no URL snapshot' };
  for (const lastmod of Object.values(value.urls)) {
    if (lastmod !== null && typeof lastmod !== 'string') {
      return { state: null, problem: 'state URL snapshot is malformed' };
    }
  }
  const google = isRecord(value.google) ? value.google : {};
  const usage = isRecord(google.usage) ? google.usage : {};
  return {
    state: {
      version: 1,
      site,
      savedAt: typeof value.savedAt === 'string' ? value.savedAt : '',
      liveCommit: typeof value.liveCommit === 'string' ? value.liveCommit : null,
      urls: value.urls as Snapshot,
      indexnowPending: Array.isArray(value.indexnowPending)
        ? (value.indexnowPending as PendingUrl[]).filter(
            (p) => isRecord(p) && typeof p.url === 'string',
          )
        : [],
      google: {
        queue: Array.isArray(google.queue)
          ? (google.queue as GoogleQueueItem[]).filter(
              (q) =>
                isRecord(q) &&
                typeof q.url === 'string' &&
                (q.type === 'URL_UPDATED' || q.type === 'URL_DELETED'),
            )
          : [],
        usage: {
          day: typeof usage.day === 'string' ? usage.day : '',
          count: typeof usage.count === 'number' ? usage.count : 0,
        },
      },
    },
  };
}

export async function loadState(path: string, site: string): Promise<LoadedState> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return {
      state: null,
      problem:
        code === 'ENOENT'
          ? 'no saved state (first run or state lost)'
          : `unreadable state: ${code}`,
    };
  }
  try {
    return validateState(JSON.parse(text), site);
  } catch {
    return { state: null, problem: 'saved state is not valid JSON' };
  }
}

/** Write atomically so an interrupted run can never leave half a state file behind. */
export async function saveState(path: string, state: NotifyState): Promise<void> {
  await ensureDir(dirname(path));
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(state));
  await rename(temp, path);
}

/** Create a working directory that ignores itself, so local runs never show up in `git status`. */
export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  if (dir.endsWith('.seo-state')) await writeFile(join(dir, '.gitignore'), '*\n');
}
