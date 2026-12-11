import test from 'node:test';
import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Runtime } from '../scripts/seo/runtime';
import { ConfigError, SiteError } from '../scripts/seo/runtime';
import { pageType, parseSitemapXml, readLiveSitemap } from '../scripts/seo/sitemap';
import { diffSnapshots, isSuspiciousShrink, sameLastmod } from '../scripts/seo/diff';
import {
  INDEXNOW_MAX_URLS,
  buildPayloads,
  classifyIndexNow,
  loadIndexNowKey,
  submitIndexNow,
} from '../scripts/seo/indexnow';
import {
  PUBLISH_URL,
  TOKEN_URL,
  buildJwt,
  eligibility,
  getAccessToken,
  parseServiceAccount,
  prepareQueue,
  quotaDay,
  remainingBudget,
  runGoogle,
} from '../scripts/seo/google';
import { hasJobPosting, hasNoindex, type PageInspection } from '../scripts/seo/pages';
import { waitForDeploy } from '../scripts/seo/deploy';
import { loadState } from '../scripts/seo/state';
import type { GoogleQueueItem } from '../scripts/seo/state';
import { EXIT, main, parseOptions, run, type Options } from '../scripts/seo/run';

// ---------------------------------------------------------------------------------------------
// Test doubles: a routed fetch mock that records every request, and an instant fake clock.

type Route = (url: URL, init: RequestInit) => Response | Promise<Response>;
interface Call {
  method: string;
  url: string;
  body?: string;
  headers: Record<string, string>;
}

function mockRuntime(
  routes: Record<string, Route | Route[]>,
  start = Date.parse('2026-12-11T12:00:00Z'),
) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  let clock = start;
  const counters = new Map<string, number>();
  const rt: Runtime = {
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    log: (line) => logs.push(line),
    fetch: async (input, init = {}) => {
      const url = new URL(input);
      const method = (init.method ?? 'GET').toUpperCase();
      calls.push({
        method,
        url: url.href,
        body: typeof init.body === 'string' ? init.body : undefined,
        headers: Object.fromEntries(new Headers(init.headers).entries()),
      });
      const key = `${method} ${url.origin}${url.pathname}`;
      const route = routes[key] ?? routes[`* ${url.origin}${url.pathname}`] ?? routes['*'];
      if (!route) throw new Error(`unrouted request ${key}`);
      if (Array.isArray(route)) {
        const n = counters.get(key) ?? 0;
        counters.set(key, n + 1);
        return route[Math.min(n, route.length - 1)](url, init);
      }
      return route(url, init);
    },
  };
  return { rt, calls, sleeps, logs, advance: (ms: number) => (clock += ms) };
}

const xml =
  (body: string, status = 200) =>
  () =>
    new Response(body, { status, headers: { 'content-type': 'application/xml' } });
const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });
const status =
  (code: number, body = '') =>
  () =>
    new Response(body, { status: code });
const html =
  (body: string, code = 200, headers: Record<string, string> = {}) =>
  () =>
    new Response(body, { status: code, headers: { 'content-type': 'text/html', ...headers } });

const SITE = 'https://www.devjobs.site';
const KEY = '0123456789abcdef0123456789abcdef';

function urlset(entries: [string, string | null][]) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map(([loc, lastmod]) => `<url>\n<loc>${loc}</loc>${lastmod ? `\n<lastmod>${lastmod}</lastmod>` : ''}\n</url>`).join('\n')}
</urlset>`;
}

const JOB_PAGE = `<html><head><meta name="robots" content="index, follow"></head><body>
<script type="application/ld+json">[{"@context":"https://schema.org","@type":"BreadcrumbList"},{"@context":"https://schema.org","@type":"JobPosting","title":"x"}]</script></body></html>`;
const PLAIN_PAGE = `<html><head><meta name="robots" content="index, follow"></head><body>
<script type="application/ld+json">[{"@context":"https://schema.org","@type":"BreadcrumbList"}]</script></body></html>`;
const NOINDEX_PAGE = `<html><head><meta content="noindex" name="robots"></head><body></body></html>`;

// ---------------------------------------------------------------------------------------------
// Sitemap parsing

test('parses a plain urlset with entities, CDATA, missing lastmod and image extensions', () => {
  const parsed = parseSitemapXml(`<?xml version="1.0"?>
<!-- <url><loc>https://ignored.example/</loc></url> -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url><loc>https://www.devjobs.site/jobs/a?x=1&amp;y=2</loc><lastmod>2026-12-10T02:23:10.000Z</lastmod>
    <image:image><image:loc>https://cdn.example/img.png</image:loc></image:image></url>
  <url><loc><![CDATA[https://www.devjobs.site/about]]></loc></url>
</urlset>`);
  assert.equal(parsed.kind, 'urlset');
  assert.deepEqual(parsed.kind === 'urlset' && parsed.entries, [
    { loc: 'https://www.devjobs.site/jobs/a?x=1&y=2', lastmod: '2026-12-10T02:23:10.000Z' },
    { loc: 'https://www.devjobs.site/about', lastmod: null },
  ]);
});

test('parses a sitemap index and rejects non-sitemaps', () => {
  const parsed = parseSitemapXml(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<sitemap><loc>https://www.devjobs.site/sitemaps/jobs.xml</loc><lastmod>2026-12-10</lastmod></sitemap>
<sitemap><loc>https://www.devjobs.site/sitemaps/pages.xml</loc></sitemap></sitemapindex>`);
  assert.equal(parsed.kind, 'index');
  assert.deepEqual(parsed.kind === 'index' && parsed.sitemaps.map((s) => s.loc), [
    'https://www.devjobs.site/sitemaps/jobs.xml',
    'https://www.devjobs.site/sitemaps/pages.xml',
  ]);
  assert.throws(() => parseSitemapXml('<html><body>Oops</body></html>'), SiteError);
});

