/**
 * Technology and role taxonomy with evidence-tiered detection.
 *
 * Precision beats recall. Evidence tiers, strongest first:
 *   1. the job title,
 *   2. curated source tags / categories ("Java-Developer", RemoteOK "golang"),
 *   3. the description. Description mentions inside "one of Python, Go, Rust…" style lists count
 *      half, and ambiguous names (Go, Rust, Swift, R, C, Dart, Scala, Ruby, Java, .NET) need a
 *      score of 2: a strong phrase ("Golang", "SwiftUI", "Ruby on Rails") or repeated mentions.
 *
 * Build-time only (uses RegExp lookbehind and Unicode property escapes); nothing here is shipped
 * to browsers. Runtime code reads the resulting slugs from the generated index.
 */

export interface Technology {
  slug: string;
  label: string;
  /** Case-insensitive whole-token aliases (title, tags and – unless `ambiguous` – descriptions). */
  aliases: string[];
  /** Case-sensitive forms; for ambiguous names these are the only plain mentions counted. */
  exact?: string[];
  /** Description phrases that count as strong evidence (score 2) on their own. */
  strong?: RegExp[];
  /** Extra description phrases worth one mention each. */
  mentions?: RegExp[];
  /** `exact` forms count in titles only (descriptions rely on `strong` / `mentions`). */
  exactInTitleOnly?: boolean;
  /** Name is also an ordinary word or easily part of a laundry list: needs score ≥ 2. */
  ambiguous?: boolean;
  /** Extra exclusion after a match (e.g. "Go-to-market"). */
  notBefore?: string;
  /** Description-tier evidence is ignored when this matches (another sense of the name). */
  veto?: RegExp;
}

const SEP = String.raw`\s*(?:,|\/|&|\band\b|\bor\b)\s*`;

