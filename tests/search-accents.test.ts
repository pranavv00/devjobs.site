/**
 * Whole-word matching treats accented Latin letters as letters, not as word breaks.
 *
 * Before, only a-z and 0-9 counted as word characters, so the "C" in "Côte d'Ivoire" and the "R"
 * in "Réunion" stood alone as words: searching the C or R language returned every listing open to
 * those countries. See WORD_CHARS in src/shared/jobs.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FILTERS,
  compileTerm,
  filterJobs,
  matchesTerm,
  type CatalogJob,
} from '../src/shared/jobs';

let n = 0;
function job(fields: Partial<CatalogJob> = {}): CatalogJob {
  n++;
  return {
    id: `accent${n}`,
    slug: `accent-job-${n}`,
    title: 'Backend Engineer',
    company: 'Acme',
    url: `https://example.com/accent/${n}`,
    source: 'Jobicy',
    posted_at: '2026-10-20T10:00:00Z',
    salary: '',
    location: 'Remote',
    tags: [],
    excerpt: '',
    experience: '',
    employmentType: 'FULL_TIME',
    archived: false,
    ...fields,
  };
}

test('an accented letter does not end a word', () => {
  assert.equal(matchesTerm("Cyprus, Czechia, Côte d'Ivoire", 'c'), false);
  assert.equal(matchesTerm('Rwanda, Réunion, Saint Helena', 'r'), false);
  assert.equal(matchesTerm('Réunion', 'union'), false);
  assert.equal(matchesTerm('Desenvolvedor Sênior', 's'), false);
  assert.equal(matchesTerm('Åland Islands', 'land'), false);
  assert.equal(matchesTerm('naïve bayes', 'na'), false);
  // The same letters written as a base letter plus a separate combining accent.
  assert.equal(matchesTerm('Re\u0301union', 'union'), false);
  assert.equal(matchesTerm('Re\u0301union', 're'), false);
});

test('accented words are still found as whole words, in any letter case', () => {
  assert.equal(matchesTerm("Cyprus, Côte d'Ivoire", 'côte'), true);
  assert.equal(matchesTerm('Rwanda, Réunion, Saint Helena', 'réunion'), true);
  assert.equal(matchesTerm('RÉUNION', 'réunion'), true);
  assert.equal(matchesTerm('Desenvolvedor Sênior', 'sênior'), true);
  assert.equal(matchesTerm('São Paulo, Brazil', 'paulo'), true);
  assert.equal(matchesTerm('Zürich (remote)', 'zürich'), true);
});

test('plain ASCII matching is unchanged', () => {
  assert.equal(matchesTerm('C, Python', 'c'), true);
  assert.equal(matchesTerm('R and Python', 'r'), true);
  assert.equal(matchesTerm('Objective-C', 'c'), true);
  assert.equal(matchesTerm('C++ and C# .NET', 'C'), false);
  assert.equal(matchesTerm('C++ and C# .NET', 'C++'), true);
  assert.equal(matchesTerm('C++ and C# .NET', 'C#'), true);
  assert.equal(matchesTerm('C++ and C# .NET', '.NET'), true);
  assert.equal(matchesTerm('Django', 'Go'), false);
  assert.equal(matchesTerm('JavaScript', 'Java'), false);
  assert.equal(matchesTerm('paid email campaign', 'AI'), false);
  assert.equal(matchesTerm('Senior Go developer (remote)', 'go'), true);
  assert.equal(matchesTerm('node.js dev', 'node.js'), true);
  assert.equal(matchesTerm('React_Native-2 lead', 'react'), true);
});

test('other scripts and emoji keep matching as before', () => {
  // No spaces between words in these scripts, so a term must be findable inside a longer run.
  assert.equal(matchesTerm('東京都 engineer', '東京'), true);
  assert.equal(matchesTerm('Москва', 'моск'), true);
  assert.equal(matchesTerm('รับสมัครโปรแกรมเมอร์ที่กรุงเทพ', 'กรุงเทพ'), true);
  assert.equal(matchesTerm('Ηράκλειο', 'ο'), true);
  // An emoji glued to a word, with its invisible variation selector (U+FE0F), is not a letter.
  assert.equal(matchesTerm('⚡️React Developer', 'react'), true);
  assert.equal(matchesTerm('☁️AWS Engineer', 'aws'), true);
  assert.equal(matchesTerm('1️⃣Go developer', 'go'), true);
});

test('odd search input never throws', () => {
  // Lone surrogates (an emoji cut in half by the 150-character limit) and regex syntax characters.
  for (const term of ['\ud83d', '\ude00', 'a\ud83d', ']', '}', '{', '\\', '\\p{L}', '(?<n>x)', '-'])
    assert.doesNotThrow(() => {
      matchesTerm(`text ${term} text`, term);
      compileTerm(term)('text');
    }, term);
});

test('search and the location filter no longer match letters cut out of country names', () => {
  const ivoryCoast = job({ title: 'Java Developer', location: "Cyprus, Czechia, Côte d'Ivoire" });
  const reunion = job({ title: 'Data Engineer', location: 'Rwanda, Réunion, Saint Helena' });
  const cRole = job({ title: 'Embedded C Developer', location: 'Germany' });
  const rRole = job({ title: 'R Programmer', location: 'France' });
  const all = [ivoryCoast, reunion, cRole, rRole];
  const search = (query: string) => filterJobs(all, { ...DEFAULT_FILTERS, query }).map((j) => j.id);
  const inLocation = (location: string) =>
    filterJobs(all, { ...DEFAULT_FILTERS, location }).map((j) => j.id);
  assert.deepEqual(search('c'), [cRole.id]);
  assert.deepEqual(search('r'), [rRole.id]);
  assert.deepEqual(search('union'), []);
  assert.deepEqual(search('réunion'), [reunion.id]);
  assert.deepEqual(search("côte d'ivoire"), [ivoryCoast.id]);
  assert.deepEqual(inLocation('c'), []);
  assert.deepEqual(inLocation('côte'), [ivoryCoast.id]);
  assert.deepEqual(inLocation('Réunion'), [reunion.id]);
});
