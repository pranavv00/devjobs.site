import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsProvider, canLoadCloudflareBeacon } from '../src/shared/site-analytics';

test('analytics provider follows the hosting environment', () => {
  assert.equal(analyticsProvider('token', false), 'cloudflare');
  assert.equal(analyticsProvider('token', true), 'cloudflare');
  assert.equal(analyticsProvider('', true), 'vercel');
  assert.equal(analyticsProvider('', false), 'none');
});

test('Cloudflare beacon never loads where the URL can carry search text', () => {
  const page = (pathname: string, search = '') => ({ pathname, search });
  assert.equal(canLoadCloudflareBeacon(page('/'), null), true);
  assert.equal(canLoadCloudflareBeacon(page('/jobs/some-role-abc123'), null), true);
  assert.equal(canLoadCloudflareBeacon(page('/q/react-remote-jobs'), undefined), true);
  assert.equal(canLoadCloudflareBeacon(page('/jobs', '?q=react'), null), false);
  assert.equal(canLoadCloudflareBeacon(page('/jobs'), null), false);
  assert.equal(canLoadCloudflareBeacon(page('/', '?q=react'), null), false);
  assert.equal(canLoadCloudflareBeacon(page('/'), '1'), false);
});
