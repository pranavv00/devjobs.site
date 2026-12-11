/**
 * Landing-page copy assembled from data: names, titles, descriptions, the direct-answer opening,
 * the facts table and the FAQ. Server only.
 *
 * Rules (product principle: honesty):
 * - Every number comes from the page's listings and names its sample where it is a statistic.
 * - A clause appears only when its data exists and meets the minimum sample (PAY_MIN_SAMPLE).
 * - Countries count only listings that name the country; worldwide listings are always reported
 *   separately and never added to a country's number.
 * - No superlatives, no filler, no invented salaries, places or dates. Job titles are untouched.
 */
import { countryByCode } from './locations';
import { regionLabel } from './regions';
import { jobStats, salaryStats, type JobStats, type SalaryStats } from './stats';
import { techLabel, ROLE_INFO } from './vocabulary';
import { JOB_SOURCES } from './sources';
import type { IndexedJob } from './catalog';
import {
  COUNTRY_WITH_ARTICLE,
  DESCRIPTION_MAX,
  LANDING_LIST_SIZE,
  LIST_MAX_PER_COMPANY,
  LOWERCASE_TECH,
  PAY_MIN_SAMPLE,
  PROPER_ROLE_WORDS,
  REGION_PHRASES,
  TARGETED_MAX_COUNTRIES,
  TITLE_MAX,
} from './hub-config';
import {
  capitalize,
  count,
  fitFirst,
  listJoin,
  longDate,
  monthYear,
  percent,
  plural,
  shareOf,
  shortDate,
  titleCase,
  usd,
  usdK,
} from './hub-format';
import {
  hubRegistry,
  levelOrType,
  placeName,
  searchHref,
  type Facet,
  type HubPage,
} from './hub-registry';

// ---------------------------------------------------------------------------------------------
// Names

/** "React", "machine learning", "backend engineer": how a skill or role reads mid-sentence. */
export function subjectText(facet: Facet): string {
  if (facet.kind === 'skill')
    return LOWERCASE_TECH.has(facet.key)
      ? techLabel(facet.key).toLowerCase()
      : techLabel(facet.key);
  if (facet.kind === 'role') {
    const label = ROLE_INFO[facet.key]?.label ?? facet.key;
    const first = label.split(' ')[0];
    return /^[A-Z][a-z-]+$/.test(first) && !PROPER_ROLE_WORDS.has(first)
      ? label.charAt(0).toLowerCase() + label.slice(1)
      : label;
  }
  return facetLabel(facet);
}
/** Link label for a facet out of context: "React", "Backend engineer", "Germany", "Senior". */
export function facetLabel(facet: Facet): string {
  switch (facet.kind) {
    case 'skill':
      return techLabel(facet.key);
    case 'role':
      return ROLE_INFO[facet.key]?.label ?? facet.key;
    case 'level':
    case 'type':
      return levelOrType(facet.slug)?.label ?? facet.slug;
    case 'country':
    case 'region':
      return placeName(facet);
    case 'worldwide':
      return 'Open worldwide';
  }
}
/** "Germany", "the United States", "the DACH region". */
export function placePhrase(facet: Facet): string {
  if (facet.kind === 'region') return REGION_PHRASES[facet.key] ?? regionLabel(facet.key);
  const name = countryByCode(facet.key)?.name ?? facet.key;
  return COUNTRY_WITH_ARTICLE.test(name) ? `the ${name}` : name;
}
const isPlace = (facet: Facet) => facet.kind === 'country' || facet.kind === 'region';

