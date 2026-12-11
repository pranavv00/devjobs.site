/**
 * Cheap per-job signals: seniority, posting language and a deterministic quality score.
 * Pure functions; used at build time by data normalisation.
 */

export type Seniority = 'intern' | 'junior' | 'mid' | 'senior' | 'lead';

// Source-provided levels (Jobicy `jobLevel`, others). Keys are lowercase.
const SOURCE_LEVELS: Record<string, Seniority> = {
  intern: 'intern',
  internship: 'intern',
  junior: 'junior',
  'entry-level': 'junior',
  'entry level': 'junior',
  'entry-level, junior': 'junior',
  'entry level, junior': 'junior',
  mid: 'mid',
  'mid-level': 'mid',
  'mid level': 'mid',
  midweight: 'mid',
  intermediate: 'mid',
  senior: 'senior',
  lead: 'lead',
  manager: 'lead',
  director: 'lead',
  executive: 'lead',
};

const TITLE_RULES: [RegExp, Seniority][] = [
  [
    /\b(?:intern|internship|apprentice(?:ship)?|trainee|praktikum|praktikant\w*|werkstudent\w*|est[aá]gi[oá]\w*|becari[oa]|stagiaire)\b/i,
    'intern',
  ],
  [
    /\b(?:lead|staff|principal|manager|head of|director|vp|vice president|chief|cto|distinguished|fellow)\b/i,
    'lead',
  ],
  [/\b(?:senior|sr\.?|s[eê]nior|señor|snr)(?![\p{L}])/iu, 'senior'],
  [/\b(?:junior|jr\.?|j[uú]nior|entry[- ]level|graduate|new grad)(?![\p{L}])/iu, 'junior'],
  [/\b(?:mid[- ]?level|mid[- ]senior|intermediate|pleno|semi[- ]?senior|ssr)\b/i, 'mid'],
  // Level suffixes: "Software Engineer II", "Engineer III".
  [/\b(?:[Ee]ngineer|[Dd]eveloper|[Ss]cientist|[Aa]nalyst)\s+(?:III|IV|3|4)\b/, 'senior'],
  [/\b(?:[Ee]ngineer|[Dd]eveloper|[Ss]cientist|[Aa]nalyst)\s+(?:II|2)\b/, 'mid'],
  [/\b(?:[Ee]ngineer|[Dd]eveloper|[Ss]cientist|[Aa]nalyst)\s+(?:I|1)\b(?!\s*\/)/, 'junior'],
];

const YEARS =
  /\b(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?)(?:['’]s?)?\s+(?:of\s+)?(?:(?:professional|relevant|hands-on|industry|commercial|proven|practical|production|working|technical|software|engineering|development)\s+){0,3}(?:work\s+)?experience\b/i;

/**
 * Seniority, in order of evidence: source-provided level, then explicit title words, then the
 * first "N+ years of experience" requirement in the description (≤1 junior, 2–4 mid, ≥5 senior).
 * Values ≥ 16 years are ignored as company boilerplate ("20 years of experience serving…").
 */
export function detectSeniority(input: {
  title: string;
  sourceLevel?: string;
  description?: string;
}): Seniority | '' {
  const level = (input.sourceLevel ?? '').trim().toLowerCase();
  if (Object.hasOwn(SOURCE_LEVELS, level)) return SOURCE_LEVELS[level];
  for (const [pattern, value] of TITLE_RULES) if (pattern.test(input.title)) return value;
  const match = YEARS.exec((input.description ?? '').slice(0, 12_000));
  if (match) {
    const years = Number(match[1]);
    if (years <= 1) return 'junior';
    if (years <= 4) return 'mid';
    if (years <= 15) return 'senior';
  }
  return '';
}

// ---------------------------------------------------------------------------------------------
// Language

const STOPWORDS: Record<string, string> = {
  en: 'the and of to in for with you our we are is will be on as your this that at have from an or',
  de: 'und der die das mit für wir sie ist ein eine zu von bei auf den dem des nicht oder als auch unser unsere ihre',
  es: 'el la los las de y en con para que por una un del se tu su nuestro nuestra como al es más experiencia',
  pt: 'o a os as de e em com para que por uma um do da dos das na no você nossa nosso experiência é ao',
  fr: 'le la les de et en avec pour que vous nous une un des du est sur dans au aux votre notre expérience',
  it: 'il lo la gli le di e in con per che una un del della dei sono nostro nostra esperienza è al',
  nl: 'de het een en van met voor wij je jij ons onze is zijn op te bij als ervaring naar',
  pl: 'i w z na do się jest oraz dla że nie od jako po przez doświadczenie pracy',
};
const LEXICON = new Map<string, string[]>();
for (const [lang, words] of Object.entries(STOPWORDS))
  for (const word of words.split(' ')) LEXICON.set(word, [...(LEXICON.get(word) ?? []), lang]);

/**
 * Two-letter language code of the posting, or 'en'. Counts stop words over the first ~2,000
 * characters; flags non-English only when another language clearly dominates (≥ 12 hits and at
 * least twice the English count). Bilingual postings with substantial English stay 'en'.
 */
export function detectLanguage(text: string): string {
  const counts: Record<string, number> = {};
  const words =
    text
      .slice(0, 2_000)
      .toLowerCase()
      .match(/[\p{L}]+/gu) ?? [];
  for (const word of words)
    for (const lang of LEXICON.get(word) ?? []) counts[lang] = (counts[lang] ?? 0) + 1;
  const english = counts.en ?? 0;
  let best = 'en',
    bestCount = 0;
  for (const [lang, count] of Object.entries(counts))
    if (lang !== 'en' && count > bestCount) [best, bestCount] = [lang, count];
  return bestCount >= 12 && bestCount >= english * 2 ? best : 'en';
}

// ---------------------------------------------------------------------------------------------
// Quality

export interface QualityInput {
  tech: boolean;
  english: boolean;
  /** Structured pay from the source. */
  structuredPay: boolean;
  /** Any salary text. */
  salaryText: boolean;
  logo: boolean;
  /** Countries or explicit worldwide. */
  knownEligibility: boolean;
  descriptionLength: number;
  skills: number;
  seniority: boolean;
  /** A real publication date (not only a source update date). */
  published: boolean;
}

/**
 * Deterministic 0–100 score used only for tie-breaking and curation, never to hide jobs.
 * tech role 25 · English 15 · pay 15 (structured) / 8 (text) · eligibility 15 · logo 10 ·
 * description 10 (≥1,500 chars) / 5 (≥500) · skills 5 · seniority 3 · publication date 2.
 */
export function qualityScore(input: QualityInput): number {
  return (
    (input.tech ? 25 : 0) +
    (input.english ? 15 : 0) +
    (input.structuredPay ? 15 : input.salaryText ? 8 : 0) +
    (input.knownEligibility ? 15 : 0) +
    (input.logo ? 10 : 0) +
    (input.descriptionLength >= 1_500 ? 10 : input.descriptionLength >= 500 ? 5 : 0) +
    (input.skills ? 5 : 0) +
    (input.seniority ? 3 : 0) +
    (input.published ? 2 : 0)
  );
}
