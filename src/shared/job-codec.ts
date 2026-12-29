/**
 * Compact, column-oriented encoding of job listings. Used for the index bundled into the Worker
 * (`kind: 'index'`, scripts/build-job-data.ts → catalog.ts) and for the `/matches` browser payload
 * (`kind: 'summaries'`, no server-only facts). Browser-safe: no Node or taxonomy imports.
 *
 * Lossless for every field except `excerpt`, which is not encoded (it lives in the detail chunks;
 * decoded records carry `excerpt: ''`). Runtime fields (`duplicateOf`, `alsoListedOn`) and
 * `companySlug` (derived when the catalog loads) are not encoded either.
 *
 * Size levers, each with an exact fallback so decoding never invents a value:
 * - derived when reproducible: id (hash of url), slug (title+company+id), salary text (structured
 *   pay), the skill-label prefix of `tags`, `detail` (array position);
 * - dictionaries for repeated strings (company, logo, location, tags, sources, time zones, …);
 * - url split into a shared prefix and a remainder; dates as seconds, posting dates delta-coded.
 */
import type { IndexedJob } from './job-files';
import { generateJobSlug, stableId, type JobSummary, type SalaryDetails } from './jobs';
import { techLabel } from './vocabulary';

export const JOB_CODEC_FORMAT = 'devjobs-jobs';
export const JOB_CODEC_VERSION = 1;

export interface EncodedJobs {
  format: typeof JOB_CODEC_FORMAT;
  v: typeof JOB_CODEC_VERSION;
  /** `index`: catalog records with server facts. `summaries`: browser-safe `JobSummary` fields. */
  kind: 'index' | 'summaries';
  generatedAt?: string;
  /** When the scraper last refreshed the listings; unlike `generatedAt`, a code-only rebuild does not move it. */
  snapshotAt?: string;
  n: number;
  /** Dictionaries; columns store 1-based references, 0 = field absent. */
  d: Record<string, string[]>;
  c: Record<string, unknown[]>;
}

type Encodable = JobSummary & Partial<Omit<IndexedJob, keyof JobSummary>>;

const SUMMARY_KEYS = new Set([
  'id',
  'slug',
  'title',
  'company',
  'url',
  'source',
  'posted_at',
  'dateKind',
  'salary',
  'location',
  'tags',
  'experience',
  'employmentType',
  'archived',
  'companyLogo',
  'skills',
  'role',
  'countries',
  'worldwide',
  'lang',
  'locationLabel',
]);
const INDEX_KEYS = new Set([
  ...SUMMARY_KEYS,
  'regions',
  'geo',
  'quality',
  'salaryDetails',
  'dupGroup',
  'dupRank',
  'allowSyndication',
  'validThrough',
  'timezones',
  'visa',
  'relocation',
  'detail',
]);
/** Accepted on input but intentionally not encoded (see module comment). */
const NOT_ENCODED = new Set(['excerpt', 'companySlug', 'duplicateOf', 'alsoListedOn']);

/** Thousands-separated amount without Intl, so build and Worker runtimes format identically. */
function amount(value: number): string {
  const [whole, fraction] = String(value).split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (fraction ? `.${fraction}` : '');
}
/** The salary text sources write for structured pay ("USD 120,000 – 150,000 / year"). */
export function formatPay(pay: SalaryDetails): string {
  const range =
    pay.min !== undefined && pay.max !== undefined
      ? `${amount(pay.min)} – ${amount(pay.max)}`
      : amount((pay.min ?? pay.max)!);
  return `${pay.currency} ${range} / ${pay.period.toLowerCase()}`;
}

const URL_PREFIX = /^[a-z]+:\/\/[^/]+\/[^/]*\//;
/** Seconds for an ISO timestamp that round-trips exactly through `toISOString`, else undefined. */
function seconds(iso: string): number | undefined {
  const time = Date.parse(iso);
  return Number.isFinite(time) && time % 1000 === 0 && new Date(time).toISOString() === iso
    ? time / 1000
    : undefined;
}
const isoFromSeconds = (value: number) => new Date(value * 1000).toISOString();

