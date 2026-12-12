/**
 * Wait until the live site serves the commit we expect, using the /api/status fingerprint.
 * When the fingerprint has no SHA (route not deployed yet, or the build environment did not expose
 * one), fall back to a bounded wait; the caller then checks sitemap freshness instead.
 */
import { spawnSync } from 'node:child_process';
import { getText, type Runtime } from './runtime';

export interface Fingerprint {
  commit: string | null;
  builtAt: string | null;
  activeJobs: number | null;
}

export type FingerprintRead =
  { kind: 'ok'; fingerprint: Fingerprint } | { kind: 'unavailable'; detail: string };

const SHA = /^[0-9a-f]{7,40}$/i;
const MAX_POLLS = 500;

export async function readFingerprint(rt: Runtime, statusUrl: string): Promise<FingerprintRead> {
  try {
    // Cache-buster: never let an edge cache hand back the previous deploy's fingerprint.
    const url = `${statusUrl}${statusUrl.includes('?') ? '&' : '?'}t=${rt.now()}`;
    const { status, body } = await getText(rt, url, {
      accept: 'application/json',
      timeoutMs: 15_000,
    });
    if (status !== 200) return { kind: 'unavailable', detail: `HTTP ${status}` };
    const data = JSON.parse(body.toString('utf8')) as Record<string, unknown>;
    return {
      kind: 'ok',
      fingerprint: {
        commit:
          typeof data.commit === 'string' && SHA.test(data.commit)
            ? data.commit.toLowerCase()
            : null,
        builtAt: typeof data.builtAt === 'string' ? data.builtAt : null,
        activeJobs: typeof data.activeJobs === 'number' ? data.activeJobs : null,
      },
    };
  } catch (error) {
    return { kind: 'unavailable', detail: error instanceof Error ? error.message : String(error) };
  }
}

/** `git merge-base --is-ancestor`; false whenever git or the history is unavailable. */
export function gitIsAncestor(ancestor: string, descendant: string): boolean {
  if (!SHA.test(ancestor) || !SHA.test(descendant)) return false;
  const result = spawnSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], {
    stdio: 'ignore',
  });
  return result.status === 0;
}

const sameCommit = (a: string, b: string) => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x.length <= y.length ? y.startsWith(x) : x.startsWith(y);
};

export interface DeployCheck {
  /**
   * matched: live commit is the expected one (or a newer descendant).
   * fallback: no SHA was available; waited a bounded time instead.
   * timeout: a different commit stayed live; continuing with whatever is live.
   * skipped: no expected commit given or waiting disabled.
   */
  mode: 'matched' | 'fallback' | 'timeout' | 'skipped';
  expected: string | null;
  live: Fingerprint | null;
  polls: number;
  waitedMs: number;
  message: string;
}

export interface WaitOptions {
  statusUrl: string;
  expectedSha: string | null;
  wait: boolean;
  timeoutMs: number;
  fallbackWaitMs: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  isAncestor?: (ancestor: string, descendant: string) => boolean;
}

export async function waitForDeploy(rt: Runtime, options: WaitOptions): Promise<DeployCheck> {
  const start = rt.now();
  const expected = options.expectedSha?.toLowerCase() || null;
  const isAncestor = options.isAncestor ?? gitIsAncestor;
  let delay = options.initialDelayMs ?? 15_000;
  const maxDelay = options.maxDelayMs ?? 60_000;
  let polls = 0;
  let live: Fingerprint | null = null;
  let lastDetail = '';

  const poll = async () => {
    polls++;
    const read = await readFingerprint(rt, options.statusUrl);
    if (read.kind === 'ok') live = read.fingerprint;
    else lastDetail = read.detail;
    return read;
  };

  if (!expected || !options.wait) {
    await poll();
    return {
      mode: 'skipped',
      expected,
      live,
      polls,
      waitedMs: 0,
      message: !expected
        ? 'No expected commit given; using whatever is live now'
        : 'Waiting disabled (--no-wait); using whatever is live now',
    };
  }

  // Poll until the deadline. Once the fingerprint has shown no SHA, the deadline shrinks to the
  // bounded fallback wait, but we keep polling in case the new deploy (with a SHA) goes live.
  let deadline = start + options.timeoutMs;
  let fallback = false;
  for (;;) {
    const read = await poll();
    const commit = read.kind === 'ok' ? read.fingerprint.commit : null;
    if (commit) {
      if (sameCommit(commit, expected)) {
        return {
          mode: 'matched',
          expected,
          live,
          polls,
          waitedMs: rt.now() - start,
          message: `Live site serves the expected commit ${expected.slice(0, 12)}`,
        };
      }
      if (isAncestor(expected, commit)) {
        return {
          mode: 'matched',
          expected,
          live,
          polls,
          waitedMs: rt.now() - start,
          message: `Live site serves ${commit.slice(0, 12)}, which already contains ${expected.slice(0, 12)}`,
        };
      }
    } else if (!fallback) {
      fallback = true;
      deadline = Math.min(deadline, start + options.fallbackWaitMs);
    }
    const remaining = deadline - rt.now();
    // The poll cap is a backstop in case the clock does not advance (it always does in production).
    if (remaining <= 0 || polls >= MAX_POLLS) break;
    await rt.sleep(Math.min(delay, remaining));
    delay = Math.min(maxDelay, Math.round(delay * 1.5));
  }

  const waitedMs = rt.now() - start;
  const minutes = (waitedMs / 60_000).toFixed(1);
  const liveCommit = (live as Fingerprint | null)?.commit;
  if (liveCommit) {
    return {
      mode: 'timeout',
      expected,
      live,
      polls,
      waitedMs,
      message: `Expected commit ${expected.slice(0, 12)} was not live after ${minutes} min (live: ${liveCommit.slice(0, 12)}); notifying for what is live, the next run catches the rest`,
    };
  }
  return {
    mode: 'fallback',
    expected,
    live,
    polls,
    waitedMs,
    message: `Live site does not report a commit SHA (${live ? 'fingerprint has no SHA' : `fingerprint unavailable: ${lastDetail}`}); waited ${minutes} min instead and checked sitemap freshness`,
  };
}