export const TECHNOLOGIES: readonly Technology[] = [
  {
    slug: 'javascript',
    label: 'JavaScript',
    aliases: ['javascript', 'ecmascript', 'es6', 'vanilla js'],
  },
  { slug: 'typescript', label: 'TypeScript', aliases: ['typescript'] },
  { slug: 'python', label: 'Python', aliases: ['python', 'python3'] },
  {
    slug: 'java',
    label: 'Java',
    aliases: [],
    exact: ['Java', 'JAVA', 'Java EE', 'J2EE', 'Java 8', 'Java 11', 'Java 17', 'Java 21'],
    ambiguous: true,
    strong: [
      /\bJava\s+(?:developer|engineer|programming|backend|services|microservices|ecosystem|stack)\b/i,
      /\b(?:J2EE|JVM)\b/,
    ],
  },
  { slug: 'kotlin', label: 'Kotlin', aliases: ['kotlin'] },
  {
    slug: 'go',
    label: 'Go',
    aliases: ['golang'],
    exact: ['Go'],
    ambiguous: true,
    notBefore: String.raw`(?![\s\p{Pd}]*(?:[Tt]o\b|[Ll]ive\b|[Gg]etter|[Aa]head\b|[Bb]eyond\b|[Ff]or\b|[Ff]urther\b|[Bb]ig\b|[Ff]ast\b))`,
    exactInTitleOnly: true,
    // A bare capitalised "Go" in prose is usually the verb ("Go deep", "Go!"); count it only
    // inside a list of technologies or after "in/with/using".
    mentions: [
      /(?<=(?:,|\/|&|\(|\band|\bor)\s*)Go\b(?![\s\p{Pd}]*(?:to|live)\b)(?!\s*[!?])/u,
      /\bGo(?=\s*(?:,|\/|&|\)|\band\b|\bor\b)\s*(?:[A-Z]|\.NET|gRPC|iOS))(?![\s\p{Pd}]*(?:to|live)\b)/u,
      /\b(?:in|with|using)\s+Go\b(?![\s\p{Pd}]*(?:to|live|ahead|further|beyond)\b)/u,
    ],
    strong: [
      /\bGolang\b/i,
      /\bGo\s*\(Golang\)/,
      /\bGo\s+(?:developer|engineer|programming|language|services|microservices|codebase|backend)\b/,
      /\b(?:written|built|developed|implemented|code|coding|programming|experience|proficiency|expertise|fluency)\s+(?:in|with)\s+Go\b(?![\s-]*(?:to|live)\b)/,
    ],
  },
  {
    slug: 'rust',
    label: 'Rust',
    aliases: [],
    exact: ['Rust'],
    ambiguous: true,
    notBefore: String.raw`(?!\s+Belt\b)`,
    strong: [
      /\bRust\s+(?:developer|engineer|programming|codebase|services|backend|ecosystem)\b/,
      /\b(?:written|built|code|coding|programming|experience|proficiency|expertise)\s+(?:in|with)\s+Rust\b/,
      /\bTokio\b/,
    ],
  },
  {
    slug: 'c',
    label: 'C',
    aliases: [],
    exact: [],
    ambiguous: true,
    strong: [
      /(?<![\w+#.-])C\s*\/\s*C\+\+/,
      /(?<![\w+#.-])C(?:,|\s+and|\s+or)\s+C\+\+/,
      /\b(?:Embedded|ANSI)\s+C(?![\w+#&'’-])/,
      /(?<![\w+#.-])C\s+(?:programming|language|developer)\b/,
    ],
  },
  { slug: 'cpp', label: 'C++', aliases: ['c++', 'cpp', 'cplusplus', 'c plus plus'] },
  { slug: 'csharp', label: 'C#', aliases: ['c#', 'c sharp', 'csharp'] },
  {
    slug: 'dotnet',
    label: '.NET',
    aliases: ['asp.net', 'dotnet', '.net core', 'asp.net core'],
    exact: ['.NET', '.Net'],
    ambiguous: true,
    strong: [
      /(?<![\p{L}\p{N}])\.NET\s+(?:Core|Framework|developer|engineer|\d)/u,
      /\bASP\.NET\b/i,
      /C#\s*(?:\/|,|and|&)\s*\.NET/,
    ],
  },
  { slug: 'php', label: 'PHP', aliases: ['php'] },
  {
    slug: 'ruby',
    label: 'Ruby',
    aliases: [],
    exact: ['Ruby'],
    ambiguous: true,
    strong: [/\bRuby on Rails\b/i, /\bRuby\s+(?:developer|engineer|programming)\b/],
  },
  {
    slug: 'swift',
    label: 'Swift',
    aliases: ['swiftui'],
    exact: ['Swift'],
    ambiguous: true,
    // OpenStack Swift object storage ("S3/Swift", "Cinder, Swift, Manila").
    veto: /\b(?:OpenStack|Ceph)\b/,

    strong: [
      /\bSwiftUI\b/,
      /\bSwift\s*(?:\/|,|and|&)\s*(?:Objective-C|SwiftUI|UIKit|Kotlin)\b/,
      /\b(?:Objective-C|UIKit)\s*(?:\/|,|and|&)\s*Swift\b/,
    ],
  },
  { slug: 'objective-c', label: 'Objective-C', aliases: ['objective-c', 'objective c', 'objc'] },
  {
    slug: 'dart',
    label: 'Dart',
    aliases: [],
    exact: ['Dart'],
    ambiguous: true,
    strong: [/\bFlutter\s*(?:\/|,|and|&|\()\s*Dart\b/, /\bDart\s*(?:\/|,|and|&)\s*Flutter\b/],
  },
  {
    slug: 'scala',
    label: 'Scala',
    aliases: [],
    exact: ['Scala'],
    ambiguous: true,
    strong: [/\bScala\s+(?:developer|engineer|programming)\b/, /\bAkka\b/],
  },
  { slug: 'elixir', label: 'Elixir', aliases: ['elixir', 'phoenix framework'] },
  {
    slug: 'r',
    label: 'R',
    aliases: [],
    exact: [],
    ambiguous: true,
    strong: [
      new RegExp(String.raw`(?:Python|SQL|SAS|Stata|MATLAB|Julia)${SEP}R(?![\w&'’+#-])`),
      new RegExp(String.raw`(?<![\w&'’.-])R${SEP}(?:Python|SQL|SAS|Stata|MATLAB)\b`),
      /\bR\s+(?:programming|language|packages)\b/,
      /\b(?:RStudio|tidyverse|ggplot2|R Shiny)\b/,
    ],
  },
  { slug: 'sql', label: 'SQL', aliases: ['sql', 't-sql', 'pl/sql', 'tsql'] },
  {
    slug: 'react',
    label: 'React',
    aliases: ['react.js', 'reactjs', 'react js'],
    exact: ['React'],
    notBefore: String.raw`(?!\s+Native)`,
  },
  { slug: 'react-native', label: 'React Native', aliases: ['react native', 'react-native'] },
  { slug: 'nextjs', label: 'Next.js', aliases: ['next.js', 'nextjs'] },
  {
    slug: 'vue',
    label: 'Vue',
    aliases: ['vue.js', 'vuejs', 'vue 3', 'nuxt', 'nuxt.js'],
    exact: ['Vue'],
  },
  { slug: 'angular', label: 'Angular', aliases: ['angularjs', 'angular.js'], exact: ['Angular'] },
  { slug: 'svelte', label: 'Svelte', aliases: ['svelte', 'sveltekit'] },
  {
    slug: 'html-css',
    label: 'HTML/CSS',
    aliases: [
      'html',
      'html5',
      'css',
      'css3',
      'sass',
      'scss',
      'tailwind',
      'tailwindcss',
      'tailwind css',
    ],
  },
  {
    slug: 'nodejs',
    label: 'Node.js',
    aliases: ['node.js', 'nodejs', 'node js'],
    strong: [/\bNode\s+(?:developer|engineer|backend)\b/],
  },
  { slug: 'django', label: 'Django', aliases: ['django'] },
  {
    slug: 'flask',
    label: 'Flask',
    aliases: [],
    exact: ['Flask'],
    ambiguous: true,
    strong: [
      /\b(?:Django|FastAPI|Python)\s*(?:,|\/|or|and)\s*Flask\b/,
      /\bFlask\s*(?:,|\/|or|and)\s*(?:Django|FastAPI)\b/,
    ],
  },
  { slug: 'fastapi', label: 'FastAPI', aliases: ['fastapi'] },
  {
    slug: 'rails',
    label: 'Ruby on Rails',
    aliases: ['ruby on rails', 'ror'],
    exact: ['Rails'],
    ambiguous: true,
    strong: [/\bRuby on Rails\b/i],
  },
  { slug: 'laravel', label: 'Laravel', aliases: ['laravel'] },
  {
    slug: 'spring',
    label: 'Spring',
    aliases: ['spring boot', 'springboot', 'spring framework', 'spring cloud'],
  },
  {
    slug: 'flutter',
    label: 'Flutter',
    aliases: [],
    exact: ['Flutter'],
    // "Flutter Entertainment" (FanDuel's parent company) is not the framework.
    notBefore: String.raw`(?!\s+(?:Entertainment|Group|UK|International)\b)`,
  },
  {
    slug: 'unity',
    label: 'Unity',
    aliases: ['unity3d'],
    exact: ['Unity'],
    ambiguous: true,
    strong: [/\bUnity\s*(?:3D|engine|developer)\b/, /\bUnity\s*(?:\/|,|and|or)\s*(?:Unreal|C#)\b/],
  },
  { slug: 'aws', label: 'AWS', aliases: ['aws', 'amazon web services'] },
  { slug: 'gcp', label: 'Google Cloud', aliases: ['gcp', 'google cloud', 'google cloud platform'] },
  { slug: 'azure', label: 'Azure', aliases: ['azure'] },
  { slug: 'docker', label: 'Docker', aliases: ['docker'] },
  { slug: 'kubernetes', label: 'Kubernetes', aliases: ['kubernetes', 'k8s', 'eks', 'gke', 'aks'] },
  { slug: 'terraform', label: 'Terraform', aliases: ['terraform'] },
  { slug: 'ansible', label: 'Ansible', aliases: ['ansible'] },
  { slug: 'linux', label: 'Linux', aliases: ['linux'] },
  { slug: 'postgresql', label: 'PostgreSQL', aliases: ['postgresql', 'postgres'] },
  { slug: 'mysql', label: 'MySQL', aliases: ['mysql'] },
  { slug: 'mongodb', label: 'MongoDB', aliases: ['mongodb', 'mongo'] },
  { slug: 'redis', label: 'Redis', aliases: ['redis'] },
  { slug: 'elasticsearch', label: 'Elasticsearch', aliases: ['elasticsearch', 'opensearch'] },
  { slug: 'kafka', label: 'Kafka', aliases: ['kafka'] },
  { slug: 'graphql', label: 'GraphQL', aliases: ['graphql'] },
  {
    slug: 'spark',
    label: 'Spark',
    aliases: ['apache spark', 'pyspark', 'spark sql'],
    exact: ['Spark'],
    ambiguous: true,
    strong: [/\b(?:Apache Spark|PySpark)\b/],
  },
  { slug: 'airflow', label: 'Airflow', aliases: ['apache airflow'], exact: ['Airflow'] },
  { slug: 'dbt', label: 'dbt', aliases: [], exact: ['dbt'] },
  { slug: 'snowflake', label: 'Snowflake', aliases: [], exact: ['Snowflake'], ambiguous: true },
  { slug: 'databricks', label: 'Databricks', aliases: ['databricks'], ambiguous: true },
  { slug: 'power-bi', label: 'Power BI', aliases: ['power bi', 'powerbi'] },
  { slug: 'tableau', label: 'Tableau', aliases: ['tableau'] },
  { slug: 'pytorch', label: 'PyTorch', aliases: ['pytorch'] },
  { slug: 'tensorflow', label: 'TensorFlow', aliases: ['tensorflow'] },
  {
    slug: 'machine-learning',
    label: 'Machine learning',
    aliases: ['machine learning', 'deep learning', 'ml engineering'],
    exact: ['ML'],
    ambiguous: true,
    strong: [
      /\b(?:machine|deep) learning\s+(?:models?|engineer|engineering|pipelines?|systems|infrastructure|research)\b/i,
      /\bMLOps\b/i,
    ],
  },
  {
    slug: 'llm',
    label: 'LLMs',
    aliases: [
      'llm',
      'llms',
      'large language model',
      'large language models',
      'generative ai',
      'genai',
      'gen ai',
      'rag',
    ],
    ambiguous: true,
    strong: [
      /\b(?:LLMs?|RAG)\s+(?:applications?|pipelines?|systems|agents?|engineer|fine-tuning)\b/i,
      /\b(?:LangChain|LlamaIndex|fine-tun(?:e|ing) (?:LLMs?|models))\b/i,
    ],
  },
  { slug: 'salesforce', label: 'Salesforce', aliases: ['salesforce', 'sfdc'], ambiguous: true },
  {
    slug: 'sap',
    label: 'SAP',
    aliases: ['abap', 's/4hana', 's4hana'],
    exact: ['SAP'],
    ambiguous: true,
  },
  { slug: 'shopify', label: 'Shopify', aliases: ['shopify'], ambiguous: true },
  { slug: 'wordpress', label: 'WordPress', aliases: ['wordpress'], ambiguous: true },
  { slug: 'solidity', label: 'Solidity', aliases: ['solidity'] },
  { slug: 'selenium', label: 'Selenium', aliases: ['selenium'] },
];

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const LEFT = String.raw`(?<![\p{L}\p{N}_@.])`;
const LEFT_DOT = String.raw`(?<![\p{L}\p{N}_@])`; // for aliases that start with "."
const RIGHT = String.raw`(?![\p{L}\p{N}_+#])`;
function alternation(list: string[], notBefore = ''): string {
  return list
    .map((item) => `${item.startsWith('.') ? LEFT_DOT : LEFT}${escape(item)}${RIGHT}${notBefore}`)
    .join('|');
}

interface Compiled {
  tech: Technology;
  index: number;
  title: RegExp[];
  mention: RegExp[];
  strong: RegExp[];
}
const COMPILED: Compiled[] = TECHNOLOGIES.map((tech, index) => {
  const insensitive = tech.aliases.length
    ? new RegExp(alternation(tech.aliases, tech.notBefore), 'giu')
    : undefined;
  const sensitive = tech.exact?.length
    ? new RegExp(alternation(tech.exact, tech.notBefore), 'gu')
    : undefined;
  const global = (re: RegExp) => new RegExp(re.source, `${re.flags.replace('g', '')}g`);
  const strong = (tech.strong ?? []).map(global);
  const titleList = [insensitive, sensitive, ...strong].filter((re): re is RegExp => Boolean(re));
  return {
    tech,
    index,
    title: titleList,
    mention: [
      insensitive,
      tech.exactInTitleOnly ? undefined : sensitive,
      ...(tech.mentions ?? []).map(global),
    ].filter((re): re is RegExp => Boolean(re)),
    strong,
  };
});
const BY_SLUG = new Map(TECHNOLOGIES.map((tech) => [tech.slug, tech]));
export function technology(slug: string): Technology | undefined {
  return BY_SLUG.get(slug);
}

/** Lowercase key used to compare tags and categories: "Java-Developer" → "java developer". */
export function tagKey(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
// Curated tag/category vocabulary → slug (single tokens and multi-word phrases).
const TAG_ALIASES = new Map<string, string>();
for (const tech of TECHNOLOGIES) {
  TAG_ALIASES.set(tagKey(tech.label), tech.slug);
  for (const alias of [...tech.aliases, ...(tech.exact ?? [])])
    TAG_ALIASES.set(tagKey(alias), tech.slug);
}
for (const [alias, slug] of Object.entries({
  go: 'go',
  rust: 'rust',
  swift: 'swift',
  java: 'java',
  ruby: 'ruby',
  scala: 'scala',
  dart: 'dart',
  c: 'c',
  r: 'r',
  '.net': 'dotnet',
  net: 'dotnet',
  node: 'nodejs',
  'ruby/rails': 'rails',
  rails: 'rails',
  'react native': 'react-native',
  react: 'react',
  vue: 'vue',
  angular: 'angular',
  flutter: 'flutter',
  unity: 'unity',
  spark: 'spark',
  airflow: 'airflow',
  dbt: 'dbt',
  snowflake: 'snowflake',
  sap: 'sap',
  ml: 'machine-learning',
  'ai/ml': 'machine-learning',
  amazon: 'aws',
  'amazon web services': 'aws',
  'google cloud': 'gcp',
  postgres: 'postgresql',
  mongo: 'mongodb',
  'c plus plus': 'cpp',
  'c sharp': 'csharp',
}))
  TAG_ALIASES.set(alias, slug);
const MAX_TAG_WORDS = 3;

/** Technology slugs named by one curated tag or category ("Full-Stack-JavaScript-Engineer"). */
export function techsInTag(tag: string): string[] {
  const key = tagKey(tag);
  const whole = TAG_ALIASES.get(key);
  if (whole) return [whole];
  const words = key.split(/[\s&,]+/).filter(Boolean);
  const found: string[] = [];
  for (let i = 0; i < words.length;) {
    let step = 1;
    for (let n = Math.min(MAX_TAG_WORDS, words.length - i); n > 0; n--) {
      const slug = TAG_ALIASES.get(words.slice(i, i + n).join(' '));
      // "Go-To-Market", "C-Level", "R-D" are not technologies.
      if (
        !slug ||
        (n === 1 &&
          ['go', 'c', 'r'].includes(words[i]) &&
          words.length > 1 &&
          /^(to|level|d|suite)$/.test(words[i + 1] ?? ''))
      )
        continue;
      found.push(slug);
      step = n;
      break;
    }
    i += step;
  }
  return [...new Set(found)];
}

const WEAK_SEGMENT =
  /\b(?:or|one of|such as|e\.g|any of|at least one|either|like|nice to have|bonus|a plus|is a plus|familiarity|exposure|similar|etc)\b/i;
interface Segment {
  start: number;
  end: number;
}
function segments(text: string): Segment[] {
  const result: Segment[] = [];
  const re = /\n|•|;|[.!?](?=\s+[A-Z])/g;
  let start = 0;
  for (let match = re.exec(text); match; match = re.exec(text)) {
    result.push({ start, end: match.index });
    start = match.index + 1;
  }
  result.push({ start, end: text.length });
  return result;
}
function segmentAt(list: Segment[], position: number): number {
  let lo = 0,
    hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid].start <= position) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface SkillEvidence {
  slug: string;
  tier: 'title' | 'tag' | 'description';
  score: number;
}

export const MAX_SKILLS = 8;
/** Source tag lists up to this length are treated as curated. */
const TRUSTED_TAGS = 6;

function firstMatch(patterns: RegExp[], text: string): number {
  let best = -1;
  for (const re of patterns) {
    re.lastIndex = 0;
    const match = re.exec(text);
    if (match && (best < 0 || match.index < best)) best = match.index;
  }
  return best;
}

/**
 * Ordered technology slugs with the evidence tier that admitted each. Title mentions come first
 * (in title order), then curated tags/categories, then description mentions by score.
 */
export function detectSkills(input: {
  title: string;
  description?: string;
  tags?: string[];
  categories?: string[];
}): SkillEvidence[] {
  const found = new Map<string, SkillEvidence>();
  const titleHits: { slug: string; at: number }[] = [];
  for (const entry of COMPILED) {
    const at = firstMatch(entry.title, input.title);
    if (at >= 0) titleHits.push({ slug: entry.tech.slug, at });
  }
  for (const hit of titleHits.sort((a, b) => a.at - b.at))
    found.set(hit.slug, { slug: hit.slug, tier: 'title', score: 10 });
  // Short source tag lists (≤ 6) are curated and admitted directly. Long lists (RemoteOK sprays
  // 15+ unrelated tags such as "golang", "c", "hr" onto one listing) and broad category sets must
  // be corroborated by at least one mention in the description.
  const tagged = new Set<string>();
  const tags = input.tags ?? [];
  for (const tag of tags.length <= TRUSTED_TAGS ? tags : [])
    for (const slug of techsInTag(tag))
      if (!found.has(slug)) found.set(slug, { slug, tier: 'tag', score: 5 });
  for (const tag of [...(tags.length > TRUSTED_TAGS ? tags : []), ...(input.categories ?? [])])
    for (const slug of techsInTag(tag)) if (!found.has(slug)) tagged.add(slug);

  const text = input.description ?? '';
  if (text) {
    const parts = segments(text);
    const mentions: { entry: Compiled; segment: number; weight: number; at: number }[] = [];
    const techsInSegment = new Map<number, Set<string>>();
    for (const entry of COMPILED) {
      if (found.has(entry.tech.slug)) continue;
      const add = (re: RegExp, weight: number) => {
        re.lastIndex = 0;
        for (let m = re.exec(text); m; m = re.exec(text)) {
          const segment = segmentAt(parts, m.index);
          mentions.push({ entry, segment, weight, at: m.index });
          let set = techsInSegment.get(segment);
          if (!set) techsInSegment.set(segment, (set = new Set()));
          set.add(entry.tech.slug);
          if (m[0].length === 0) re.lastIndex++;
        }
      };
      for (const re of entry.mention) add(re, 1);
      for (const re of entry.strong) add(re, 2);
    }
    const scores = new Map<string, { entry: Compiled; score: number; at: number }>();
    for (const mention of mentions) {
      const { start, end } = parts[mention.segment];
      const weak =
        (techsInSegment.get(mention.segment)?.size ?? 0) >= 2 &&
        WEAK_SEGMENT.test(text.slice(start, end));
      const score = mention.weight * (weak ? 0.5 : 1);
      const current = scores.get(mention.entry.tech.slug);
      if (current) {
        current.score += score;
        current.at = Math.min(current.at, mention.at);
      } else scores.set(mention.entry.tech.slug, { entry: mention.entry, score, at: mention.at });
    }
    for (const slug of tagged)
      if (scores.has(slug)) found.set(slug, { slug, tier: 'tag', score: 5 });
    [...scores.values()]
      .filter(({ entry }) => !found.has(entry.tech.slug) && !entry.tech.veto?.test(text))
      .filter(({ entry, score }) => score >= (entry.tech.ambiguous ? 2 : 1))
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .forEach(({ entry, score }) =>
        found.set(entry.tech.slug, { slug: entry.tech.slug, tier: 'description', score }),
      );
  }
  return [...found.values()].slice(0, MAX_SKILLS);
}

// ---------------------------------------------------------------------------------------------
// Roles

/** engineering: developer roles (the brand); adjacent: tech-adjacent; other: not a tech role. */
export type RoleKind = 'engineering' | 'adjacent' | 'other';
export interface Role {
  slug: string;
  label: string;
  /** Plural for headings and landing pages: "Backend engineers". */
  plural: string;
  kind: RoleKind;
  /** Matched against the title and, with dashes as spaces, against source categories. */
  pattern: RegExp;
}

const r = (source: string) => new RegExp(source, 'iu');
// Order matters: the first role whose pattern matches the title wins. Sales/support patterns
// refuse titles naming a technical job noun, so "Software Engineer, Marketing" stays engineering.
export const ROLES: readonly Role[] = [
  {
    slug: 'solutions-engineer',
    label: 'Solutions engineer',
    plural: 'Solutions engineers',
    kind: 'adjacent',
    pattern: r(
      String.raw`\b(?:pre[- ]?sales|sales engineer|solutions? (?:engineer|consultant)|implementation (?:engineer|consultant|specialist|manager)|technical account manager|customer success engineer|technical consultant|sales engineering)\b`,
    ),
  },
  {
    slug: 'sales-marketing',
    label: 'Sales & marketing',
    plural: 'Sales & marketing roles',
    kind: 'other',
    pattern: r(
      String.raw`^(?!.*\b(?:software|developer|programmer|engineer|engineering|analyst|scientist|architect|designer|devops|data)\b).*\b(?:sales|account (?:executive|manager|director)|business development|bdr|sdr|partnerships?|revenue|marketing|seo|sem|growth|social media|copywriter|content (?:writer|creator|manager|strategist)|brand|communications|public relations|demand gen\w*|lead generation|go[- ]to[- ]market|gtm)\b`,
    ),
  },
  {
    slug: 'customer-support',
    label: 'Customer support & success',
    plural: 'Customer support roles',
    kind: 'other',
    pattern: r(
      String.raw`^(?!.*\b(?:software|developer|programmer|engineer|engineering|analyst|scientist|architect|designer|devops|data)\b).*\b(?:customer (?:support|service|success|experience|care)|support (?:specialist|agent|representative|associate)|call center|community manager|client (?:success|services))\b`,
    ),
  },
  {
    slug: 'engineering-manager',
    label: 'Engineering manager',
    plural: 'Engineering managers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:engineering (?:manager|director|lead|leader)|manager,? (?:software )?engineering|head of (?:engineering|software|platform|infrastructure|data engineering|devops|technology|mobile|backend|frontend|ai engineering)|director,? (?:of )?(?:software )?engineering|vp,? (?:of )?engineering|vice president,? (?:of )?engineering|cto|chief technology officer|software development manager|development manager|(?:software|data|ml|ai|devops|qa|platform|sre) (?:engineering )?manager|technology director|it director)\b`,
    ),
  },
  {
    slug: 'ai-data',
    label: 'AI training & data annotation',
    plural: 'AI trainers & annotators',
    kind: 'adjacent',
    pattern: r(
      String.raw`\b(?:ai (?:trainer|tutor|training|evaluator|evaluation specialist|data (?:trainer|specialist))|annotat(?:or|ion)|data label(?:l)?ing|labeling specialist|rater|transcription(?:ist)?|linguist|translator|language (?:data )?specialist|localization|content review(?:er)?|model evaluat\w*|ai safety (?:specialist|evaluator|expert)|ai model evaluation|coding assessment)\b`,
    ),
  },
  {
    slug: 'product',
    label: 'Product & project manager',
    plural: 'Product & project managers',
    kind: 'adjacent',
    pattern: r(
      String.raw`\b(?:product (?:manager|owner|lead|management|mgmt|director)|head of product|program manager|project manager|project management|scrum master|delivery manager|agile coach|release manager)\b`,
    ),
  },
  {
    slug: 'designer',
    label: 'Designer',
    plural: 'Designers',
    kind: 'adjacent',
    pattern: r(
      String.raw`\b(?:designer|ux|ui\s*/\s*ux|ux\s*/\s*ui|user experience|product design|design lead|graphic design|motion design)\b(?!.*\b(?:engineer|developer)\b)`,
    ),
  },
  {
    slug: 'devrel',
    label: 'DevRel & technical writer',
    plural: 'DevRel & technical writers',
    kind: 'adjacent',
    pattern: r(
      String.raw`\b(?:technical writer|documentation (?:engineer|writer|specialist)|developer (?:advocate|relations|evangelist)|devrel|api writer)\b`,
    ),
  },
  {
    slug: 'tech-support',
    label: 'Technical support',
    plural: 'Technical support specialists',
    kind: 'adjacent',
    pattern: r(
      String.raw`\b(?:support engineer|technical support|tech support|it support|help ?desk|desktop support|service desk|application support|support specialist,? (?:it|technical)|it technician|it specialist|it administrator|it analyst|support analyst)\b`,
    ),
  },
  {
    slug: 'security',
    label: 'Security engineer',
    plural: 'Security engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:security|cyber ?security|appsec|infosec|penetration|pentest(?:er)?|soc analyst|security operations|threat|red team|blue team|incident response|grc|vulnerability|detection engineer|malware|identity (?:and|&) access|iam engineer)\b`,
    ),
  },
  {
    slug: 'ml-research',
    label: 'AI / ML researcher',
    plural: 'AI / ML researchers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:research scientist|applied scientist|(?:ml|ai|machine learning) (?:scientist|researcher)|ai research(?:er)?|research engineer|quantitative researcher|member of technical staff,? research)\b`,
    ),
  },
  {
    slug: 'ml-engineer',
    label: 'ML / AI engineer',
    plural: 'ML / AI engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:machine learning|deep learning|ml|mlops|llm|ai|genai|generative ai|computer vision|nlp|applied ai|ai\/ml|ml\/ai|agentic|ai agents?|prompt)\b.*\b(?:engineer|engineering|developer|specialist|architect|lead|scientist|ops)\b|\b(?:ml|ai|mlops|llm) ?(?:engineer|developer|ops)\b|\bmachine learning\b`,
    ),
  },
  {
    slug: 'data-engineer',
    label: 'Data engineer',
    plural: 'Data engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:data (?:engineer|engineering|platform|pipeline|architect|integration|warehouse|infrastructure|ops)|analytics engineer|etl|elt|big data|engenheir[oa](?:\(a\))? de dados|ingenier[oa] de datos|dateningenieur)\b`,
    ),
  },
  {
    slug: 'data-scientist',
    label: 'Data scientist',
    plural: 'Data scientists',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:data scien\w*|cientista de dados|cient[ií]fic[oa] de datos|statistician|quantitative analyst|quant|statistical programmer|clinical data programmer)\b`,
    ),
  },
  {
    slug: 'data-analyst',
    label: 'Data analyst',
    plural: 'Data analysts',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:data analy\w*|analytics (?:specialist|manager|analyst|lead)|business intelligence|bi (?:analyst|developer|engineer)|reporting analyst|product analyst|data quality analyst|data governance|analista de dados|analista de datos|insights analyst|marketing analyst|web analyst)\b`,
    ),
  },
  {
    slug: 'database',
    label: 'Database engineer / DBA',
    plural: 'Database engineers & DBAs',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:dba|database (?:administrator|engineer|developer|architect|admin)|sql (?:developer|dba)|db engineer)\b`,
    ),
  },
  {
    slug: 'sre',
    label: 'Site reliability engineer',
    plural: 'Site reliability engineers',
    kind: 'engineering',
    pattern: r(String.raw`\b(?:site reliability|sre|reliability engineer|production engineer)\b`),
  },
  {
    slug: 'devops',
    label: 'DevOps engineer',
    plural: 'DevOps engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:dev ?sec ?ops|devops|cloud (?:engineer|engineering|operations|infrastructure|ops|devops|platform engineer)|infrastructure (?:engineer|engineering|architect|lead)|sysadmin|sys admin|systems? administrat\w*|linux (?:administrator|engineer)|network (?:engineer|administrator)|release engineer|build engineer|kubernetes|ci\/cd|systems engineer|devops and sysadmin)\b`,
    ),
  },
  {
    slug: 'platform',
    label: 'Platform engineer',
    plural: 'Platform engineers',
    kind: 'engineering',
    pattern: r(String.raw`\bplatform (?:engineer|engineering|developer)\b`),
  },
  {
    slug: 'qa',
    label: 'QA & test engineer',
    plural: 'QA & test engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:qa|quality assurance|quality engineer|test(?:ing)? (?:engineer|automation|analyst|lead|manager)|automation (?:tester|qa)|sdet|tester|software engineer in test|engineer in test|quality analyst|qa testing|software testing|automation testing|testing)\b`,
    ),
  },
  {
    slug: 'architect',
    label: 'Software architect',
    plural: 'Software architects',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:solutions? architect|software architect|enterprise architect|cloud architect|technical architect|system architect|systems architect|integration architect|application architect|java architect|principal architect|architect)\b`,
    ),
  },
  {
    slug: 'erp-crm',
    label: 'ERP & CRM developer',
    plural: 'ERP & CRM developers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:sap|abap|s\/4 ?hana|salesforce|servicenow|dynamics 365|netsuite|workday|oracle (?:ebs|fusion|apps)|erp|crm (?:developer|administrator|consultant))\b`,
    ),
  },
  {
    slug: 'embedded',
    label: 'Embedded & hardware engineer',
    plural: 'Embedded & hardware engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:embedded|firmware|fpga|asic|hardware engineer|electronics engineer|robotics (?:engineer|software)|embedded systems|firmware development)\b`,
    ),
  },
  {
    slug: 'game',
    label: 'Game developer',
    plural: 'Game developers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:game (?:developer|engineer|programmer|development)|gameplay|unity (?:developer|engineer)|unreal (?:developer|engineer)|computer games)\b`,
    ),
  },
  {
    slug: 'blockchain',
    label: 'Blockchain engineer',
    plural: 'Blockchain engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:blockchain|web3|smart contracts?|solidity|defi|crypto(?:currency)? (?:engineer|developer))\b`,
    ),
  },
  {
    slug: 'ios',
    label: 'iOS engineer',
    plural: 'iOS engineers',
    kind: 'engineering',
    pattern: r(String.raw`\b(?:ios|swiftui|mobile ios|ios development)\b`),
  },
  {
    slug: 'android',
    label: 'Android engineer',
    plural: 'Android engineers',
    kind: 'engineering',
    pattern: r(String.raw`\bandroid\b`),
  },
  {
    slug: 'mobile',
    label: 'Mobile engineer',
    plural: 'Mobile engineers',
    kind: 'engineering',
    pattern: r(String.raw`\b(?:mobile|react native|flutter|xamarin|ionic)\b`),
  },
  {
    slug: 'full-stack',
    label: 'Full-stack engineer',
    plural: 'Full-stack engineers',
    kind: 'engineering',
    pattern: r(String.raw`\b(?:full[- ]?stack|fullstack|full-stack programming)\b`),
  },
  {
    slug: 'frontend',
    label: 'Frontend engineer',
    plural: 'Frontend engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:front[- ]?end|ui (?:engineer|developer)|web frontend|(?:react|angular|vue(?:\.js)?|javascript|next\.js) (?:developer|engineer)|frontend development)\b`,
    ),
  },
  {
    slug: 'backend',
    label: 'Backend engineer',
    plural: 'Backend engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:back[- ]?end|server[- ]side|api (?:developer|engineer)|(?:java|python|golang|go|php|ruby|rails|node(?:\.?js)?|\.net|c#|scala|elixir|django|laravel|kotlin|rust|c\+\+) (?:developer|engineer|programmer|backend)|back-end programming)\b`,
    ),
  },
  {
    slug: 'other-engineering',
    label: 'Other engineering',
    plural: 'Other engineering roles',
    kind: 'other',
    pattern: r(
      String.raw`\b(?:mechanical|electrical|civil|structural|chemical|process|manufacturing|industrial|biomedical|aerospace|hvac|field|construction|validation|mining|petroleum|environmental) engineer\w*\b`,
    ),
  },
  {
    slug: 'software-engineer',
    label: 'Software engineer',
    plural: 'Software engineers',
    kind: 'engineering',
    pattern: r(
      String.raw`\b(?:software|developer|programmer|engineer|swe|sde|coder|desenvolvedor\w*|desarrollador\w*|entwickler\w*|softwareentwickl\w*|d[eé]veloppeu\w*|sviluppator\w*|programador\w*|engenheir\w* de software|ingenier\w* de software|member of technical staff|tech lead|technical lead|forward[- ]deployed)\b|^(?:programming|development|web development|software development)$`,
    ),
  },
  {
    slug: 'business',
    label: 'Business & operations',
    plural: 'Business & operations roles',
    kind: 'other',
    pattern: r(
      String.raw`\b(?:financ\w*|account(?:ant|ing)|controller|payroll|bookkeep\w*|tax|audit\w*|legal|counsel|lawyer|attorney|paralegal|recruit\w*|talent|human resources|hr|people (?:partner|operations)|operations|office|assistant|procurement|logistics|supply chain|teacher|tutor|instructor|curriculum|nurse|physician|medical|clinical|therapist|healthcare|pharmac\w*|insurance|underwriter|claims|compliance|consultant|analyst|coordinator|administrator|education)\b`,
    ),
  },
];
const ROLE_INDEX = new Map(ROLES.map((role, index) => [role.slug, index]));
export function role(slug: string): Role | undefined {
  const index = ROLE_INDEX.get(slug);
  return index === undefined ? undefined : ROLES[index];
}
export function isTechRole(slug: string | undefined): boolean {
  return Boolean(slug && role(slug)?.kind === 'engineering');
}

