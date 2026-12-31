import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COUNTRIES,
  countryByCode,
  countryBySlug,
  locationLabel,
  parseLocation,
  resolveEligibility,
} from '../src/shared/locations';
import { COUNTRY_CODES, REGIONS, inRegion, regionsRelated } from '../src/shared/regions';
import { filtersFromParams } from '../src/shared/jobs';

test('country table covers ISO-3166 with unique codes and slugs', () => {
  assert.ok(COUNTRIES.length >= 245, `${COUNTRIES.length}`);
  assert.equal(new Set(COUNTRIES.map((c) => c.code)).size, COUNTRIES.length);
  assert.equal(new Set(COUNTRIES.map((c) => c.slug)).size, COUNTRIES.length);
  assert.equal(countryByCode('gb')?.short, 'UK');
  assert.equal(countryBySlug('united-states')?.code, 'US');
  for (const region of REGIONS)
    for (const code of region.members.split(' '))
      assert.ok(countryByCode(code), `${region.slug} member ${code} is a known country`);
});

// Real location strings from the snapshot → expected parse.
const CASES: [string, string[], string[], boolean][] = [
  ['United States', ['US'], [], false],
  ['USA', ['US'], [], false],
  ['US Only', ['US'], [], false],
  ['USA Only', ['US'], [], false],
  ['UK', ['GB'], [], false],
  ['United Kingdom', ['GB'], [], false],
  ['Canada,  USA', ['CA', 'US'], [], false],
  ['Anywhere in the World', [], [], true],
  ['Anywhere', [], [], true],
  ['Worldwide', [], [], true],
  ['No country restriction · check time zones', [], [], true],
  ['Remote', [], [], false],
  ['Remote job', [], [], false],
  ['Homeoffice', [], [], false],
  ['Werken op afstand', [], [], false],
  ['', [], [], false],
  ['Berlin', [], [], false], // cities are never interpreted
  ['California', [], [], false],
  ['Remote, Florida', [], [], false],
  ['Georgia', [], [], false], // US state or country: ambiguous alone
  ['New Mexico', [], [], false],
  ['Europe', [], ['europe'], false],
  ['LATAM', [], ['latin-america'], false],
  ['EMEA,  LATAM,  Canada,  USA', ['CA', 'US'], ['emea', 'latin-america'], false],
  [
    'Europe, LATAM, APAC, the U.S., Canada',
    ['US', 'CA'],
    ['europe', 'latin-america', 'apac'],
    false,
  ],
  ['Asia Only', [], ['asia'], false],
  ['Japan - Remote', ['JP'], [], false],
  ['Saudi Arabia and Israel', ['SA', 'IL'], [], false],
  ['USA, Canada, USA timezones', ['US', 'CA'], [], false],
  ['Americas, LATAM, Canada, USA timezones', ['CA'], ['americas', 'latin-america'], false],
  ['Paris, France', ['FR'], [], false],
  // Headquarters lines the scraper passes on for We Work Remotely (agent/normalize.py wwr_location).
  ['Remote - US: Select locations', ['US'], [], false],
  ['Remote Canada | Remote United States', ['CA', 'US'], [], false],
  ['-REMOTE, BULGARIA-', ['BG'], [], false],
  ['United States | Remote', ['US'], [], false],
  ['USA - Denver, CO - Remote', ['US'], [], false],
  ['Remote - Costa Rica', ['CR'], [], false],
  ['APAC - Remote', [], ['apac'], false],
  // Lines it leaves as the feed sent them, because no place is read here.
  ['Maryland Remote', [], [], false],
  ['AUS - Remote', [], [], false],
  ['Remote - California', [], [], false],
  ['Holy See (Vatican City State), Jersey, Guernsey', ['VA', 'GG', 'JE'], [], false],
  ['Congo, Congo, The Democratic Republic of the, Chad', ['CG', 'CD', 'TD'], [], false],
  ['Virgin Islands, British, Virgin Islands, U.S.', ['VG', 'VI'], [], false],
  ["Côte d'Ivoire, Türkiye, Curaçao, Åland Islands", ['CI', 'TR', 'CW', 'AX'], [], false],
  ['Bonaire, Sint Eustatius and Saba, Aruba', ['BQ', 'AW'], [], false],
  ['MÃ¼nchen', [], [], false], // mojibake from the source stays unknown
];

test('parser uses exact whole phrases and never expands regions', () => {
  for (const [text, countries, regions, worldwide] of CASES)
    assert.deepEqual(parseLocation(text), { countries, regions, worldwide }, text);
});

// The scraper replaces a We Work Remotely "Anywhere in the World" only with a line naming one of
// these words. If the parser here read nothing in one, that listing would lose every country filter.
test('every place the scraper accepts for We Work Remotely is one this parser reads', () => {
  const source = readFileSync('agent/normalize.py', 'utf8');
  const countries = [...source.matchAll(/"([^"]+)": "[A-Z]{2}"/g)].map((match) => match[1]);
  const list = /\*COUNTRIES,([^\]]+)\]/.exec(source)?.[1] ?? '';
  const others = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(countries.length >= 59 && others.length >= 13, `${countries.length} ${others.length}`);
  for (const word of [...countries, ...others]) {
    const place = parseLocation(`Remote, ${word}`);
    assert.ok(place.countries.length + place.regions.length > 0 && !place.worldwide, word);
  }
});

