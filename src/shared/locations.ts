/**
 * Location normalisation: free-text listing locations → `{ countries, regions, worldwide }`.
 *
 * Honesty rules (product principle):
 * - A country counts only when the source provided it (`applicant_countries`) or the listing's own
 *   location text names it as a whole phrase. Cities, states and ISO codes other than a few
 *   unambiguous abbreviations (US, USA, UK, UAE…) are never interpreted.
 * - A region word ("Europe", "LATAM") stays a region; it is never expanded into countries.
 * - "Remote" alone is unknown, not worldwide. Worldwide requires an explicit phrase ("Anywhere",
 *   "Worldwide", "Anywhere in the World", Himalayas' "No country restriction") and no narrower
 *   country or region in the same text.
 * - Places followed by "time zone(s)" / "hours" describe working hours, not eligibility.
 */
import { REGIONS, regionLabel, regionMembers } from './regions';

export interface Country {
  code: string;
  name: string;
  slug: string;
  /** Compact form for multi-country labels ("US", "UK", "UAE"). */
  short: string;
  aliases: string[];
}

// code:Name[:Short][|alias…]. Names follow common English usage; aliases include the forms seen
// in the snapshot (Himalayas uses ISO-style names such as "Holy See (Vatican City State)").
const TABLE = `AD:Andorra|AE:United Arab Emirates:UAE|uae|emirates|AF:Afghanistan|AG:Antigua and Barbuda|AI:Anguilla|AL:Albania|AM:Armenia|AO:Angola|AQ:Antarctica|AR:Argentina|AS:American Samoa|AT:Austria|osterreich|AU:Australia|AW:Aruba|AX:Åland Islands|aland|AZ:Azerbaijan|BA:Bosnia and Herzegovina|bosnia|BB:Barbados|BD:Bangladesh|BE:Belgium|belgie|belgique|BF:Burkina Faso|BG:Bulgaria|BH:Bahrain|BI:Burundi|BJ:Benin|BL:Saint Barthélemy|BM:Bermuda|BN:Brunei|brunei darussalam|BO:Bolivia|BQ:Bonaire, Sint Eustatius and Saba|bonaire sint eustatius and saba|bonaire|sint eustatius and saba|caribbean netherlands|BR:Brazil|brasil|BS:Bahamas|the bahamas|BT:Bhutan|BV:Bouvet Island|BW:Botswana|BY:Belarus|BZ:Belize|CA:Canada|CC:Cocos (Keeling) Islands|cocos keeling islands|CD:DR Congo|congo the democratic republic of the|democratic republic of the congo|drc|CF:Central African Republic|CG:Congo|republic of the congo|CH:Switzerland|schweiz|suisse|CI:Côte d'Ivoire|cote d ivoire|ivory coast|CK:Cook Islands|CL:Chile|CM:Cameroon|CN:China|CO:Colombia|CR:Costa Rica|CU:Cuba|CV:Cabo Verde|cape verde|CW:Curaçao|curacao|CX:Christmas Island|CY:Cyprus|CZ:Czechia|czech republic|DE:Germany|deutschland|DJ:Djibouti|DK:Denmark|danmark|DM:Dominica|DO:Dominican Republic|DZ:Algeria|EC:Ecuador|EE:Estonia|EG:Egypt|EH:Western Sahara|ER:Eritrea|ES:Spain|espana|ET:Ethiopia|FI:Finland|suomi|FJ:Fiji|FK:Falkland Islands|falkland islands malvinas|FM:Micronesia|micronesia federated states of|FO:Faroe Islands|FR:France|GA:Gabon|GB:United Kingdom:UK|uk|great britain|britain|england|scotland|wales|northern ireland|GD:Grenada|GE:Georgia|GF:French Guiana|GG:Guernsey|GH:Ghana|GI:Gibraltar|GL:Greenland|GM:Gambia|the gambia|GN:Guinea|GP:Guadeloupe|GQ:Equatorial Guinea|GR:Greece|GS:South Georgia and the South Sandwich Islands|GT:Guatemala|GU:Guam|GW:Guinea-Bissau|guinea bissau|GY:Guyana|HK:Hong Kong|HM:Heard Island and McDonald Islands|HN:Honduras|HR:Croatia|HT:Haiti|HU:Hungary|ID:Indonesia|IE:Ireland|IL:Israel|IM:Isle of Man|IN:India|IO:British Indian Ocean Territory|IQ:Iraq|IR:Iran|iran islamic republic of|IS:Iceland|IT:Italy|italia|JE:Jersey|JM:Jamaica|JO:Jordan|JP:Japan|KE:Kenya|KG:Kyrgyzstan|KH:Cambodia|KI:Kiribati|KM:Comoros|KN:Saint Kitts and Nevis|KP:North Korea|korea democratic people s republic of|KR:South Korea|korea republic of|republic of korea|KW:Kuwait|KY:Cayman Islands|KZ:Kazakhstan|LA:Laos|lao people s democratic republic|LB:Lebanon|LC:Saint Lucia|LI:Liechtenstein|LK:Sri Lanka|LR:Liberia|LS:Lesotho|LT:Lithuania|LU:Luxembourg|LV:Latvia|LY:Libya|MA:Morocco|MC:Monaco|MD:Moldova|moldova republic of|ME:Montenegro|MF:Saint Martin|saint martin french part|MG:Madagascar|MH:Marshall Islands|MK:North Macedonia|macedonia|ML:Mali|MM:Myanmar|burma|MN:Mongolia|MO:Macao|macau|MP:Northern Mariana Islands|MQ:Martinique|MR:Mauritania|MS:Montserrat|MT:Malta|MU:Mauritius|MV:Maldives|MW:Malawi|MX:Mexico|MY:Malaysia|MZ:Mozambique|NA:Namibia|NC:New Caledonia|NE:Niger|NF:Norfolk Island|NG:Nigeria|NI:Nicaragua|NL:Netherlands|the netherlands|holland|nederland|NO:Norway|norge|NP:Nepal|NR:Nauru|NU:Niue|NZ:New Zealand|OM:Oman|PA:Panama|PE:Peru|PF:French Polynesia|PG:Papua New Guinea|PH:Philippines|the philippines|PK:Pakistan|PL:Poland|polska|PM:Saint Pierre and Miquelon|PN:Pitcairn|PR:Puerto Rico|PS:Palestine|palestine state of|PT:Portugal|PW:Palau|PY:Paraguay|QA:Qatar|RE:Réunion|reunion|RO:Romania|RS:Serbia|RU:Russia|russian federation|RW:Rwanda|SA:Saudi Arabia:KSA|ksa|SB:Solomon Islands|SC:Seychelles|SD:Sudan|SE:Sweden|sverige|SG:Singapore|SH:Saint Helena|SI:Slovenia|SJ:Svalbard and Jan Mayen|SK:Slovakia|SL:Sierra Leone|SM:San Marino|SN:Senegal|SO:Somalia|SR:Suriname|SS:South Sudan|ST:Sao Tome and Principe|SV:El Salvador|SX:Sint Maarten|sint maarten dutch part|SY:Syria|syrian arab republic|SZ:Eswatini|swaziland|TC:Turks and Caicos Islands|TD:Chad|TF:French Southern Territories|TG:Togo|TH:Thailand|TJ:Tajikistan|TK:Tokelau|TL:Timor-Leste|timor leste|east timor|TM:Turkmenistan|TN:Tunisia|TO:Tonga|TR:Türkiye|turkiye|turkey|TT:Trinidad and Tobago|TV:Tuvalu|TW:Taiwan|TZ:Tanzania|tanzania united republic of|UA:Ukraine|UG:Uganda|UM:United States Minor Outlying Islands|US:United States:US|us|usa|united states of america|UY:Uruguay|UZ:Uzbekistan|VA:Vatican City|holy see|holy see vatican city state|vatican|VC:Saint Vincent and the Grenadines|VE:Venezuela|VG:British Virgin Islands|virgin islands british|VI:U.S. Virgin Islands|virgin islands us|virgin islands usa|VN:Vietnam|viet nam|VU:Vanuatu|WF:Wallis and Futuna|WS:Samoa|XK:Kosovo|YE:Yemen|YT:Mayotte|ZA:South Africa|ZM:Zambia|ZW:Zimbabwe`;

