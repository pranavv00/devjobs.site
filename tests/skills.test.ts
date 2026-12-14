import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SKILLS, addSkills } from '../src/shared/skills';
import { validateSkills } from '../src/shared/storage';

test('adding skills reports what it cannot keep instead of dropping it', () => {
  assert.deepEqual(addSkills(['react'], ' Go, rust ,go, React '), {
    skills: ['react', 'go', 'rust'],
  });
  assert.match(addSkills([], `react, ${'x'.repeat(41)}`).error ?? '', /too long/);
  const nearlyFull = Array.from({ length: MAX_SKILLS - 2 }, (_, i) => `skill-${i}`);
  assert.match(addSkills(nearlyFull, 'go, rust, elixir').error ?? '', /Only 2 more skills fit/);
  assert.match(addSkills([...nearlyFull, 'go'], 'a, b').error ?? '', /Only 1 more skill fits/);
  // Skills already in the list don't use up room.
  const filled = addSkills(nearlyFull, 'go, rust, skill-0').skills;
  assert.equal(filled?.length, MAX_SKILLS);
  // Whatever addSkills accepts survives validation unchanged.
  assert.deepEqual(validateSkills(filled), filled);
});

test('technology aliases occupy one slot, including skills saved by older versions', () => {
  assert.deepEqual(addSkills(['go'], 'golang,Python,k8s,kubernetes'), {
    skills: ['go', 'python', 'k8s'],
  });
  assert.deepEqual(validateSkills(['golang', 'go', 'python']), ['golang', 'python']);
});