/** The page's subject without "Remote": "React jobs", "senior developer jobs", "developer jobs in Germany". */
export function nounPhrase(page: Pick<HubPage, 'facets'>): string {
  const [first, second] = page.facets;
  if (!second) {
    switch (first.kind) {
      case 'skill':
      case 'role':
        return `${subjectText(first)} jobs`;
      case 'level':
        return `${levelOrType(first.slug)!.adjective} developer jobs`;
      case 'type':
        return first.slug === 'internship'
          ? 'developer internships'
          : `${levelOrType(first.slug)!.adjective} developer jobs`;
      case 'country':
      case 'region':
        return `developer jobs in ${placePhrase(first)}`;
      case 'worldwide':
        return 'developer jobs open worldwide';
    }
  }
  if (isPlace(second)) return `${subjectText(first)} jobs in ${placePhrase(second)}`;
  return `${levelOrType(second.slug)!.adjective} ${subjectText(first)} jobs`;
}

export interface PageNames {
  /** "Remote React jobs". */
  h1: string;
  /** "remote React jobs" for sentences. */
  sentence: string;
  /** Short label for links: "React", "Senior React", "React in Germany", "Acme". */
  short: string;
  breadcrumbs: { name: string; href?: string }[];
}
export function pageNames(page: HubPage): PageNames {
  const home = { name: 'Home', href: '/' };
  if (page.kind === 'company') {
    const name = page.company!.name;
    return {
      h1: `${name} remote jobs`,
      sentence: `remote developer jobs at ${name}`,
      short: name,
      breadcrumbs: [home, { name: 'Companies', href: '/companies' }, { name }],
    };
  }
  if (page.kind === 'salary') {
    const subject = subjectText(page.facets[0]);
    return {
      h1: `Remote ${subject} salaries`,
      sentence: `remote ${subject} salaries`,
      short: facetLabel(page.facets[0]),
      breadcrumbs: [
        home,
        { name: 'Salaries', href: '/salaries' },
        { name: facetLabel(page.facets[0]) },
      ],
    };
  }
  const noun = nounPhrase(page);
  const h1 = `Remote ${noun}`;
  const [first, second] = page.facets;
  const short = !second
    ? facetLabel(first)
    : isPlace(second)
      ? `${facetLabel(first)} in ${placeName(second)}`
      : `${facetLabel(second)} ${subjectText(first)}`;
  const crumbs: PageNames['breadcrumbs'] = [home, { name: 'Remote jobs', href: '/remote-jobs' }];
  if (second) crumbs.push({ name: facetLabel(first), href: page.parents?.[0] });
  crumbs.push({ name: second ? capitalize(short) : short });
  return {
    h1,
    sentence: `remote ${noun}`,
    short: second ? capitalize(short) : short,
    breadcrumbs: crumbs,
  };
}

// ---------------------------------------------------------------------------------------------
// Statistics (memoised per page object; a page object lives as long as its registry)

const statsCache = new WeakMap<HubPage, JobStats>();
export function pageStats(page: HubPage): JobStats {
  let stats = statsCache.get(page);
  if (!stats) {
    stats = jobStats(page.jobs, { top: 10, minSample: PAY_MIN_SAMPLE });
    statsCache.set(page, stats);
  }
  return stats;
}
export function pagePay(page: HubPage): SalaryStats {
  return pageStats(page).salary;
}
/** Salary statistics with a custom minimum sample (salary pages use their own threshold). */
export function payFor(jobs: IndexedJob[], minSample = PAY_MIN_SAMPLE): SalaryStats {
  return salaryStats(jobs, minSample);
}

export function snapshotDate(): string {
  return hubRegistry().snapshotAt;
}

// ---------------------------------------------------------------------------------------------
// Titles and descriptions (unique per page; tests/hubs.test.ts proves it)

