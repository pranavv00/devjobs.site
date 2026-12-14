import index from '@/generated/job-index.json';
import { getActiveJobs } from '@/shared/catalog';

/**
 * Deploy fingerprint for automation (scripts/seo/notify.ts): which commit is live, when it was
 * built, how many jobs it serves. Prerendered once at build time, so the values describe the build.
 */
export const dynamic = 'force-static';

// Commit SHA variables set by each build platform (first match wins):
// Cloudflare Workers Builds, Vercel, GitHub Actions.
const SHA_VARIABLES = ['WORKERS_CI_COMMIT_SHA', 'VERCEL_GIT_COMMIT_SHA', 'GITHUB_SHA'] as const;

function buildCommit(): string | null {
  for (const name of SHA_VARIABLES) {
    const value = process.env[name]?.trim().toLowerCase();
    if (value && /^[0-9a-f]{40}$/.test(value)) return value;
  }
  return null;
}

export function GET() {
  // If a host ever serves this without the prerendered copy (e.g. an OpenNext deploy that skipped
  // cache population), the handler runs per request: report the build time as unknown, not "now".
  const prerendering = process.env.NEXT_PHASE === 'phase-production-build';
  return Response.json(
    {
      commit: buildCommit(),
      builtAt: prerendering ? new Date().toISOString() : null,
      snapshotAt: (index as { snapshotAt?: string }).snapshotAt ?? null,
      activeJobs: getActiveJobs().length,
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'X-Robots-Tag': 'noindex',
      },
    },
  );
}
