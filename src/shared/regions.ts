/**
 * Region groupings over ISO-3166 alpha-2 codes. Browser-safe and small: `filterJobs` imports it
 * to answer "does this job list a country inside region X" without loading the country table.
 *
 * A region is a *label a listing may use* ("Europe", "LATAM"). Membership is used only to group
 * countries a listing already names; it is never used to expand a region word into countries.
 */
export interface Region {
  slug: string;
  label: string;
  /** Space-separated ISO-2 codes. */
  members: string;
}

const EU = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE';
const EUROPE = `${EU} AD AL AM AZ GE TR AX BA BY CH FO GB GG GI IM IS JE LI MC MD ME MK NO RS RU SJ SM UA VA XK`;
const NORTH_AMERICA = 'US CA MX BM GL PM';
const CARIBBEAN =
  'AG AI AW BB BL BQ BS CU CW DM DO GD GP HT JM KN KY LC MF MQ MS PR SX TC TT VC VG VI';
const LATIN_AMERICA = `MX AR BO BR CL CO CR EC FK GF GT GY HN NI PA PE PY SR SV UY VE BZ GS ${CARIBBEAN}`;
const MIDDLE_EAST = 'AE BH IL IQ IR JO KW LB OM PS QA SA SY TR YE';
const AFRICA =
  'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW IO TF';
const SOUTHEAST_ASIA = 'BN KH ID LA MY MM PH SG TH TL VN';
const ASIA = `${SOUTHEAST_ASIA} AF AM AZ BD BT CN GE HK IN JP KG KP KR KZ LK MN MO MV NP PK TJ TM TW UZ`;
const OCEANIA =
  'AU NZ FJ PG SB VU NC PF WS TO KI TV NR FM MH PW CK NU TK WF AS GU MP NF PN CX CC HM UM';

export const REGIONS: readonly Region[] = [
  { slug: 'north-america', label: 'North America', members: NORTH_AMERICA },
  { slug: 'latin-america', label: 'Latin America', members: LATIN_AMERICA },
  {
    slug: 'americas',
    label: 'Americas',
    members: [...new Set(`${NORTH_AMERICA} ${LATIN_AMERICA}`.split(' '))].join(' '),
  },
  { slug: 'europe', label: 'Europe', members: EUROPE },
  { slug: 'eu', label: 'European Union', members: EU },
  { slug: 'dach', label: 'DACH', members: 'DE AT CH' },
  { slug: 'nordics', label: 'Nordics', members: 'DK FI IS NO SE' },
  { slug: 'benelux', label: 'Benelux', members: 'BE NL LU' },
  {
    slug: 'cee',
    label: 'Central & Eastern Europe',
    members: 'PL CZ SK HU RO BG HR SI EE LV LT RS BA ME MK AL UA MD BY XK',
  },
  { slug: 'middle-east', label: 'Middle East', members: MIDDLE_EAST },
  { slug: 'africa', label: 'Africa', members: AFRICA },
  { slug: 'mena', label: 'MENA', members: `${MIDDLE_EAST} DZ EG LY MA TN` },
  {
    slug: 'emea',
    label: 'EMEA',
    members: [...new Set(`${EUROPE} ${MIDDLE_EAST} ${AFRICA}`.split(' '))].join(' '),
  },
  { slug: 'asia', label: 'Asia', members: ASIA },
  { slug: 'southeast-asia', label: 'Southeast Asia', members: SOUTHEAST_ASIA },
  { slug: 'oceania', label: 'Oceania', members: OCEANIA },
  {
    slug: 'apac',
    label: 'APAC',
    members: [...new Set(`${ASIA} ${OCEANIA}`.split(' '))].join(' '),
  },
];

/**
 * Every ISO-2 code the country table in locations.ts knows (250). Kept here, as a plain string,
 * so the URL parser in jobs.ts can reject unknown codes (`?country=ZZ`) without bundling that
 * table into the browser. tests/locations.test.ts checks the two lists stay identical.
 */
export const COUNTRY_CODES: ReadonlySet<string> = new Set(
  (
    'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS ' +
    'BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE ' +
    'EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM ' +
    'HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC ' +
    'LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA ' +
    'NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
    'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO ' +
    'TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
  ).split(' '),
);

const membership = new Map(
  REGIONS.map((region) => [region.slug, new Set(region.members.split(' '))]),
);

export function isRegionSlug(slug: string): boolean {
  return membership.has(slug);
}
export function regionLabel(slug: string): string {
  return REGIONS.find((region) => region.slug === slug)?.label ?? slug;
}
/** Whether `code` (ISO-2) belongs to region `slug`. */
export function inRegion(code: string, slug: string): boolean {
  return membership.get(slug)?.has(code) ?? false;
}
export function regionMembers(slug: string): ReadonlySet<string> {
  return membership.get(slug) ?? new Set();
}

const related = new Set<string>();
for (const [a, left] of membership)
  for (const [b, right] of membership)
    if (a === b || [...left].every((c) => right.has(c)) || [...right].every((c) => left.has(c)))
      related.add(`${a}|${b}`);
/** Same region, or one nested inside the other (EU ⊂ Europe ⊂ EMEA). Partial overlaps do not count. */
export function regionsRelated(a: string, b: string): boolean {
  return a === b || related.has(`${a}|${b}`);
}

const countryRegions = new Map<string, string[]>();
for (const [slug, members] of membership)
  for (const code of members) countryRegions.set(code, [...(countryRegions.get(code) ?? []), slug]);
/** Regions whose membership includes the country. */
export function regionsOfCountry(code: string): readonly string[] {
  return countryRegions.get(code) ?? [];
}
const relatedLists = new Map(
  REGIONS.map((a) => [
    a.slug,
    REGIONS.filter((b) => regionsRelated(a.slug, b.slug)).map((b) => b.slug),
  ]),
);
/** The region itself plus every region nested inside it or containing it. */
export function relatedRegions(slug: string): readonly string[] {
  return relatedLists.get(slug) ?? [];
}