test('reads a one-level sitemap index, including a gzipped child, and merges duplicates', async () => {
  const { rt } = mockRuntime({
    [`GET ${SITE}/sitemap.xml`]:
      xml(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>${SITE}/sitemaps/jobs.xml.gz</loc></sitemap>
      <sitemap><loc>${SITE}/sitemaps/pages.xml</loc></sitemap></sitemapindex>`),
    [`GET ${SITE}/sitemaps/jobs.xml.gz`]: () =>
      new Response(
        gzipSync(
          urlset([
            [`${SITE}/jobs/a`, '2026-12-10T00:00:00Z'],
            [`${SITE}/jobs/b`, '2026-12-09T00:00:00Z'],
          ]),
        ),
      ),
    [`GET ${SITE}/sitemaps/pages.xml`]: xml(
      urlset([
        [`${SITE}/`, null],
        [`${SITE}/jobs/a`, '2026-12-11T00:00:00Z'],
      ]),
    ),
  });
  const live = await readLiveSitemap(rt, `${SITE}/sitemap.xml`);
  assert.equal(live.shape, 'index');
  assert.equal(live.children.length, 2);
  assert.deepEqual(Object.fromEntries(live.urls), {
    [`${SITE}/jobs/a`]: '2026-12-11T00:00:00Z',
    [`${SITE}/jobs/b`]: '2026-12-09T00:00:00Z',
    [`${SITE}/`]: null,
  });
  assert.match(live.warnings.join(), /1 duplicate/);
});

test('a failing or nested child sitemap aborts the read instead of looking like removals', async () => {
  const index = xml(
    `<sitemapindex><sitemap><loc>${SITE}/a.xml</loc></sitemap><sitemap><loc>${SITE}/b.xml</loc></sitemap></sitemapindex>`,
  );
  const failing = mockRuntime({
    [`GET ${SITE}/sitemap.xml`]: index,
    [`GET ${SITE}/a.xml`]: xml(urlset([[`${SITE}/x`, null]])),
    [`GET ${SITE}/b.xml`]: status(503),
  });
  await assert.rejects(
    readLiveSitemap(failing.rt, `${SITE}/sitemap.xml`),
    /b\.xml returned HTTP 503/,
  );
  const nested = mockRuntime({
    [`GET ${SITE}/sitemap.xml`]: index,
    [`GET ${SITE}/a.xml`]: index,
  });
  await assert.rejects(readLiveSitemap(nested.rt, `${SITE}/sitemap.xml`), /nested sitemap index/);
});

test('classifies URLs by page type', () => {
  assert.equal(pageType(`${SITE}/jobs/react-dev-acme-1234`), 'job');
  assert.equal(pageType(`${SITE}/jobs`), 'page');
  assert.equal(pageType(`${SITE}/q/react-remote-jobs`), 'landing');
  assert.equal(pageType(`${SITE}/companies/acme`), 'company');
  assert.equal(pageType(`${SITE}/about`), 'page');
});

// ---------------------------------------------------------------------------------------------
// Diffing, first run and lost state

test('lastmod comparison ignores format-only changes and metadata appearing or disappearing', () => {
  assert.ok(sameLastmod('2026-12-10', '2026-12-10T05:00:00.000Z'));
  assert.ok(sameLastmod('2026-12-10T02:00:00Z', '2026-12-10T02:00:00.000Z'));
  assert.ok(sameLastmod(null, '2026-12-10'));
  assert.ok(sameLastmod('2026-12-10', null));
  assert.ok(!sameLastmod('2026-12-10T02:00:00Z', '2026-12-10T03:00:00Z'));
  assert.ok(!sameLastmod('2026-12-09', '2026-12-10T03:00:00Z'));
});

test('diffs added, updated and removed URLs against the previous run', () => {
  const previous = {
    [`${SITE}/jobs/kept`]: '2026-12-01T00:00:00Z',
    [`${SITE}/jobs/changed`]: '2026-12-01T00:00:00Z',
    [`${SITE}/jobs/gone`]: '2026-11-01T00:00:00Z',
    [`${SITE}/q/gone-landing`]: null,
  };
  const current = new Map<string, string | null>([
    [`${SITE}/jobs/kept`, '2026-12-01T00:00:00.000Z'],
    [`${SITE}/jobs/changed`, '2026-12-05T00:00:00Z'],
    [`${SITE}/jobs/new-old`, '2026-12-02T00:00:00Z'],
    [`${SITE}/jobs/new-recent`, '2026-12-10T00:00:00Z'],
    [`${SITE}/companies/acme`, null],
  ]);
  const diff = diffSnapshots(previous, current, {
    now: Date.parse('2026-12-11T00:00:00Z'),
    firstRunWindowHours: 48,
  });
  assert.equal(diff.baseline, 'previous-run');
  assert.deepEqual(
    diff.added.map((c) => c.url),
    [`${SITE}/jobs/new-recent`, `${SITE}/jobs/new-old`, `${SITE}/companies/acme`],
  );
  assert.deepEqual(
    diff.updated.map((c) => [c.url, c.previousLastmod]),
    [[`${SITE}/jobs/changed`, '2026-12-01T00:00:00Z']],
  );
  assert.deepEqual(
    diff.removed.map((c) => [c.url, c.type]),
    [
      [`${SITE}/jobs/gone`, 'job'],
      [`${SITE}/q/gone-landing`, 'landing'],
    ],
  );
});

test('first run never mass-submits: only recent lastmods are new and nothing is removed', () => {
  const current = new Map<string, string | null>([
    [`${SITE}/`, null],
    [`${SITE}/jobs/old`, '2026-11-20T00:00:00Z'],
    [`${SITE}/jobs/recent`, '2026-12-10T12:00:00Z'],
    [`${SITE}/jobs/date-only-recent`, '2026-12-10'],
    [`${SITE}/jobs/garbage`, 'not-a-date'],
  ]);
  const diff = diffSnapshots(null, current, {
    now: Date.parse('2026-12-11T12:00:00Z'),
    firstRunWindowHours: 48,
  });
  assert.equal(diff.baseline, 'first-run');
  assert.deepEqual(
    diff.added.map((c) => c.url),
    [`${SITE}/jobs/recent`, `${SITE}/jobs/date-only-recent`],
  );
  assert.equal(diff.updated.length, 0);
  assert.equal(diff.removed.length, 0);
  assert.equal(diff.baselinedWithoutSubmitting, 3);
});

test('lost, corrupt or foreign state loads as "no state"', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'seo-state-'));
  assert.match(
    (await loadState(join(dir, 'missing.json'), SITE)).problem ?? '',
    /first run or state lost/,
  );
  await writeFile(join(dir, 'corrupt.json'), '{"version":1,"urls":');
  assert.match((await loadState(join(dir, 'corrupt.json'), SITE)).problem ?? '', /not valid JSON/);
  await writeFile(
    join(dir, 'other.json'),
    JSON.stringify({ version: 1, site: 'https://elsewhere.example', urls: {} }),
  );
  assert.match((await loadState(join(dir, 'other.json'), SITE)).problem ?? '', /belongs to/);
  await writeFile(
    join(dir, 'ok.json'),
    JSON.stringify({ version: 1, site: SITE, urls: { [`${SITE}/`]: null } }),
  );
  const ok = await loadState(join(dir, 'ok.json'), SITE);
  assert.deepEqual(ok.state?.urls, { [`${SITE}/`]: null });
  assert.deepEqual(ok.state?.google, { queue: [], usage: { day: '', count: 0 } });
});

test('a sitemap that lost over half its URLs is treated as suspicious', () => {
  assert.ok(isSuspiciousShrink(5800, 3000));
  assert.ok(!isSuspiciousShrink(5800, 800));
  assert.ok(!isSuspiciousShrink(50, 40), 'tiny sitemaps are exempt');
});

// ---------------------------------------------------------------------------------------------
// IndexNow

test('batches IndexNow payloads at the 10,000 URL limit and separates foreign hosts', () => {
  const urls = Array.from({ length: 25_001 }, (_, i) => `${SITE}/jobs/${i}`);
  const { payloads, foreign } = buildPayloads(
    [...urls, urls[0], 'https://other.example/x', 'not a url'],
    { host: 'www.devjobs.site', key: KEY, keyLocation: `${SITE}/${KEY}.txt` },
  );
  assert.equal(INDEXNOW_MAX_URLS, 10_000);
  assert.deepEqual(
    payloads.map((p) => p.urlList.length),
    [10_000, 10_000, 5_001],
  );
  assert.deepEqual(Object.keys(payloads[0]), ['host', 'key', 'keyLocation', 'urlList']);
  assert.equal(payloads[0].keyLocation, `${SITE}/${KEY}.txt`);
  assert.deepEqual(foreign, ['https://other.example/x', 'not a url']);
});

test('classifies every documented IndexNow response distinctly', () => {
  const table = Object.fromEntries(
    [200, 202, 400, 403, 422, 429, 503, 418].map((s) => [s, classifyIndexNow(s)]),
  );
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(table).map(([s, c]) => [s, [c.outcome, c.delivered, c.keepPending]]),
    ),
    {
      200: ['ok', true, false],
      202: ['accepted', true, false],
      400: ['bad-request', false, false],
      403: ['forbidden', false, true],
      422: ['unprocessable', false, false],
      429: ['rate-limited', false, true],
      503: ['server-error', false, true],
      418: ['unexpected', false, true],
    },
  );
  assert.equal(classifyIndexNow(undefined).outcome, 'network-error');
});

test('IndexNow retries 429 and 5xx with backoff, honoring Retry-After', async () => {
  const { rt, calls, sleeps } = mockRuntime({
    'POST https://api.indexnow.org/indexnow': [
      () => new Response('slow down', { status: 429, headers: { 'retry-after': '7' } }),
      status(502),
      status(202),
    ],
  });
  const payload = {
    host: 'www.devjobs.site',
    key: KEY,
    keyLocation: `${SITE}/${KEY}.txt`,
    urlList: [`${SITE}/a`],
  };
  const [result] = await submitIndexNow(rt, [payload], {
    endpoint: 'https://api.indexnow.org/indexnow',
    dryRun: false,
    retry: { baseDelayMs: 1000, maxDelayMs: 60_000 },
  });
  assert.equal(result.outcome, 'accepted');
  assert.equal(result.attempts, 3);
  assert.deepEqual(sleeps, [7000, 2000]);
  assert.deepEqual(JSON.parse(calls[0].body ?? ''), payload);
  assert.equal(calls[0].headers['content-type'], 'application/json; charset=utf-8');
});

test('IndexNow 403 stops further batches and keeps every URL pending; 422 drops the batch', async () => {
  const payloads = [1, 2, 3].map((n) => ({
    host: 'www.devjobs.site',
    key: KEY,
    keyLocation: `${SITE}/${KEY}.txt`,
    urlList: [`${SITE}/${n}`],
  }));
  const forbidden = mockRuntime({ 'POST https://api.indexnow.org/indexnow': status(403) });
  const results = await submitIndexNow(forbidden.rt, payloads, {
    endpoint: 'https://api.indexnow.org/indexnow',
    dryRun: false,
  });
  assert.equal(forbidden.calls.length, 1, 'only the first batch is attempted');
  assert.deepEqual(
    results.flatMap((r) => r.pending),
    [`${SITE}/1`, `${SITE}/2`, `${SITE}/3`],
  );

  const unprocessable = mockRuntime({ 'POST https://api.indexnow.org/indexnow': status(422) });
  const [bad] = await submitIndexNow(unprocessable.rt, payloads.slice(0, 1), {
    endpoint: 'https://api.indexnow.org/indexnow',
    dryRun: false,
  });
  assert.equal(bad.outcome, 'unprocessable');
  assert.deepEqual(bad.pending, []);
  assert.equal(unprocessable.calls.length, 1, '4xx other than 429 is not retried');
});

test('the IndexNow key has a single source of truth: the committed public/{key}.txt', async () => {
  const repoKey = await loadIndexNowKey(join(process.cwd(), 'public'));
  assert.match(repoKey.key, /^[0-9a-f]{32}$/);
  assert.equal((await readFile(repoKey.file, 'utf8')).trim(), repoKey.key);

  const dir = await mkdtemp(join(tmpdir(), 'seo-key-'));
  await assert.rejects(loadIndexNowKey(dir), ConfigError);
  await writeFile(join(dir, `${KEY}.txt`), 'something else');
  await assert.rejects(loadIndexNowKey(dir), ConfigError, 'content must match the file name');
});

// ---------------------------------------------------------------------------------------------
// Google Indexing API

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  client_email: 'indexer@example-project.iam.gserviceaccount.com',
  private_key: privateKey,
  private_key_id: 'kid-1',
});

test('builds an RS256 service-account JWT that verifies with the public key', () => {
  const account = parseServiceAccount(SERVICE_ACCOUNT);
  const jwt = buildJwt(account, 1_800_000_000);
  const [header, claims, signature] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url').toString()), {
    alg: 'RS256',
    typ: 'JWT',
    kid: 'kid-1',
  });
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url').toString()), {
    iss: 'indexer@example-project.iam.gserviceaccount.com',
    scope: 'https://www.googleapis.com/auth/indexing',
    aud: 'https://oauth2.googleapis.com/token',
    iat: 1_800_000_000,
    exp: 1_800_003_600,
  });
  const verifier = createVerify('RSA-SHA256').update(`${header}.${claims}`);
  assert.ok(verifier.verify(publicKey, Buffer.from(signature, 'base64url')));
});

test('exchanges the JWT for an access token with the jwt-bearer grant', async () => {
  const { rt, calls } = mockRuntime({
    [`POST ${TOKEN_URL}`]: json({ access_token: 'ya29.token', expires_in: 3600 }),
  });
  const result = await getAccessToken(rt, parseServiceAccount(SERVICE_ACCOUNT));
  assert.deepEqual(result, { token: 'ya29.token' });
  const form = new URLSearchParams(calls[0].body);
  assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  assert.equal(form.get('assertion')?.split('.').length, 3);

  const denied = mockRuntime({ [`POST ${TOKEN_URL}`]: json({ error: 'invalid_grant' }, 400) });
  assert.match(
    JSON.stringify(await getAccessToken(denied.rt, parseServiceAccount(SERVICE_ACCOUNT))),
    /HTTP 400/,
  );
});

test('malformed service-account secrets are configuration errors', () => {
  assert.throws(() => parseServiceAccount('not json'), ConfigError);
  assert.throws(() => parseServiceAccount('{"type":"authorized_user"}'), ConfigError);
  assert.throws(() => parseServiceAccount('{"client_email":"a@b.c"}'), /private_key/);
});

const item = (
  url: string,
  type: GoogleQueueItem['type'],
  lastmod: string | null,
  queuedAt = '2026-12-11T00:00:00Z',
): GoogleQueueItem => ({
  url,
  type,
  lastmod,
  queuedAt,
});

test('queue prioritises newest postings, then removals oldest first; newest instruction wins', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  const { queue, expired } = prepareQueue(
    [
      item(`${SITE}/jobs/old-delete`, 'URL_DELETED', null, '2026-12-05T00:00:00Z'),
      item(`${SITE}/jobs/flip`, 'URL_DELETED', null, '2026-12-06T00:00:00Z'),
      item(`${SITE}/jobs/ancient`, 'URL_UPDATED', '2026-11-01T00:00:00Z', '2026-11-20T00:00:00Z'),
      item(
        `${SITE}/jobs/older-post`,
        'URL_UPDATED',
        '2026-12-01T00:00:00Z',
        '2026-12-02T00:00:00Z',
      ),
    ],
    [
      item(`${SITE}/jobs/newest-post`, 'URL_UPDATED', '2026-12-11T00:00:00Z'),
      item(`${SITE}/jobs/flip`, 'URL_UPDATED', '2026-12-10T00:00:00Z'),
      item(`${SITE}/jobs/new-delete`, 'URL_DELETED', null, '2026-12-11T00:00:00Z'),
    ],
    now,
  );
  assert.deepEqual(
    queue.map((q) => `${q.type} ${q.url.split('/').pop()}`),
    [
      'URL_UPDATED newest-post',
      'URL_UPDATED flip',
      'URL_UPDATED older-post',
      'URL_DELETED old-delete',
      'URL_DELETED new-delete',
    ],
  );
  assert.equal(expired, 1, 'items queued more than 14 days ago are dropped');
});

test('Google eligibility requires JobPosting for updates and 404/410/noindex for deletions', () => {
  const page = (p: Partial<PageInspection>): PageInspection => ({
    url: 'u',
    status: 200,
    noindex: false,
    jobPosting: false,
    ...p,
  });
  assert.equal(eligibility('URL_UPDATED', page({ jobPosting: true })).verdict, 'send');
  assert.match(JSON.stringify(eligibility('URL_UPDATED', page({}))), /no JobPosting/);
  assert.match(
    JSON.stringify(eligibility('URL_UPDATED', page({ jobPosting: true, noindex: true }))),
    /noindex/,
  );
  assert.equal(eligibility('URL_DELETED', page({ status: 404 })).verdict, 'send');
  assert.equal(eligibility('URL_DELETED', page({ status: 410 })).verdict, 'send');
  assert.equal(eligibility('URL_DELETED', page({ noindex: true })).verdict, 'send');
  assert.match(JSON.stringify(eligibility('URL_DELETED', page({}))), /live and indexable/);
  assert.equal(eligibility('URL_DELETED', page({ status: 503 })).verdict, 'retry-later');
  assert.equal(
    eligibility('URL_UPDATED', page({ status: null, error: 'timeout' })).verdict,
    'retry-later',
  );
});

test('detects JobPosting JSON-LD and noindex directives in pages and headers', () => {
  assert.ok(hasJobPosting(JOB_PAGE));
  assert.ok(
    hasJobPosting(
      '<script type="application/ld+json">{"@graph":[{"@type":["Thing","JobPosting"]}]}</script>',
    ),
  );
  assert.ok(!hasJobPosting(PLAIN_PAGE));
  assert.ok(!hasJobPosting('<script type="application/ld+json">{broken</script>'));
  assert.ok(hasNoindex(NOINDEX_PAGE, null));
  assert.ok(hasNoindex('<meta name="googlebot" content="none">', null));
  assert.ok(hasNoindex('', 'googlebot: noindex, nofollow'));
  assert.ok(!hasNoindex(JOB_PAGE, 'max-image-preview:large'));
});

function googleRoutes(pages: Record<string, () => Response>, publish: Route | Route[] = json({})) {
  const routes: Record<string, Route | Route[]> = {
    [`POST ${TOKEN_URL}`]: json({ access_token: 'token' }),
    [`POST ${PUBLISH_URL}`]: publish,
  };
  for (const [path, response] of Object.entries(pages)) routes[`GET ${SITE}${path}`] = response;
  return routes;
}

test('spends the daily budget on eligible pages only and carries the remainder over', async () => {
  const { rt, calls } = mockRuntime(
    googleRoutes({
      '/jobs/a': html(JOB_PAGE),
      '/jobs/b': html(PLAIN_PAGE),
      '/jobs/c': html(JOB_PAGE),
      '/jobs/d': html(JOB_PAGE),
      '/jobs/e': html(JOB_PAGE),
      '/jobs/gone': html('Not found', 404),
    }),
  );
  const queue = ['a', 'b', 'c', 'd', 'e'].map((s, i) =>
    item(`${SITE}/jobs/${s}`, 'URL_UPDATED', `2026-12-1${9 - i}T00:00:00Z`),
  );
  queue.push(item(`${SITE}/jobs/gone`, 'URL_DELETED', null));
  const result = await runGoogle(rt, {
    queue,
    budget: 2,
    dryRun: false,
    maxPageChecks: 100,
    concurrency: 2,
    inspect: (url) => import('../scripts/seo/pages').then((m) => m.inspectPage(rt, url)),
    token: () => getAccessToken(rt, parseServiceAccount(SERVICE_ACCOUNT)),
  });
  assert.deepEqual(
    result.calls.map((c) => [c.url.split('/').pop(), c.outcome]),
    [
      ['a', 'sent'],
      ['c', 'sent'],
    ],
  );
  assert.deepEqual(
    result.skipped.map((s) => [s.url.split('/').pop(), s.reason]),
    [['b', 'no JobPosting structured data']],
  );
  assert.deepEqual(
    result.queue.map((q) => q.url.split('/').pop()),
    ['d', 'e', 'gone'],
    'remainder carried in priority order',
  );
  assert.equal(result.used, 2);
  assert.match(result.stoppedBecause ?? '', /budget/);
  const publishes = calls.filter((c) => c.url === PUBLISH_URL);
  assert.deepEqual(JSON.parse(publishes[0].body ?? ''), {
    url: `${SITE}/jobs/a`,
    type: 'URL_UPDATED',
  });
  assert.equal(publishes[0].headers.authorization, 'Bearer token');
  assert.equal(calls.filter((c) => c.url === TOKEN_URL).length, 1, 'one token per run');
});

test('Google 429 stops the run and marks quota exhausted; 403 stops with the item kept', async () => {
  const pages = { '/jobs/a': html(JOB_PAGE), '/jobs/b': html(JOB_PAGE) };
  const queue = [
    item(`${SITE}/jobs/a`, 'URL_UPDATED', '2026-12-11T00:00:00Z'),
    item(`${SITE}/jobs/b`, 'URL_UPDATED', '2026-12-10T00:00:00Z'),
  ];
  for (const [code, pattern] of [
    [429, /quota/],
    [403, /Search Console/],
  ] as const) {
    const { rt } = mockRuntime(googleRoutes(pages, status(code)));
    const result = await runGoogle(rt, {
      queue,
      budget: 200,
      dryRun: false,
      maxPageChecks: 100,
      inspect: (url) => import('../scripts/seo/pages').then((m) => m.inspectPage(rt, url)),
      token: async () => ({ token: 't' }),
    });
    assert.match(result.stoppedBecause ?? '', pattern);
    assert.equal(result.quotaExhausted, code === 429);
    assert.deepEqual(
      result.queue.map((q) => q.url),
      queue.map((q) => q.url),
    );
    assert.equal(result.used, 0);
  }
});

test('budget is tracked per Pacific day, when Google resets the quota', () => {
  const lateUtc = Date.parse('2026-12-11T06:00:00Z'); // still Dec 10 in Los Angeles
  assert.equal(quotaDay(lateUtc), '2026-12-10');
  assert.equal(remainingBudget({ day: '2026-12-10', count: 150 }, 200, lateUtc), 50);
  assert.equal(remainingBudget({ day: '2026-12-09', count: 200 }, 200, lateUtc), 200);
  assert.equal(remainingBudget({ day: '2026-12-10', count: 999 }, 200, lateUtc), 0);
});

// ---------------------------------------------------------------------------------------------
// Waiting for the deploy

test('waits with backoff until the expected commit (or a descendant) is live', async () => {
  const expected = 'a'.repeat(40);
  const { rt, sleeps } = mockRuntime({
    [`GET ${SITE}/api/status`]: [
      json({ commit: 'b'.repeat(40) }),
      json({ commit: 'b'.repeat(40) }),
      json({ commit: expected, activeJobs: 10 }),
    ],
  });
  const check = await waitForDeploy(rt, {
    statusUrl: `${SITE}/api/status`,
    expectedSha: expected,
    wait: true,
    timeoutMs: 600_000,
    fallbackWaitMs: 60_000,
    initialDelayMs: 10_000,
    isAncestor: () => false,
  });
  assert.equal(check.mode, 'matched');
  assert.equal(check.polls, 3);
  assert.deepEqual(sleeps, [10_000, 15_000]);

  const newer = mockRuntime({ [`GET ${SITE}/api/status`]: json({ commit: 'c'.repeat(40) }) });
  const descendant = await waitForDeploy(newer.rt, {
    statusUrl: `${SITE}/api/status`,
    expectedSha: expected,
    wait: true,
    timeoutMs: 600_000,
    fallbackWaitMs: 60_000,
    isAncestor: (a, d) => a === expected && d === 'c'.repeat(40),
  });
  assert.equal(descendant.mode, 'matched');
  assert.match(descendant.message, /already contains/);
});

test('falls back to a bounded wait when no SHA is available, and times out on a stale commit', async () => {
  const { rt } = mockRuntime({ [`GET ${SITE}/api/status`]: status(404) });
  const fallback = await waitForDeploy(rt, {
    statusUrl: `${SITE}/api/status`,
    expectedSha: 'a'.repeat(40),
    wait: true,
    timeoutMs: 1_200_000,
    fallbackWaitMs: 120_000,
    isAncestor: () => false,
  });
  assert.equal(fallback.mode, 'fallback');
  assert.equal(fallback.waitedMs, 120_000, 'bounded by the fallback wait, not the full timeout');

  const stale = mockRuntime({ [`GET ${SITE}/api/status`]: json({ commit: 'b'.repeat(40) }) });
  const timeout = await waitForDeploy(stale.rt, {
    statusUrl: `${SITE}/api/status`,
    expectedSha: 'a'.repeat(40),
    wait: true,
    timeoutMs: 300_000,
    fallbackWaitMs: 60_000,
    isAncestor: () => false,
  });
  assert.equal(timeout.mode, 'timeout');
  assert.equal(timeout.waitedMs, 300_000);
});

// ---------------------------------------------------------------------------------------------
// End to end through run(): dry run, live run, idempotent re-run, safety guards

async function workspace() {
  const dir = await mkdtemp(join(tmpdir(), 'seo-run-'));
  await mkdir(join(dir, 'public'));
  await writeFile(join(dir, 'public', `${KEY}.txt`), KEY);
  return dir;
}

function options(dir: string, overrides: Partial<Options> = {}): Options {
  const parsed = parseOptions(
    [
      '--no-wait',
      '--state',
      join(dir, '.seo-state', 'state.json'),
      '--report',
      join(dir, '.seo-state', 'report.json'),
      '--public-dir',
      join(dir, 'public'),
    ],
    {},
  );
  assert.notEqual(parsed, 'help');
  return { ...(parsed as Options), retryScale: 0, isAncestor: () => false, ...overrides };
}

const NOW_URLS: [string, string | null][] = [
  [`${SITE}/`, null],
  [`${SITE}/jobs/fresh`, '2026-12-11T06:00:00Z'],
  [`${SITE}/jobs/plain`, '2026-12-10T06:00:00Z'],
  [`${SITE}/jobs/old`, '2026-11-25T00:00:00Z'],
];

function siteRoutes(urls: [string, string | null][], extra: Record<string, Route | Route[]> = {}) {
  return {
    [`GET ${SITE}/api/status`]: json({
      commit: 'f'.repeat(40),
      builtAt: '2026-12-11T11:00:00Z',
      activeJobs: 3,
    }),
    [`GET ${SITE}/sitemap.xml`]: xml(urlset(urls)),
    [`GET ${SITE}/${KEY}.txt`]: () => new Response(KEY),
    [`GET ${SITE}/jobs/fresh`]: html(JOB_PAGE),
    [`GET ${SITE}/jobs/plain`]: html(PLAIN_PAGE),
    [`GET ${SITE}/jobs/old`]: html(NOINDEX_PAGE),
    [`GET ${SITE}/jobs/new`]: html(JOB_PAGE),
    'POST https://api.indexnow.org/indexnow': status(200),
    [`POST ${TOKEN_URL}`]: json({ access_token: 'token' }),
    [`POST ${PUBLISH_URL}`]: json({}),
    ...extra,
  };
}

test('dry run prints the plan, sends nothing and saves no state', async () => {
  const dir = await workspace();
  const { rt, calls, logs } = mockRuntime(siteRoutes(NOW_URLS));
  const report = await run(options(dir, { dryRun: true, googlePreview: true }), rt);
  assert.equal(report.exitCode, EXIT.ok);
  assert.deepEqual(
    calls.filter((c) => c.method !== 'GET'),
    [],
    'no POST of any kind',
  );
  assert.equal(existsSync(join(dir, '.seo-state', 'state.json')), false);
  assert.deepEqual(
    report.indexnow?.payloads[0].urlList,
    [`${SITE}/jobs/fresh`, `${SITE}/jobs/plain`],
    'first run: recent pages only',
  );
  assert.deepEqual(
    report.google?.calls.map((c) => [c.type, c.url, c.outcome]),
    [['URL_UPDATED', `${SITE}/jobs/fresh`, 'dry-run']],
  );
  assert.match(logs.join('\n'), /DRY RUN would POST https:\/\/api\.indexnow\.org\/indexnow/);
  assert.match(logs.join('\n'), /DRY RUN would POST https:\/\/indexing\.googleapis\.com/);
});

test('live run submits, saves state, and an immediate re-run sends nothing', async () => {
  const dir = await workspace();
  const opts = options(dir, { googleAccount: parseServiceAccount(SERVICE_ACCOUNT) });
  const first = mockRuntime(siteRoutes(NOW_URLS));
  const report = await run(opts, first.rt);
  assert.equal(report.exitCode, EXIT.ok, report.error);
  const posts = first.calls.filter((c) => c.method === 'POST');
  const indexnow = posts.filter((c) => c.url === 'https://api.indexnow.org/indexnow');
  assert.equal(indexnow.length, 1);
  assert.deepEqual(JSON.parse(indexnow[0].body ?? ''), {
    host: 'www.devjobs.site',
    key: KEY,
    keyLocation: `${SITE}/${KEY}.txt`,
    urlList: [`${SITE}/jobs/fresh`, `${SITE}/jobs/plain`],
  });
  assert.deepEqual(
    posts.filter((c) => c.url === PUBLISH_URL).map((c) => JSON.parse(c.body ?? '')),
    [{ url: `${SITE}/jobs/fresh`, type: 'URL_UPDATED' }],
  );
  const saved = JSON.parse(await readFile(join(dir, '.seo-state', 'state.json'), 'utf8'));
  assert.equal(Object.keys(saved.urls).length, 4);
  assert.equal(saved.liveCommit, 'f'.repeat(40));
  assert.deepEqual(saved.google.usage, { day: '2026-12-11', count: 1 });

  const again = mockRuntime(siteRoutes(NOW_URLS));
  const second = await run(opts, again.rt);
  assert.equal(second.exitCode, EXIT.ok);
  assert.deepEqual(
    again.calls.filter((c) => c.method === 'POST'),
    [],
    're-running with no changes sends nothing',
  );

  // Next refresh: one job added, one removed (now noindex), one landing page added.
  const next: [string, string | null][] = [
    ...NOW_URLS.filter(([u]) => !u.endsWith('/old')),
    [`${SITE}/jobs/new`, '2026-12-11T11:00:00Z'],
    [`${SITE}/q/rust-remote-jobs`, null],
  ];
  const third = mockRuntime(siteRoutes(next));
  const changed = await run(opts, third.rt);
  assert.deepEqual(
    changed.changes?.removed.map((c) => c.url),
    [`${SITE}/jobs/old`],
  );
  const body = JSON.parse(
    third.calls.find((c) => c.url === 'https://api.indexnow.org/indexnow')?.body ?? '{}',
  );
  assert.deepEqual(body.urlList, [
    `${SITE}/jobs/new`,
    `${SITE}/q/rust-remote-jobs`,
    `${SITE}/jobs/old`,
  ]);
  assert.deepEqual(
    third.calls.filter((c) => c.url === PUBLISH_URL).map((c) => JSON.parse(c.body ?? '')),
    [
      { url: `${SITE}/jobs/new`, type: 'URL_UPDATED' },
      { url: `${SITE}/jobs/old`, type: 'URL_DELETED' },
    ],
  );
});

test('IndexNow failures are carried to the next run and never fail the workflow', async () => {
  const dir = await workspace();
  const opts = options(dir);
  const failing = mockRuntime(
    siteRoutes(NOW_URLS, { 'POST https://api.indexnow.org/indexnow': status(503) }),
  );
  const report = await run(opts, failing.rt);
  assert.equal(report.exitCode, EXIT.ok);
  assert.equal(report.indexnow?.carriedOver, 2);
  assert.match(report.warnings.join('\n'), /Server error 503/);

  const recovered = mockRuntime(siteRoutes(NOW_URLS));
  const retry = await run(opts, recovered.rt);
  const body = JSON.parse(recovered.calls.find((c) => c.method === 'POST')?.body ?? '{}');
  assert.deepEqual(
    body.urlList,
    [`${SITE}/jobs/fresh`, `${SITE}/jobs/plain`],
    'unchanged sitemap, but pending URLs are resent',
  );
  assert.equal(retry.indexnow?.carriedOver, 0);
});

test('a broken or shrunken sitemap exits 3 without sending or touching state', async () => {
  const dir = await workspace();
  const opts = options(dir);
  const many: [string, string | null][] = Array.from({ length: 200 }, (_, i) => [
    `${SITE}/jobs/j${i}`,
    '2026-11-01T00:00:00Z',
  ]);
  await run(opts, mockRuntime(siteRoutes(many)).rt);
  const before = await readFile(join(dir, '.seo-state', 'state.json'), 'utf8');

  const shrunk = mockRuntime(siteRoutes(many.slice(0, 50)));
  const report = await run(opts, shrunk.rt);
  assert.equal(report.exitCode, EXIT.site);
  assert.match(report.error ?? '', /lost 150 of 200/);
  assert.deepEqual(
    shrunk.calls.filter((c) => c.method === 'POST'),
    [],
  );
  assert.equal(await readFile(join(dir, '.seo-state', 'state.json'), 'utf8'), before);

  const down = mockRuntime(siteRoutes(many, { [`GET ${SITE}/sitemap.xml`]: status(500) }));
  assert.equal((await run(opts, down.rt)).exitCode, EXIT.site);
  assert.equal(await readFile(join(dir, '.seo-state', 'state.json'), 'utf8'), before);
});

test('configuration errors are loud (exit 2); help exits 0', async () => {
  const logs: string[] = [];
  const rt = { ...mockRuntime({}).rt, log: (l: string) => logs.push(l) };
  assert.equal(await main(['--bogus'], {}, rt), EXIT.config);
  assert.equal(await main([], { GOOGLE_INDEXING_DAILY_BUDGET: 'lots' }, rt), EXIT.config);
  assert.equal(
    await main([], { GOOGLE_INDEXING_SERVICE_ACCOUNT: '{oops', GITHUB_ACTIONS: 'true' }, rt),
    EXIT.config,
  );
  assert.match(
    logs.join('\n'),
    /::error title=SEO notify configuration::GOOGLE_INDEXING_SERVICE_ACCOUNT is not valid JSON/,
  );
  assert.equal(await main(['--expect-sha', 'main; rm -rf /'], {}, rt), EXIT.config);
  assert.equal(await main(['--help'], {}, rt), EXIT.ok);

  const dir = await mkdtemp(join(tmpdir(), 'seo-nokey-'));
  const report = await run(options(dir, { publicDir: join(dir, 'missing') }), mockRuntime({}).rt);
  assert.equal(report.exitCode, EXIT.config);
});
