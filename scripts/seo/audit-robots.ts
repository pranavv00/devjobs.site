/**
 * robots.txt parsing and matching as Google documents it (RFC 9309): groups of user-agent lines,
 * the most specific matching group wins (else `*`), the longest matching rule wins and `Allow`
 * wins a tie. `*` matches any run of characters, a trailing `$` anchors the end.
 */

export interface RobotsGroup {
  agents: string[];
  rules: { allow: boolean; path: string }[];
  /** Other `field: value` lines inside the group (e.g. Content-Signal). */
  extensions: { field: string; value: string }[];
}

export interface ParsedRobots {
  groups: RobotsGroup[];
  sitemaps: string[];
  /** Lines that are neither comments, blank, nor `field: value`. */
  invalidLines: { line: number; text: string }[];
  /** Rules that appear before any user-agent line (ignored by crawlers). */
  orphanRules: number;
}

export function parseRobots(text: string): ParsedRobots {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  const invalidLines: { line: number; text: string }[] = [];
  let orphanRules = 0;
  let current: RobotsGroup | undefined;
  let lastWasAgent = false;
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) {
      invalidLines.push({ line: index + 1, text: raw });
      return;
    }
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === 'sitemap') {
      sitemaps.push(value);
      return;
    }
    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [], extensions: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      return;
    }
    lastWasAgent = false;
    if (!current) {
      orphanRules++;
      return;
    }
    if (field === 'allow' || field === 'disallow') {
      // An empty Disallow allows everything; it is not a rule.
      if (value) current.rules.push({ allow: field === 'allow', path: value });
    } else current.extensions.push({ field: match[1], value });
  });
  return { groups, sitemaps, invalidLines, orphanRules };
}

/** The group a crawler obeys: the longest user-agent token contained in its product token. */
export function groupFor(robots: ParsedRobots, agent: string): RobotsGroup | undefined {
  const name = agent.toLowerCase();
  let best: { group: RobotsGroup; length: number } | undefined;
  for (const group of robots.groups)
    for (const token of group.agents)
      if (token !== '*' && name.startsWith(token) && (!best || token.length > best.length))
        best = { group, length: token.length };
  if (best) {
    // Groups naming the same agent are merged by crawlers.
    const token = best.group.agents.find((t) => name.startsWith(t))!;
    return merge(robots.groups.filter((g) => g.agents.includes(token)));
  }
  const star = robots.groups.filter((g) => g.agents.includes('*'));
  return star.length ? merge(star) : undefined;
}

function merge(groups: RobotsGroup[]): RobotsGroup {
  return {
    agents: groups.flatMap((g) => g.agents),
    rules: groups.flatMap((g) => g.rules),
    extensions: groups.flatMap((g) => g.extensions),
  };
}

function rulePattern(path: string): RegExp {
  const anchored = path.endsWith('$');
  const body = (anchored ? path.slice(0, -1) : path)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** Whether `agent` may fetch `pathAndQuery` (e.g. "/jobs?q=x"). No group means allowed. */
export function isAllowed(robots: ParsedRobots, agent: string, pathAndQuery: string): boolean {
  const group = groupFor(robots, agent);
  if (!group) return true;
  let best: { allow: boolean; length: number } | undefined;
  for (const rule of group.rules) {
    if (!rulePattern(rule.path).test(pathAndQuery)) continue;
    const length = rule.path.length;
    if (!best || length > best.length || (length === best.length && rule.allow))
      best = { allow: rule.allow, length };
  }
  return best ? best.allow : true;
}