function roleOf(text: string): Role | undefined {
  return ROLES.find((candidate) => candidate.pattern.test(text));
}
const GENERIC = 'software-engineer';
/** Broad fallback: matched by words such as "analyst", "consultant", "operations". */
const WEAK = 'business';

/**
 * Primary role. A specific title decides. A generic title ("Software Engineer", "Developer") is
 * refined by the first specific engineering category or tag ("Backend-Engineer"); a title that
 * only matched broad business words ("Consultant", "Analyst") defers to a specific category.
 */
export function classifyRole(input: {
  title: string;
  categories?: string[];
  tags?: string[];
}): string | undefined {
  const fromTitle = roleOf(input.title);
  if (fromTitle && fromTitle.slug !== GENERIC && fromTitle.slug !== WEAK) return fromTitle.slug;
  let fallback: Role | undefined;
  // Long tag lists (RemoteOK sprays 15+ unrelated tags) say nothing about the role.
  const tags = (input.tags ?? []).length <= 6 ? (input.tags ?? []) : [];
  for (const value of [...(input.categories ?? []), ...tags]) {
    const found = roleOf(tagKey(value));
    if (!found) continue;
    if (found.slug === GENERIC || found.slug === WEAK) {
      fallback ??= found;
      continue;
    }
    if (fromTitle?.slug === GENERIC && found.kind !== 'engineering') continue;
    return found.slug;
  }
  return (fromTitle ?? fallback)?.slug;
}