/** Lowercase, strip diacritics and punctuation, collapse whitespace: "Côte d'Ivoire" → "cote d ivoire". */
export function normalizePhrase(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b([a-z])\.([a-z])\.(?:([a-z])\.?)?/g, '$1$2$3') // u.s.a. → usa, u.k. → uk
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const COUNTRIES: readonly Country[] = (() => {
  const result: Country[] = [];
  for (const entry of TABLE.split('|')) {
    const head = /^([A-Z]{2}):([^:]+)(?::(.+))?$/.exec(entry);
    if (head) {
      const [, code, name, short] = head;
      result.push({
        code,
        name,
        slug: normalizePhrase(name).replace(/ /g, '-'),
        short: short || name,
        aliases: [normalizePhrase(name)],
      });
    } else result.at(-1)!.aliases.push(normalizePhrase(entry));
  }
  return result;
})();
const byCode = new Map(COUNTRIES.map((country) => [country.code, country]));
export function countryByCode(code: string): Country | undefined {
  return byCode.get(code.toUpperCase());
}
export function countryBySlug(slug: string): Country | undefined {
  return COUNTRIES.find((country) => country.slug === slug);
}

type Phrase =
  | { kind: 'country'; code: string; listOnly?: boolean }
  | { kind: 'region'; slug: string }
  | { kind: 'worldwide' }
  /** Matches a longer place name so its tail ("Mexico" in "New Mexico") is not misread. */
  | { kind: 'block' };

