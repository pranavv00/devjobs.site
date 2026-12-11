/** Limits on the skills list kept in this browser (see validateSkills in ./storage). */
export const MAX_SKILLS = 20;
export const MAX_SKILL_LENGTH = 40;

/**
 * Adds comma-separated skills to the list, or explains why it can't, so nothing the user typed
 * is dropped without a word by validateSkills' length and count limits.
 */
export function addSkills(
  current: string[],
  input: string,
): { skills: string[]; error?: undefined } | { skills?: undefined; error: string } {
  const typed = [
    ...new Set(
      input
        .split(',')
        .map((skill) => skill.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const tooLong = typed.find((skill) => skill.length > MAX_SKILL_LENGTH);
  if (tooLong)
    return {
      error: `“${tooLong.slice(0, 20)}…” is too long. Keep each skill to ${MAX_SKILL_LENGTH} characters.`,
    };
  const added = typed.filter((skill) => !current.includes(skill));
  const room = MAX_SKILLS - current.length;
  if (added.length > room)
    return {
      error: `Only ${room} more skill${room === 1 ? ' fits' : 's fit'} (${MAX_SKILLS} max). Remove one or add fewer.`,
    };
  return { skills: [...current, ...added] };
}