// ---------------------------------------------------------------------------------------------
// Display tags

const JUNK_TAGS = new Set(
  [
    'remote',
    'remote job',
    'remote work',
    'work from home',
    'digital nomad',
    'exec',
    'dev',
    'senior',
    'junior',
    'mid',
    'lead',
    'engineer',
    'engineering',
    'technical',
    'tech',
    'full time',
    'part time',
    'contract',
    'non tech',
    'startup',
    'english',
    'italian',
    'japanese',
    'german',
    'spanish',
    'french',
    'software',
    'software development',
    'software engineering',
    'development',
    'programming',
    'technology',
    'it',
    'internet',
    'computer software',
    'information technology',
    'information technology and services',
    'products',
    'product development',
    'professional',
    'training',
    'initiativ',
    'talent pool',
    'mehrere standorte',
    'rd',
    '1 rd',
    'prd',
    'delivery',
    'front',
    'engineering department',
    'engineering & product',
    'product and engineering',
    'engineering and product',
    'saas',
    'other',
    'general',
    'misc',
    'all others',
  ].map(tagKey),
);

/**
 * Human display tags: taxonomy labels first (strongest evidence first), then source tags that
 * add information. Drops junk ("Remote", "exec", "digital nomad", seniority words), tags that are
 * a technology or role already represented, Arbeitnow-internal "Customer Cluster …" labels, and
 * case/punctuation near-duplicates.
 */
export function displayTags(skills: string[], sourceTags: string[], limit = 12): string[] {
  const tags = skills.map((slug) => technology(slug)?.label ?? slug);
  const seen = new Set(tags.map(tagKey));
  for (const tag of sourceTags) {
    const key = tagKey(tag);
    if (!key || seen.has(key) || JUNK_TAGS.has(key) || /^customer cluster\b/.test(key)) continue;
    if (techsInTag(tag).length || roleOf(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags.slice(0, limit);
}