function dictionary() {
  const values: string[] = [];
  const index = new Map<string, number>();
  return {
    values,
    ref(value: string | undefined): number {
      if (value === undefined) return 0;
      let ref = index.get(value);
      if (ref === undefined) index.set(value, (ref = values.push(value)));
      return ref;
    },
  };
}

function encode(
  jobs: readonly Encodable[],
  kind: EncodedJobs['kind'],
  generatedAt?: string,
  snapshotAt?: string,
): EncodedJobs {
  const allowed = kind === 'index' ? INDEX_KEYS : SUMMARY_KEYS;
  const names = [
    'company',
    'urlPrefix',
    'source',
    'location',
    'locationLabel',
    'tag',
    'skill',
    'experience',
    'employmentType',
    'logo',
    'role',
    'lang',
    'region',
    'geo',
    'currency',
    'period',
    'timezones',
  ] as const;
  const dict = Object.fromEntries(names.map((name) => [name, dictionary()])) as Record<
    (typeof names)[number],
    ReturnType<typeof dictionary>
  >;
  const columns: Record<string, unknown[]> = {};
  const push = (name: string, value: unknown) => (columns[name] ??= []).push(value);
  let previous = 0;
  jobs.forEach((job, position) => {
    if (kind === 'index') {
      for (const key of Object.keys(job))
        if (!allowed.has(key) && !NOT_ENCODED.has(key))
          throw new Error(`job-codec: field "${key}" has no encoding; add it to job-codec.ts`);
      if (job.detail !== position)
        throw new Error(`job-codec: ${job.slug} detail ${job.detail} ≠ position ${position}`);
    }
    push('id', job.id === stableId(job.url) ? 0 : job.id);
    push('slug', job.slug === generateJobSlug(job) ? 0 : job.slug);
    push('title', job.title);
    push('company', dict.company.ref(job.company));
    const prefix = URL_PREFIX.exec(job.url)?.[0] ?? '';
    push('urlP', dict.urlPrefix.ref(prefix));
    push('urlR', job.url.slice(prefix.length));
    push('source', dict.source.ref(job.source));
    const posted = seconds(job.posted_at);
    if (posted === undefined) push('posted', job.posted_at);
    else {
      push('posted', posted - previous);
      previous = posted;
    }
    push('updated', job.dateKind === 'updated' ? 1 : 0);
    const pay = kind === 'index' ? job.salaryDetails : undefined;
    push('salary', pay && job.salary === formatPay(pay) ? 0 : job.salary);
    push('location', dict.location.ref(job.location));
    const labels = (job.skills ?? []).map(techLabel);
    const derived = labels.every((label, i) => job.tags[i] === label);
    push(
      'tags',
      derived
        ? job.tags.slice(labels.length).map((tag) => dict.tag.ref(tag))
        : [-1, ...job.tags.map((tag) => dict.tag.ref(tag))],
    );
    push('experience', dict.experience.ref(job.experience));
    push('employmentType', dict.employmentType.ref(job.employmentType));
    push('archived', job.archived ? 1 : 0);
    push('logo', dict.logo.ref(job.companyLogo || undefined));
    push('skills', job.skills?.length ? job.skills.map((skill) => dict.skill.ref(skill)) : 0);
    push('role', dict.role.ref(job.role || undefined));
    for (const code of job.countries ?? [])
      if (!/^[A-Z]{2}$/.test(code)) throw new Error(`job-codec: bad country ${code} (${job.slug})`);
    push('countries', job.countries?.join('') ?? '');
    push('worldwide', job.worldwide ? 1 : 0);
    push('lang', dict.lang.ref(job.lang || undefined));
    push('locationLabel', dict.locationLabel.ref(job.locationLabel || undefined));
    if (kind !== 'index') return;
    push('regions', job.regions?.length ? job.regions.map((r) => dict.region.ref(r)) : 0);
    push('geo', dict.geo.ref(job.geo));
    push('quality', job.quality ?? null);
    push('payMin', pay?.min ?? null);
    push('payMax', pay?.max ?? null);
    push('currency', dict.currency.ref(pay?.currency));
    push('period', dict.period.ref(pay?.period));
    push('dupGroup', job.dupGroup ?? 0);
    push('dupRank', job.dupRank ?? null);
    push('syndicate', job.allowSyndication === undefined ? 0 : job.allowSyndication ? 2 : 1);
    const expires = job.validThrough ? seconds(job.validThrough) : undefined;
    push('validThrough', job.validThrough ? (expires ?? job.validThrough) : 0);
    // Whole offset lists repeat across listings (one board sends the same few), so one
    // dictionary entry per distinct list.
    for (const offset of job.timezones ?? [])
      if (!Number.isFinite(offset))
        throw new Error(`job-codec: bad offset ${offset} (${job.slug})`);
    push('tz', dict.timezones.ref(job.timezones?.length ? job.timezones.join(',') : undefined));
    // 0 = the listing says nothing, 1 = offers sponsorship, 2 = says it can't sponsor.
    push('visa', job.visa === 'offered' ? 1 : job.visa === 'not-offered' ? 2 : 0);
    push('relocation', job.relocation ? 1 : 0);
  });
  return {
    format: JOB_CODEC_FORMAT,
    v: JOB_CODEC_VERSION,
    kind,
    ...(generatedAt ? { generatedAt } : {}),
    ...(snapshotAt ? { snapshotAt } : {}),
    n: jobs.length,
    d: Object.fromEntries(names.map((name) => [name, dict[name].values])),
    c: columns,
  };
}

