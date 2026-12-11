/**
 * Public entry point of the landing-page system (server only: it reads the job index).
 *
 * - hub-registry.ts: which pages exist, whether they are indexable, their listings and lastmod.
 * - hub-copy.ts: names, titles, descriptions, the direct answer, facts and questions.
 * - hub-links.ts: related pages, links for a job, homepage and footer links.
 * - hub-config.ts: thresholds and the small fixed vocabulary.
 *
 * Client components must not import this module (it would bundle the job index); pass computed
 * links down from a server component instead.
 */
export * from './hub-registry';
export * from './hub-copy';
export {
  companyHref,
  footerSpecialtyLinks,
  homeBrowseSections,
  hubLinksForJob,
  legacyCategoryTarget,
  relatedGroups,
  type BrowseLink,
  type BrowseSection,
  type RelatedGroup,
  type RelatedLink,
} from './hub-links';
export * as hubConfig from './hub-config';
