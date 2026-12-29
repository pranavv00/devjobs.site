import assert from 'node:assert/strict';
import test from 'node:test';
import { persistSavedChange, validateSavedJobs, validateStatuses } from '../src/shared/storage';

const jobs = validateSavedJobs([
  { id: 'a', title: 'Engineer', company: 'Example', url: 'https://example.com/jobs/a' },
]);

test('tracker and CSV status lookups only return explicitly stored, known statuses', () => {
  for (const raw of [null, [], {}, { constructor: 'future' }]) {
    const statuses = validateStatuses(raw);
    for (const id of ['constructor', '__proto__', 'toString'])
      assert.equal(statuses[id] || 'saved', 'saved');
  }
  const statuses = validateStatuses({ constructor: 'offer', ['__proto__']: 'applied' });
  assert.equal(statuses['constructor'], 'offer');
  assert.equal(statuses['__proto__'], 'applied');
});

test('a failed status write rolls back the list and a retry publishes both changes together', (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const data = new Map<string, string>();
  const updates: Array<Array<string | undefined>> = [];
  let fail = true;
  let concurrentEdit = false;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => data.get(key) ?? null,
        removeItem: (key: string) => data.delete(key),
        setItem(key: string, value: string) {
          if (fail && key === 'jobStatuses') {
            if (concurrentEdit) data.set('savedJobs', '[{"id":"other"}]');
            throw new Error('Quota exceeded');
          }
          data.set(key, value);
        },
      },
      dispatchEvent() {
        updates.push([data.get('savedJobs'), data.get('jobStatuses')]);
      },
    },
  });
  assert.equal(persistSavedChange(jobs, { a: 'offer' }), false);
  assert.equal(data.has('savedJobs'), false);
  const original = JSON.stringify(jobs, null, 2);
  data.set('savedJobs', original);
  data.set('jobStatuses', '{"a":"offer"}');
  assert.equal(persistSavedChange([], {}), false);
  assert.equal(data.get('savedJobs'), original);
  assert.equal(data.get('jobStatuses'), '{"a":"offer"}');
  concurrentEdit = true;
  assert.equal(persistSavedChange([], {}), false);
  assert.equal(data.get('savedJobs'), '[{"id":"other"}]');
  data.clear();
  fail = false;
  updates.length = 0;
  assert.equal(persistSavedChange(jobs, { a: 'offer' }), true);
  assert.deepEqual(updates, [[JSON.stringify(jobs), '{"a":"offer"}']]);
});
