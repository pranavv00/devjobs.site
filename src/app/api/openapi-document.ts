/**
 * OpenAPI 3.1 description of the public job API, served at /api/openapi.json. Parameters come from
 * the list the route itself uses (./jobs/parameters.ts), so the document cannot drift from it.
 */
import { SITE_NAME, SITE_URL } from '@/shared/seo';
import { JOB_SOURCES, canSyndicate } from '@/shared/sources';
import { JOBS_API_PARAMETERS } from './jobs/parameters';

export const ATTRIBUTION_TERMS =
  'Each listing belongs to its employer and to the job board it was collected from (`source`). ' +
  'When you show a listing, name that source and link to the listing’s original `url`, and send ' +
  'applicants there: DevJobs does not handle applications. Listings from boards that restrict ' +
  'redistribution are never included. Data is provided as is, refreshed about twice a day; ' +
  'confirm salary, location eligibility and availability on the original listing.';

const string = { type: 'string' } as const;
const stringList = { type: 'array', items: string } as const;

export function openApiDocument() {
  const syndicated = JOB_SOURCES.filter((source) => canSyndicate({ source: source.name })).map(
    (source) => source.name,
  );
  return {
    openapi: '3.1.0',
    info: {
      title: `${SITE_NAME} job API`,
      version: '1.0.0',
      summary: 'Remote developer job listings aggregated from public job boards.',
      description: `Search live remote developer listings. No key is needed. Be gentle: responses are cached for five minutes, so polling faster gains nothing.\n\n**Attribution.** ${ATTRIBUTION_TERMS}\n\nSources currently included: ${syndicated.join(', ')}.`,
      termsOfService: `${SITE_URL}/terms`,
      'x-attribution': ATTRIBUTION_TERMS,
    },
    servers: [{ url: SITE_URL }],
    externalDocs: { description: 'Job pages and feed', url: `${SITE_URL}/jobs` },
    paths: {
      '/api/jobs': {
        get: {
          operationId: 'searchJobs',
          summary: 'Search live job listings',
          description:
            'Filters combine with AND. Unknown or malformed parameter values are ignored rather than rejected. Results never include listings from sources that restrict redistribution.',
          parameters: JOBS_API_PARAMETERS.map((parameter) => ({
            name: parameter.name,
            in: 'query',
            required: false,
            description: parameter.description,
            schema: parameter.schema,
            ...(parameter.example ? { example: parameter.example } : {}),
          })),
          responses: {
            '200': {
              description: 'One page of matching listings.',
              headers: {
                'X-Robots-Tag': { description: 'Always `noindex`.', schema: string },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/JobPage' } },
              },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        JobPage: {
          type: 'object',
          required: ['jobs', 'total', 'page', 'limit'],
          properties: {
            jobs: { type: 'array', items: { $ref: '#/components/schemas/Job' } },
            total: { type: 'integer', description: 'Matching listings across all pages.' },
            page: { type: 'integer' },
            limit: { type: 'integer' },
          },
        },
        Job: {
          type: 'object',
          required: [
            'id',
            'slug',
            'title',
            'company',
            'url',
            'source',
            'posted_at',
            'salary',
            'location',
            'tags',
            'excerpt',
            'experience',
            'employmentType',
            'archived',
          ],
          properties: {
            id: { ...string, description: 'Stable identifier.' },
            slug: {
              ...string,
              description: `Page path segment: ${SITE_URL}/jobs/{slug} is the listing on DevJobs.`,
            },
            title: { ...string, description: 'Job title exactly as the source published it.' },
            company: string,
            url: {
              ...string,
              format: 'uri',
              description: 'The original listing on the source board. Link here.',
            },
            source: { ...string, description: 'Job board the listing comes from.' },
            posted_at: {
              ...string,
              format: 'date-time',
              description: 'Publication time; an update time when `dateKind` is `updated`.',
            },
            dateKind: {
              ...string,
              enum: ['updated'],
              description: 'Present when the source gave only an update time.',
            },
            salary: {
              ...string,
              description: 'Salary text as published; empty when not disclosed.',
            },
            location: { ...string, description: 'Location text as published.' },
            locationLabel: { ...string, description: 'Short normalised location label.' },
            countries: {
              ...stringList,
              description: 'ISO-2 countries the source or the location text names.',
            },
            worldwide: {
              type: 'boolean',
              description: 'The listing explicitly says it is open worldwide.',
            },
            tags: stringList,
            skills: { ...stringList, description: 'Technology slugs (see the `skill` parameter).' },
            role: { ...string, description: 'Role slug (see the `role` parameter).' },
            excerpt: { ...string, description: 'Opening of the description, plain text.' },
            experience: string,
            employmentType: string,
            archived: { type: 'boolean' },
            companyLogo: { ...string, format: 'uri' },
            lang: { ...string, description: 'Two-letter language when not English.' },
          },
        },
      },
    },
  };
}