/** Bundled catalog index. Records must be in snapshot order with `detail` = position. */
export function encodeIndex(
  jobs: readonly IndexedJob[],
  generatedAt?: string,
  snapshotAt?: string,
): EncodedJobs {
  return encode(jobs, 'index', generatedAt, snapshotAt);
}
/** Browser payload: only `JobSummary` fields are read, so server facts can never leak. */
export function encodeSummaries(jobs: readonly JobSummary[]): EncodedJobs {
  return encode(jobs, 'summaries');
}

function check(payload: unknown, kind: EncodedJobs['kind']): EncodedJobs {
  const data = payload as EncodedJobs;
  if (
    !data ||
    data.format !== JOB_CODEC_FORMAT ||
    data.v !== JOB_CODEC_VERSION ||
    data.kind !== kind ||
    !Number.isInteger(data.n)
  )
    throw new Error(`job-codec: expected ${JOB_CODEC_FORMAT} v${JOB_CODEC_VERSION} ${kind}`);
  for (const [name, column] of Object.entries(data.c))
    if (!Array.isArray(column) || column.length !== data.n)
      throw new Error(`job-codec: column ${name} has the wrong length`);
  return data;
}

function decode(data: EncodedJobs): Encodable[] {
  const { c, d } = data;
  const lookup = (name: string, ref: unknown) => (ref ? d[name][(ref as number) - 1] : undefined);
  const jobs: Encodable[] = new Array(data.n);
  let previous = 0;
  for (let i = 0; i < data.n; i++) {
    const url = (lookup('urlPrefix', c.urlP[i]) ?? '') + (c.urlR[i] as string);
    const title = c.title[i] as string;
    const company = lookup('company', c.company[i])!;
    const id = c.id[i] === 0 ? stableId(url) : (c.id[i] as string);
    const postedCell = c.posted[i];
    let posted_at: string;
    if (typeof postedCell === 'number') {
      previous += postedCell;
      posted_at = isoFromSeconds(previous);
    } else posted_at = postedCell as string;
    const skills = c.skills[i] ? (c.skills[i] as number[]).map((r) => lookup('skill', r)!) : [];
    const tagRefs = c.tags[i] as number[];
    const tags =
      tagRefs[0] === -1
        ? tagRefs.slice(1).map((r) => lookup('tag', r)!)
        : [...skills.map(techLabel), ...tagRefs.map((r) => lookup('tag', r)!)];
    const companyLogo = lookup('logo', c.logo[i]);
    const role = lookup('role', c.role[i]);
    const countries = c.countries[i] as string;
    const lang = lookup('lang', c.lang[i]);
    const locationLabel = lookup('locationLabel', c.locationLabel[i]);
    let salaryDetails: SalaryDetails | undefined;
    if (data.kind === 'index' && c.currency[i]) {
      const min = c.payMin[i] as number | null;
      const max = c.payMax[i] as number | null;
      salaryDetails = {} as SalaryDetails;
      if (min !== null) salaryDetails.min = min;
      if (max !== null) salaryDetails.max = max;
      salaryDetails.currency = lookup('currency', c.currency[i])!;
      salaryDetails.period = lookup('period', c.period[i])!;
    }
    const salaryCell = c.salary[i];
    // Direct assignment (not conditional spreads): decoding runs once per isolate on 6k records.
    const job = {
      id,
      slug: c.slug[i] === 0 ? generateJobSlug({ id, title, company }) : (c.slug[i] as string),
      title,
      company,
      url,
      source: lookup('source', c.source[i])!,
      posted_at,
    } as Encodable;
    if (c.updated[i]) job.dateKind = 'updated';
    job.salary =
      salaryCell === 0 && salaryDetails ? formatPay(salaryDetails) : (salaryCell as string);
    job.location = lookup('location', c.location[i])!;
    job.tags = tags;
    job.excerpt = '';
    job.experience = lookup('experience', c.experience[i])!;
    job.employmentType = lookup('employmentType', c.employmentType[i])!;
    job.archived = c.archived[i] === 1;
    if (companyLogo) job.companyLogo = companyLogo;
    if (skills.length) job.skills = skills;
    if (role) job.role = role;
    if (countries) job.countries = countries.match(/../g)!;
    if (c.worldwide[i]) job.worldwide = true;
    if (lang) job.lang = lang;
    if (locationLabel) job.locationLabel = locationLabel;
    if (data.kind === 'index') {
      if (c.regions[i]) job.regions = (c.regions[i] as number[]).map((r) => lookup('region', r)!);
      const geo = lookup('geo', c.geo[i]) as IndexedJob['geo'];
      if (geo) job.geo = geo;
      if (c.quality[i] !== null) job.quality = c.quality[i] as number;
      if (salaryDetails) job.salaryDetails = salaryDetails;
      if (c.dupGroup[i]) {
        job.dupGroup = c.dupGroup[i] as string;
        job.dupRank = c.dupRank[i] as number;
      }
      if (c.syndicate[i]) job.allowSyndication = c.syndicate[i] === 2;
      const expires = c.validThrough[i];
      if (expires)
        job.validThrough = typeof expires === 'number' ? isoFromSeconds(expires) : String(expires);
      // Absent in an index built before the column existed.
      const zones = c.tz ? lookup('timezones', c.tz[i]) : undefined;
      if (zones) job.timezones = zones.split(',').map(Number);
      // Absent (undefined column) in an index built before these columns existed.
      if (c.visa?.[i]) job.visa = c.visa[i] === 1 ? 'offered' : 'not-offered';
      if (c.relocation?.[i]) job.relocation = true;
      job.detail = i;
    }
    jobs[i] = job;
  }
  return jobs;
}

/** Catalog records from the bundled index (server only). */
export function decodeIndex(payload: unknown): IndexedJob[] {
  return decode(check(payload, 'index')) as IndexedJob[];
}
/**
 * Browser decoder for `/matches/jobs.json`. Also accepts the previous plain-array payload so a
 * cached response from before the format change still works.
 */
export function decodeSummaries(payload: unknown): JobSummary[] {
  if (Array.isArray(payload)) return payload as JobSummary[];
  return decode(check(payload, 'summaries'));
}