export function pageTitle(page: HubPage): string {
  const month = monthYear(snapshotDate());
  if (page.kind === 'company') {
    const name = page.company!.name;
    return fitFirst(
      [`${name} remote jobs: ${plural(page.count, 'open role')}`, `${name} remote jobs`],
      TITLE_MAX,
    );
  }
  if (page.kind === 'salary') {
    const pay = payFor(page.jobs, 1).annualUsd!;
    const subject = subjectText(page.facets[0]);
    return fitFirst(
      [
        `Remote ${subject} salary: ${usdK(pay.median)} median from ${count(pay.n)} postings (${month})`,
        `Remote ${subject} salary: ${usdK(pay.median)} median from ${count(pay.n)} postings`,
        `Remote ${subject} salary: ${usdK(pay.median)} median (${month})`,
        `Remote ${subject} salary (${month})`,
      ],
      TITLE_MAX,
    );
  }
  const core = titleCase(pageNames(page).h1);
  const pay = pagePay(page).annualUsd;
  const n = count(page.count);
  return fitFirst(
    [
      ...(pay ? [`${core}: ${n} open, ${usdK(pay.median)} median (${month})`] : []),
      `${core}: ${n} open (${month})`,
      `${core}: ${n} open`,
      core,
    ],
    TITLE_MAX,
  );
}

