/**
 * The query parameters `GET /api/jobs` accepts: one list shared by the route (paging limits) and
 * the OpenAPI document (/api/openapi.json). Filter parameters are parsed by `filtersFromParams`
 * (src/shared/jobs.ts); tests/seo.test.ts records every parameter the route reads and fails when
 * one is missing here, or when an enum listed here is not accepted by the parser.
 */
import { MIN_PAY_OPTIONS, SORTS, TIMEZONE_OFFSETS } from '@/shared/jobs';
import { REGIONS } from '@/shared/regions';
import { TECH_LABELS, ROLE_INFO } from '@/shared/vocabulary';
import { JOB_SOURCES } from '@/shared/sources';

export const PAGE_MAX = 10_000;
export const LIMIT_DEFAULT = 24;
export const LIMIT_MAX = 100;

export interface ApiParameter {
  name: string;
  description: string;
  schema: {
    type: 'string' | 'integer';
    enum?: readonly string[];
    minimum?: number;
    maximum?: number;
    default?: string | number;
    maxLength?: number;
    pattern?: string;
  };
  example?: string;
}

export const JOBS_API_PARAMETERS: readonly ApiParameter[] = [
  {
    name: 'q',
    description:
      'Free-text search over title, company, skills, role, tags and location. Every word must match (whole-word, case-insensitive).',
    schema: { type: 'string', maxLength: 150 },
    example: 'react typescript',
  },
  {
    name: 'location',
    description: 'Whole-phrase match against the listing’s location text, e.g. "Canada".',
    schema: { type: 'string', maxLength: 100 },
  },
  {
    name: 'experience',
    description: 'Seniority detected from the source level, title and description.',
    schema: { type: 'string', enum: ['intern', 'junior', 'mid', 'senior', 'lead'] },
  },
  {
    name: 'type',
    description: 'Employment type.',
    schema: {
      type: 'string',
      enum: ['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'INTERN', 'TEMPORARY', 'VOLUNTEER', 'OTHER'],
    },
  },
  {
    name: 'days',
    description: 'Only listings posted (or updated) within this many days.',
    schema: { type: 'string', enum: ['1', '7', '30'] },
  },
  {
    name: 'salary',
    description: '`1`: only listings that publish a salary.',
    schema: { type: 'string', enum: ['1'] },
  },
  {
    name: 'source',
    description: 'Exact source job board name. Sources that restrict redistribution never appear.',
    schema: { type: 'string', maxLength: 50 },
    example: JOB_SOURCES[0].name,
  },
  {
    name: 'skill',
    description: 'Technology slug detected in the listing.',
    schema: { type: 'string', enum: Object.keys(TECH_LABELS) },
    example: 'react',
  },
  {
    name: 'role',
    description: 'Primary role slug.',
    schema: { type: 'string', enum: Object.keys(ROLE_INFO) },
    example: 'backend',
  },
  {
    name: 'country',
    description:
      'ISO 3166-1 alpha-2 code. Matches listings that name the country, plus listings explicitly open worldwide unless `strict=1`.',
    schema: { type: 'string', pattern: '^[A-Za-z]{2}$' },
    example: 'DE',
  },
  {
    name: 'region',
    description:
      'Region slug. Matches listings that name the region (or a related one), name a member country, or are explicitly worldwide unless `strict=1`.',
    schema: { type: 'string', enum: REGIONS.map((region) => region.slug) },
    example: 'europe',
  },
  {
    name: 'strict',
    description:
      '`1`: with `country` or `region`, only listings that explicitly name it (excludes worldwide listings).',
    schema: { type: 'string', enum: ['1'] },
  },
  {
    name: 'tz',
    description:
      'Your UTC offset in hours. Matches listings that accept a time zone within one hour of it (on the 24-hour clock), plus listings that state no time zones unless `tz_only=1`. Few sources state time zones, so most results are listings that do not.',
    schema: { type: 'string', enum: TIMEZONE_OFFSETS.map(String) },
    example: '5.5',
  },
  {
    name: 'tz_only',
    description: '`1`: with `tz`, only listings that state the time zones they accept.',
    schema: { type: 'string', enum: ['1'] },
  },
  {
    name: 'min_pay',
    description:
      'Only listings that state yearly pay in US dollars reaching this amount (the top of a range counts). Other currencies and hourly or monthly pay are never converted, so they never match.',
    schema: { type: 'string', enum: MIN_PAY_OPTIONS },
    example: '100000',
  },
  {
    name: 'visa',
    description:
      '`1`: only listings whose own text says they sponsor visas or work permits. Listings that say nothing about visas never match.',
    schema: { type: 'string', enum: ['1'] },
  },
  {
    name: 'relocation',
    description: '`1`: only listings whose own text offers relocation help.',
    schema: { type: 'string', enum: ['1'] },
  },
  {
    name: 'sort',
    description:
      '`newest` (default), `company` (A–Z) or `salary` (structured annual USD pay first; currencies are never converted).',
    schema: { type: 'string', enum: SORTS, default: 'newest' },
  },
  {
    name: 'page',
    description: '1-based page number.',
    schema: { type: 'integer', minimum: 1, maximum: PAGE_MAX, default: 1 },
  },
  {
    name: 'limit',
    description: 'Results per page.',
    schema: { type: 'integer', minimum: 1, maximum: LIMIT_MAX, default: LIMIT_DEFAULT },
  },
];