const PHRASES = new Map<string, Phrase>();
for (const country of COUNTRIES)
  for (const alias of country.aliases) PHRASES.set(alias, { kind: 'country', code: country.code });
// Ambiguous with US states; accepted only inside a list of other countries.
PHRASES.set('georgia', { kind: 'country', code: 'GE', listOnly: true });
PHRASES.set('jersey', { kind: 'country', code: 'JE', listOnly: true });
for (const phrase of [
  'new mexico',
  'new jersey',
  'new south wales',
  'british columbia',
  'district of columbia',
  'western australia',
  'south australia',
  'new england',
])
  PHRASES.set(phrase, { kind: 'block' });
const REGION_ALIASES: Record<string, string[]> = {
  'north-america': ['north america', 'northern america', 'na'],
  'latin-america': [
    'latin america',
    'latam',
    'south america',
    'central america',
    'south and central america',
  ],
  americas: ['americas', 'the americas'],
  europe: ['europe', 'european'],
  eu: ['eu', 'european union'],
  dach: ['dach'],
  nordics: ['nordics', 'nordic countries', 'scandinavia'],
  benelux: ['benelux'],
  cee: ['cee', 'eastern europe', 'central and eastern europe', 'central eastern europe'],
  'middle-east': ['middle east'],
  africa: ['africa'],
  mena: ['mena'],
  emea: ['emea'],
  asia: ['asia'],
  'southeast-asia': ['southeast asia', 'south east asia', 'sea'],
  oceania: ['oceania', 'australasia', 'anz'],
  apac: ['apac', 'asia pacific', 'asia pac'],
};
for (const [slug, aliases] of Object.entries(REGION_ALIASES))
  for (const alias of aliases) PHRASES.set(alias, { kind: 'region', slug });
// "sea"/"na" are too ambiguous in prose; only valid as a whole location part. Handled below.
const PART_ONLY = new Set(['sea', 'na']);
for (const alias of [
  'anywhere',
  'anywhere in the world',
  'worldwide',
  'world wide',
  'global',
  'globally',
  'remote worldwide',
  'work from anywhere',
  'all countries',
  'no country restriction',
])
  PHRASES.set(alias, { kind: 'worldwide' });
const MAX_WORDS = Math.max(...[...PHRASES.keys()].map((key) => key.split(' ').length));
const TIMEZONE_WORDS = new Set(['timezone', 'timezones', 'time', 'tz', 'hours', 'hrs']);

export interface ParsedLocation {
  /** ISO-2 codes named in the text, in order of appearance. */
  countries: string[];
  /** Region slugs named in the text (never expanded). */
  regions: string[];
  worldwide: boolean;
}

/** Parse location text using exact whole-phrase matches only (longest phrase wins). */
export function parseLocation(text: string): ParsedLocation {
  // Words keep the index of the part ("A, B / C") they came from. Phrases may span a comma so
  // ISO-style names such as "Congo, The Democratic Republic of the" still resolve.
  const words: string[] = [];
  const partOf: number[] = [];
  const partSize: number[] = [];
  text.split(/[,;/|·•+&()]|\s[-–—]\s|\bor\b/i).forEach((part, index) => {
    const tokens = normalizePhrase(part).split(' ').filter(Boolean);
    partSize[index] = tokens.length;
    for (const token of tokens) {
      words.push(token);
      partOf.push(index);
    }
  });
  const countries: string[] = [];
  const listOnly: string[] = [];
  const regions: string[] = [];
  let worldwide = false;
  for (let i = 0; i < words.length;) {
    let matched = 0;
    for (let n = Math.min(MAX_WORDS, words.length - i); n > 0; n--) {
      const key = words.slice(i, i + n).join(' ');
      const phrase = PHRASES.get(key);
      if (!phrase) continue;
      if (PART_ONLY.has(key) && partSize[partOf[i]] !== n) continue;
      matched = n;
      // "USA timezones", "EU hours": working-hours hints, not eligibility.
      const next = words[i + n];
      if (next && TIMEZONE_WORDS.has(next) && phrase.kind !== 'worldwide') break;
      if (phrase.kind === 'country') (phrase.listOnly ? listOnly : countries).push(phrase.code);
      else if (phrase.kind === 'region') regions.push(phrase.slug);
      else if (phrase.kind === 'worldwide') worldwide = true;
      break;
    }
    i += matched || 1;
  }
  if (countries.length) countries.push(...listOnly);
  const named = [...new Set(countries)];
  const namedRegions = [...new Set(regions)];
  return {
    countries: named,
    regions: namedRegions,
    worldwide: worldwide && !named.length && !namedRegions.length,
  };
}