export function pageDescription(page: HubPage): string {
  const date = shortDate(snapshotDate());
  const stats = pageStats(page);
  const pay = stats.salary;
  const sentences: string[] = [];
  if (page.kind === 'company') {
    const name = page.company!.name;
    sentences.push(
      `${name} has ${plural(page.count, 'open remote developer role')} on DevJobs as of ${date}.`,
    );
  } else if (page.kind === 'salary') {
    const annual = payFor(page.jobs, 1).annualUsd!;
    sentences.push(
      `Median advertised pay for ${pageNames(page).sentence.replace(/ salaries$/, ' jobs')}: ${usd(annual.median)} a year, from ${count(annual.n)} postings stating annual USD pay (${date}).`,
      `Middle half ${usdK(annual.p25)}–${usdK(annual.p75)}.`,
    );
    return trimSentences(sentences);
  } else {
    sentences.push(
      `${capitalize(count(page.count))} ${pageNames(page).sentence} from ${plural(page.companies, 'company', 'companies')}, as of ${date}.`,
    );
  }
  if (page.worldwideJobs?.length)
    sentences.push(`Plus ${count(page.worldwideJobs.length)} open worldwide, counted separately.`);
  if (pay.annualUsd)
    sentences.push(
      `Median pay ${usdK(pay.annualUsd.median)} a year (${count(pay.annualUsd.n)} postings).`,
    );
  else if (pay.disclosed.n) sentences.push(`${percent(pay.disclosed.share)} state their pay.`);
  else sentences.push('None state their pay.');
  sentences.push('Refreshed twice a day from public job boards.');
  return trimSentences(sentences);
}
/** Keep whole sentences while they fit DESCRIPTION_MAX (the first always stays). */
function trimSentences(sentences: string[]): string {
  let out = sentences[0];
  for (const sentence of sentences.slice(1)) {
    if (`${out} ${sentence}`.length > DESCRIPTION_MAX) break;
    out = `${out} ${sentence}`;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The direct answer (first paragraph). The first two sentences answer the query with numbers.

export function directAnswer(page: HubPage): string {
  const date = longDate(snapshotDate());
  const stats = pageStats(page);
  const pay = stats.salary;
  const names = pageNames(page);
  const sentences: string[] = [];
  if (page.kind === 'company') {
    const name = page.company!.name;
    sentences.push(
      `${name} has ${plural(page.count, 'remote developer job')} open on DevJobs as of ${date}.`,
    );
  } else {
    sentences.push(
      `There ${page.count === 1 ? 'is' : 'are'} ${count(page.count)} ${names.sentence} open as of ${date}, from ${plural(page.companies, 'company', 'companies')}.`,
    );
  }
  sentences.push(payClause(pay, page.count));
  const place = page.facets.find(isPlace);
  if (place && page.targeted !== undefined) {
    const listed = page.count;
    const name = placeName(place);
    if (place.kind === 'country' && page.targeted < listed)
      sentences.push(
        `${capitalize(count(page.targeted))} of them name ${name} among ${TARGETED_MAX_COUNTRIES} or fewer countries; ${listed - page.targeted === 1 ? 'the other one includes' : `the other ${count(listed - page.targeted)} include`} it in a longer regional list.`,
      );
    if (page.worldwideJobs?.length)
      sentences.push(
        `Another ${plural(page.worldwideJobs.length, 'job')} ${page.worldwideJobs.length === 1 ? 'is' : 'are'} open to applicants worldwide; ${page.worldwideJobs.length === 1 ? 'it is' : 'they are'} listed separately below and not included in this count.`,
      );
  } else if (page.kind !== 'company' && page.facets[0]?.kind !== 'worldwide' && stats.worldwide)
    sentences.push(
      `${capitalize(count(stats.worldwide))} (${percent(shareOf(stats.worldwide, page.count))}) say they are open worldwide.`,
    );
  if (page.kind === 'company' && stats.worldwide)
    sentences.push(`${capitalize(count(stats.worldwide))} of them say they are open worldwide.`);
  return sentences.join(' ');
}
function payClause(pay: SalaryStats, total: number): string {
  if (!pay.disclosed.n)
    return total === 1 ? 'It does not state its pay.' : 'None of them state their pay.';
  const stating =
    pay.disclosed.n !== total
      ? `${percent(pay.disclosed.share)} state their pay`
      : total === 1
        ? 'It states its pay'
        : 'All of them state their pay';
  if (!pay.annualUsd) return `${stating}.`;
  return `${stating}; the median is ${usd(pay.annualUsd.median)} a year (${plural(pay.annualUsd.n, 'posting')} with annual pay in US dollars).`;
}

// ---------------------------------------------------------------------------------------------
// Facts table

export interface FactRow {
  label: string;
  value: string;
  /** Sample the figure is computed from. */
  basis: string;
}
function topList(items: { label: string; count: number }[], total: number, limit = 5): string {
  return items
    .slice(0, limit)
    .map((item) => `${item.label} ${percent(shareOf(item.count, total))}`)
    .join(' · ');
}
const LEVEL_LABELS: Record<string, string> = {
  intern: 'Intern',
  junior: 'Junior',
  mid: 'Mid',
  senior: 'Senior',
  lead: 'Lead',
};
export function seniorityMix(stats: JobStats): { label: string; count: number }[] {
  const known = stats.seniority.map((item) => ({
    label: LEVEL_LABELS[item.key] ?? item.key,
    count: item.count,
  }));
  const stated = known.reduce((sum, item) => sum + item.count, 0);
  return stated < stats.count
    ? [...known, { label: 'Not stated', count: stats.count - stated }]
    : known;
}
/** Skills most often listed alongside this page's own skill (or all skills for other pages). */
export function coSkills(page: HubPage, stats = pageStats(page)) {
  const own = page.facets.find((facet) => facet.kind === 'skill')?.key;
  return stats.skills
    .filter((item) => item.key !== own)
    .map((item) => ({ key: item.key, label: techLabel(item.key), count: item.count }));
}
export function topCountries(stats: JobStats) {
  return stats.countries.map((item) => ({
    key: item.key,
    label: countryByCode(item.key)?.name ?? item.key,
    count: item.count,
  }));
}

export function factRows(page: HubPage): FactRow[] {
  const stats = pageStats(page);
  const pay = stats.salary;
  const total = page.count;
  const listings = plural(total, 'listing');
  const rows: FactRow[] = [
    { label: 'Open roles', value: count(total), basis: 'Live listings, duplicates merged' },
  ];
  if (page.kind !== 'company')
    rows.push({ label: 'Companies hiring', value: count(page.companies), basis: listings });
  rows.push({
    label: 'Newest listing',
    value: stats.newestPostedAt ? shortDate(stats.newestPostedAt) : 'Date not provided',
    basis: 'Posted or updated date at the source',
  });
  rows.push({
    label: 'State their pay',
    value: `${percent(pay.disclosed.share)} (${count(pay.disclosed.n)})`,
    basis: listings,
  });
  rows.push(
    pay.annualUsd
      ? {
          label: 'Annual pay, USD (25th · median · 75th)',
          value: `${usdK(pay.annualUsd.p25)} · ${usdK(pay.annualUsd.median)} · ${usdK(pay.annualUsd.p75)}`,
          basis: `${plural(pay.annualUsd.n, 'posting')} with an annual USD range`,
        }
      : {
          label: 'Annual pay, USD',
          value: 'Not enough data',
          basis: `Fewer than ${PAY_MIN_SAMPLE} postings state an annual USD range`,
        },
  );
  const place = page.facets.find(isPlace);
  if (place) {
    rows.push({
      label: `Also open worldwide`,
      value: count(page.worldwideJobs?.length ?? 0),
      basis: 'Counted separately, not included above',
    });
    if (place.kind === 'country' && page.targeted !== undefined)
      rows.push({
        label: `Name ${placeName(place)} among ${TARGETED_MAX_COUNTRIES} or fewer countries`,
        value: count(page.targeted),
        basis: listings,
      });
  } else if (page.facets[0]?.kind !== 'worldwide') {
    rows.push({
      label: 'Open worldwide',
      value: `${percent(shareOf(stats.worldwide, total))} (${count(stats.worldwide)})`,
      basis: listings,
    });
    const countries = topCountries(stats);
    if (countries.length)
      rows.push({
        label: 'Countries named most',
        value: topList(countries, total),
        basis: 'Share of listings naming each country',
      });
  }
  const skills = coSkills(page, stats);
  if (skills.length)
    rows.push({
      label: page.facets.some((facet) => facet.kind === 'skill')
        ? 'Most common co-required skills'
        : 'Most common skills',
      value: topList(skills, total),
      basis: 'Share of listings',
    });
  if (!page.facets.some((facet) => facet.kind === 'level'))
    rows.push({
      label: 'Seniority',
      value: topList(seniorityMix(stats), total, 6),
      basis: 'From the title or the source’s level field',
    });
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Questions and answers (rendered with Faq; no FAQPage markup)

export interface QA {
  question: string;
  answer: string;
}
export function pageQuestions(page: HubPage): QA[] {
  const stats = pageStats(page);
  const pay = stats.salary;
  const names = pageNames(page);
  const date = longDate(snapshotDate());
  const subject = page.kind === 'company' ? page.company!.name : names.sentence;
  const out: QA[] = [];
  out.push({
    question:
      page.kind === 'company'
        ? `How many remote developer jobs does ${subject} have open?`
        : `How many ${names.sentence} are open right now?`,
    answer: `${capitalize(plural(page.count, 'listing'))} as of ${date}${page.kind === 'company' ? '' : `, from ${plural(page.companies, 'company', 'companies')}`}. The index refreshes twice a day and drops listings 30 days after their posting date or when the source removes them.`,
  });
  out.push({
    question:
      page.kind === 'company'
        ? `What does ${subject} pay for remote developer roles?`
        : `What do ${names.sentence} pay?`,
    answer: pay.annualUsd
      ? `The median advertised salary is ${usd(pay.annualUsd.median)} a year, and the middle half of ranges falls between ${usd(pay.annualUsd.p25)} and ${usd(pay.annualUsd.p75)}. That is based on ${plural(pay.annualUsd.n, 'posting')} that state an annual range in US dollars; ${percent(pay.disclosed.share)} of all ${count(page.count)} state some pay. Other currencies are not converted.`
      : pay.disclosed.n
        ? `${capitalize(count(pay.disclosed.n))} of ${count(page.count)} listings state pay, too few in annual US dollars (${count(countAnnualUsd(page.jobs))}) to give a reliable median. Each listing shows its pay as the source wrote it.`
        : `None of the ${count(page.count)} listings state pay. We do not estimate salaries.`,
  });
  if (page.kind !== 'company' && stats.companies.length)
    out.push({
      question: `Which companies are hiring for ${names.sentence}?`,
      answer: `Most openings: ${listJoin(stats.companies.slice(0, 5).map((c) => `${c.name} (${count(c.count)})`))}. In total ${plural(page.companies, 'company', 'companies')} have at least one open listing.`,
    });
  const place = page.facets.find(isPlace);
  if (place) {
    const ww = page.worldwideJobs?.length ?? 0;
    out.push({
      question: `Can I apply from ${placeName(place)}?`,
      answer: `The ${count(page.count)} listings here name ${placePhrase(place)} as an eligible location${place.kind === 'region' ? ' or name a country inside it' : ''}. ${ww ? `Another ${count(ww)} say they are open worldwide; they are shown separately. ` : ''}Employers can still restrict time zones or work authorisation, so check each listing.`,
    });
  } else if (page.facets[0]?.kind !== 'worldwide') {
    const countries = topCountries(stats).slice(0, 3);
    out.push({
      question: `Where can I work from?`,
      answer: `${capitalize(count(stats.worldwide))} of ${count(page.count)} (${percent(shareOf(stats.worldwide, page.count))}) say they are open worldwide.${countries.length ? ` The countries named most often are ${listJoin(countries.map((c) => `${c.label} (${count(c.count)})`))}.` : ''} ${count(stats.unknownLocation)} give no location we can read; remote does not always mean anywhere.`,
    });
  }
  if (page.kind === 'company') {
    const skills = coSkills(page, stats).slice(0, 5);
    if (skills.length)
      out.push({
        question: `What skills does ${subject} ask for?`,
        answer: `Most often: ${listJoin(skills.map((s) => `${s.label} (${count(s.count)})`))}, counted across its ${plural(page.count, 'open listing')}.`,
      });
  }
  return out;
}
function countAnnualUsd(jobs: IndexedJob[]): number {
  return salaryStats(jobs, 0).annualUsd?.n ?? 0;
}

// ---------------------------------------------------------------------------------------------
// Methodology (short, shown on every landing page)

export function methodNote(page: HubPage): string {
  const parts = [
    `Counts include live developer listings from ${JOB_SOURCES.length} public job boards, with cross-posted duplicates merged and listings older than 30 days removed.`,
  ];
  const place = page.facets.find(isPlace);
  if (place?.kind === 'country')
    parts.push(
      `A listing counts for ${placeName(place)} only when it names the country; listings open worldwide are reported separately.`,
    );
  if (place?.kind === 'region')
    parts.push(
      `A listing counts for ${placeName(place)} when it names the region (or one nested with it) or a country inside it; listings open worldwide are reported separately.`,
    );
  parts.push(
    `Pay figures use only annual ranges in US dollars as the source published them (midpoints of ranges); nothing is converted or estimated, and a figure is shown only with at least ${PAY_MIN_SAMPLE} postings.`,
  );
  return parts.join(' ');
}

/** The /jobs search with the same facets (noindex). */
export function pageSearchHref(page: HubPage): string {
  if (page.kind === 'company') return `/jobs?q=${encodeURIComponent(page.company!.name)}`;
  return searchHref(page.facets);
}

/**
 * The listings shown on a page: best first (registry order: posting day, then quality), at most
 * LIST_MAX_PER_COMPANY per company so one employer cannot fill the list; the cap is lifted only if
 * the page would otherwise show fewer than `limit`.
 */
export function shownJobs(
  jobs: IndexedJob[],
  limit = LANDING_LIST_SIZE,
  perCompany = LIST_MAX_PER_COMPANY,
): IndexedJob[] {
  const picked: IndexedJob[] = [];
  const counts = new Map<string, number>();
  for (const job of jobs) {
    if (picked.length >= limit) break;
    const key = job.companySlug ?? job.company;
    if ((counts.get(key) ?? 0) >= perCompany) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    picked.push(job);
  }
  if (picked.length < limit)
    for (const job of jobs) {
      if (picked.length >= limit) break;
      if (!picked.includes(job)) picked.push(job);
    }
  // Keep the registry's order (the cap may have skipped ahead).
  const order = new Map(jobs.map((job, index) => [job, index]));
  return picked.sort((a, b) => order.get(a)! - order.get(b)!);
}
