'use client';
import { matchedSkills, type JobSummary } from '@/shared/jobs';
import { useSkills } from '@/shared/storage';
import { Badge } from '@/components/ui/Badge';
import styles from './MatchScore.module.css';

/**
 * How many of the visitor's saved skills a listing mentions, as a count ("2 of 3 skills"), not a
 * percentage. Why: with one saved skill every React job read "100% match", which oversold a single
 * keyword.
 *
 * Job rows show the count only: the tag line is one fixed-height row, and the row link covers the
 * badge, so a tooltip would never show. Screen readers still hear the names. The job page
 * (`detailed`) shows the names as plain text beside the badge, so a long list wraps instead of
 * widening the page (the badge itself never wraps).
 *
 * Renders nothing until skills exist, so server HTML and hydration agree (skills live only in this
 * browser), and nothing for no overlap: absence already says that.
 */
export function MatchScore({ job, detailed = false }: { job: JobSummary; detailed?: boolean }) {
  const { skills } = useSkills();
  if (!skills.length) return null;
  const matched = matchedSkills(job, skills);
  if (!matched.length) return null;
  const count =
    skills.length === 1 ? 'Matches your skill' : `${matched.length} of ${skills.length} skills`;
  const names = (
    <>
      <span className="sr-only">: </span>
      {matched.join(', ')}
    </>
  );
  // data-match-score keeps the share (0–100) as a test and debugging hook; it is not shown.
  const score = Math.round((matched.length / skills.length) * 100);
  return detailed ? (
    <span data-match-score={score} className={styles.detailed}>
      <Badge tone="accent">{count}</Badge>
      <span className={styles.names}>{names}</span>
    </span>
  ) : (
    <span data-match-score={score}>
      <Badge tone="accent">
        {count}
        <span className="sr-only">{names}</span>
      </Badge>
    </span>
  );
}
