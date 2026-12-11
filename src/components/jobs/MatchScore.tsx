'use client';
import { matchScore, type JobSummary } from '@/shared/jobs';
import { useSkills } from '@/shared/storage';
import { Badge } from '@/components/ui/Badge';

/**
 * Keyword overlap with the visitor's saved skills. Renders nothing until skills exist, so
 * server HTML and hydration agree (skills live only in this browser), and nothing for 0%:
 * a row of "0% match" badges is noise, and absence already says "no overlap".
 */
export function MatchScore({ job }: { job: JobSummary }) {
  const { skills } = useSkills();
  if (!skills.length) return null;
  const score = matchScore(job, skills);
  if (score <= 0) return null;
  return (
    <span data-match-score={score}>
      <Badge
        tone="accent"
        title={`Keyword overlap with your ${skills.length} saved ${skills.length === 1 ? 'skill' : 'skills'}`}
      >
        {score}% match
      </Badge>
    </span>
  );
}