export type LocationEvidence = 'source' | 'parsed' | 'mixed';
export interface Eligibility extends ParsedLocation {
  /** How the countries are known; absent when there are none. */
  evidence?: LocationEvidence;
}

/**
 * Merge source-provided ISO-2 codes with what the listing's own text names. Source countries come
 * first; a worldwide phrase never overrides an explicit country list.
 */
export function resolveEligibility(location: string, sourceCountries: string[] = []): Eligibility {
  const parsed = parseLocation(location);
  const source = [...new Set(sourceCountries.filter((code) => byCode.has(code)))];
  const countries = [...source, ...parsed.countries.filter((code) => !source.includes(code))];
  const evidence: LocationEvidence | undefined = !countries.length
    ? undefined
    : !source.length
      ? 'parsed'
      : countries.length > source.length
        ? 'mixed'
        : 'source';
  return {
    countries,
    regions: parsed.regions,
    worldwide: parsed.worldwide && !countries.length,
    ...(evidence ? { evidence } : {}),
  };
}

/** Smallest region (fewest members) containing every code, if one does. */
function enclosingRegion(codes: string[]): string | undefined {
  return [...REGIONS]
    .sort((a, b) => regionMembers(a.slug).size - regionMembers(b.slug).size)
    .find((region) => codes.every((code) => regionMembers(region.slug).has(code)))?.slug;
}

const GENERIC_REMOTE = new Set([
  '',
  'remote',
  'remote job',
  'homeoffice',
  'home office',
  'werken op afstand',
  'fully remote',
  '100 remote',
  'remote check location requirements',
]);

/**
 * Short card label: "United States", "US, Canada +3", "Europe · 40 countries", "Worldwide".
 * `capped` marks a source list known to be truncated (the scraper keeps at most 40 entries), so
 * the label says "40+ countries" instead of understating eligibility.
 */
export function locationLabel(location: string, place: ParsedLocation, capped = false): string {
  if (place.worldwide) return 'Worldwide';
  const { countries, regions } = place;
  if (!countries.length && !regions.length) {
    const raw = location.replace(/\s+/g, ' ').trim();
    if (GENERIC_REMOTE.has(normalizePhrase(raw))) return 'Remote · location not specified';
    return raw.length <= 40 ? raw : `${raw.slice(0, 37).trimEnd()}…`;
  }
  if (!regions.length && countries.length === 1)
    return fitLabel([countryByCode(countries[0])?.name ?? countries[0]]);
  if (!regions.length && countries.length >= 5) {
    const count = `${countries.length}${capped ? '+' : ''} countries`;
    const region = enclosingRegion(countries);
    if (region) return `${regionLabel(region)} · ${count}`;
    if (countries.length >= 10 || capped) return count;
  }
  const items = [
    ...regions.map((slug) => (slug === 'latin-america' ? 'LATAM' : regionLabel(slug))),
    ...countries.map((code) => countryByCode(code)?.short ?? code),
  ];
  return fitLabel(items);
}

/**
 * Older scraper runs kept at most this many list entries, so a country list this long may be cut
 * short (enrich.ts marks such labels "40+ countries"; related-jobs.ts treats them as unknown).
 */
export const SOURCE_LIST_CAP = 40;

const MAX_LABEL = 40;
/** "A, B, C" when short; else "A, B +N", "A +N", finally an ellipsis. */
function fitLabel(items: string[]): string {
  if (items.length <= 3 && items.join(', ').length <= MAX_LABEL) return items.join(', ');
  for (const shown of [2, 1]) {
    const label = `${items.slice(0, shown).join(', ')} +${items.length - shown}`;
    if (shown < items.length && label.length <= MAX_LABEL) return label;
  }
  const label = items.length > 1 ? `${items[0]} +${items.length - 1}` : items[0];
  return label.length <= MAX_LABEL ? label : `${label.slice(0, MAX_LABEL - 1).trimEnd()}…`;
}