test('eligibility merges source countries, records evidence, and keeps worldwide honest', () => {
  assert.deepEqual(resolveEligibility('United States', ['US']), {
    countries: ['US'],
    regions: [],
    worldwide: false,
    evidence: 'source',
  });
  assert.deepEqual(resolveEligibility('Albania, Andorra, Austria', []), {
    countries: ['AL', 'AD', 'AT'],
    regions: [],
    worldwide: false,
    evidence: 'parsed',
  });
  assert.equal(resolveEligibility('Canada, USA', ['US']).evidence, 'mixed');
  // A source country list wins over a worldwide phrase in the text.
  assert.equal(resolveEligibility('Anywhere', ['US']).worldwide, false);
  // Unknown codes from a source are ignored rather than trusted.
  assert.deepEqual(resolveEligibility('Remote', ['ZZ']).countries, []);
  assert.equal(resolveEligibility('Remote').evidence, undefined);
});

test('labels are short for every shape of location', () => {
  const label = (text: string, capped = false) => locationLabel(text, parseLocation(text), capped);
  assert.equal(label('USA'), 'United States');
  assert.equal(label('Canada,  USA'), 'Canada, US');
  assert.equal(label('Anywhere in the World'), 'Worldwide');
  assert.equal(label('Remote job'), 'Remote · location not specified');
  assert.equal(label('Berlin'), 'Berlin');
  assert.equal(label('EMEA,  LATAM,  Canada,  USA'), 'EMEA, LATAM +2');
  assert.equal(label('Germany,  Ireland,  Spain,  Sweden,  UK'), 'Europe · 5 countries');
  assert.equal(label('France,  Germany,  Spain,  UK,  USA'), 'France, Germany +3');
  const europe40 = COUNTRIES.filter((c) => inRegion(c.code, 'europe'))
    .slice(0, 40)
    .map((c) => c.name)
    .join(', ');
  assert.equal(label(europe40, true), 'Europe · 40+ countries');
  const world = COUNTRIES.slice(0, 40)
    .map((c) => c.name)
    .join(', ');
  assert.equal(label(world), '40 countries');
  for (const [text] of CASES) assert.ok(label(text).length <= 40, text);
});

test('regions nest without partial-overlap matches', () => {
  assert.ok(regionsRelated('eu', 'europe'));
  assert.ok(regionsRelated('europe', 'emea'));
  assert.ok(regionsRelated('latin-america', 'americas'));
  assert.ok(!regionsRelated('mena', 'africa'));
  assert.ok(!regionsRelated('europe', 'apac'));
});

// Round 2 scraper contract (agent/scraper.py#himalayas_locations, agent/normalize.py#strings).
test('scraper location strings: new and legacy worldwide, unknown, complete and capped lists', async () => {
  const { normalizeJobs } = await import('../src/shared/data');
  const now = Date.parse('2026-12-11T12:00:00Z');
  const raw = (location: string, extra: Record<string, unknown> = {}) => ({
    title: 'Backend Engineer',
    company: 'Acme',
    url: `https://example.com/${encodeURIComponent(location)}/${Object.keys(extra).join()}`,
    source: 'Himalayas',
    posted_at: '2026-12-10T00:00:00Z',
    description: 'Build APIs.',
    location,
    ...extra,
  });
  const names = COUNTRIES.filter((c) => inRegion(c.code, 'europe'))
    .slice(0, 45)
    .map((c) => c.name);
  assert.equal(names.length, 45);
  const byLocation = new Map(
    normalizeJobs(
      [
        raw('No country restriction · check time zones'),
        raw('Worldwide · no country restriction', { location_complete: true }),
        raw('', { location_complete: true }),
        raw(names.join(', '), { location_complete: true }),
        raw(names.slice(0, 40).join(', ')),
      ],
      now,
    ).map((job) => [job.location, job]),
  );
  const get = (location: string) => byLocation.get(location)!;
  assert.equal(get('No country restriction · check time zones').worldwide, true);
  assert.equal(get('Worldwide · no country restriction').worldwide, true);
  // Missing Himalayas restrictions arrive as an empty location: unknown, never worldwide.
  const missing = get('Remote · check location requirements');
  assert.equal(missing.worldwide, undefined);
  assert.equal(missing.countries, undefined);
  const full = get(names.join(', '));
  assert.equal(full.countries?.length, 45);
  assert.match(full.locationLabel ?? '', /45 countries$/);
  const capped = get(names.slice(0, 40).join(', '));
  assert.match(capped.locationLabel ?? '', /40\+ countries$/);
});

test('a stale canonical slug still resolves through its ID', async () => {
  const catalog = await import('../src/shared/catalog');
  const job = catalog.getAllJobs()[0];
  const stale = `engineering-manager-a-backend-${job.id}`;
  assert.notEqual(stale, job.slug);
  assert.equal(catalog.findJob(stale)?.slug, job.slug);
  assert.equal(catalog.findJob(`unrelated-${job.id}x`), undefined);
});

test('COUNTRY_CODES matches the country table exactly', () => {
  assert.deepEqual([...COUNTRY_CODES].sort(), COUNTRIES.map((c) => c.code).sort());
});

test('filtersFromParams drops unknown places instead of applying them', () => {
  const parse = (query: string) => filtersFromParams(new URLSearchParams(query));
  assert.equal(parse('region=foo').region, undefined);
  assert.equal(parse('country=ZZ').country, undefined);
  assert.equal(parse('region=foo&strict=1').strict, undefined); // strict needs a real place
  assert.equal(parse('region=europe').region, 'europe');
  assert.equal(parse('country=in').country, 'IN');
  assert.equal(parse('country=IN&strict=1').strict, true);
});
