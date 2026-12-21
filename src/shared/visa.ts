/**
 * Visa sponsorship and relocation help, read from what a listing itself says.
 *
 * Honesty rules (as in locations.ts):
 * - A listing is marked only when its own text says so in a recognisable phrase. Silence means
 *   unknown, never "no".
 * - A wrong "sponsors visas" costs a developer an application, so precision beats recall: hedged
 *   sentences ("case by case", "not guaranteed", "outside of engineering"), questions ("Is visa
 *   sponsorship available?") and offers limited with "only" are ignored, and a listing that both
 *   refuses and offers is marked by its refusal.
 * - Patterns only look inside one sentence (`gap`), so a "not" in one sentence never flips an
 *   offer in the next.
 *
 * Runs once per listing at build time (data.ts). The deciding sentence is stored as `visaQuote` in
 * the detail record, so the job page quotes the listing without running these patterns on the
 * Worker (long descriptions take milliseconds, and the Free plan allows 10 ms per request).
 */
export type VisaSponsorship = 'offered' | 'not-offered';
export interface VisaFacts {
  visa?: VisaSponsorship;
  /** The listing offers relocation help (package, support, assistance, bonus, allowance). */
  relocation?: true;
  /** The sentence that set `visa`, at most 200 characters. */
  visaQuote?: string;
}

/** Up to `n` characters inside the same sentence. */
const gap = (n: number) => String.raw`[^.!?;\n]{0,${n}}?`;
// Visas, work permits, named visa routes, or sponsorship explicitly about work or immigration.
// Bare "sponsorship" is too often something else (a security clearance, an export licence, an
// executive sponsor), so it only counts with one of these words next to it.
const VISA = String.raw`(?:visas?|(?:visa|work|immigration|employment-based|employment|employer)\s+sponsorships?|sponsorships?\s+(?:for|of)\s+(?:employment|a visa|work)|work permits?|h-?1b|blue card|skilled worker visa|tn visa)`;
const NOT = String.raw`(?:not|unable to|cannot|can ?not|can't|can’t|do not|don't|don’t|does not|doesn't|doesn’t|will not|won't|won’t|neither|are not able to|is not able to|aren't able to|aren’t able to|isn't able to|isn’t able to)`;
// Said after the visa words: "visa sponsorship cannot be provided", "isn't available", ": No".
const NEGATED = String.raw`(?:not|no|never|neither|unavailable|isn't|isn’t|aren't|aren’t|won't|won’t|cannot|can't|can’t)`;
const REFUSALS = [
  // "no visa sponsorship", "without employer sponsorship", "No Visa Transfers or Sponsorships"
  String.raw`\b(?:no|without)\b${gap(40)}\b${VISA}\b`,
  // "authorized to work in the United States without sponsorship", but not "without sponsorship
  // for an export license"
  String.raw`\b(?:authori[sz]ed|eligible|able|right)\s+to\s+work\b${gap(60)}\bwithout\b${gap(30)}\bsponsorship\b(?!\s+for\s+(?!employment|a visa|work))`,
  // "work authorization that does not now or in the future require sponsorship"
  String.raw`\b(?:${NOT}|never|nor)\s${gap(50)}\brequir\w*\s${gap(20)}\b(?:${VISA}|sponsorship)\b`,
  // "we are unable to offer visa sponsorship", "do not provide work permits"
  String.raw`\b${NOT}\s${gap(40)}\b(?:offer|provide|support|sponsor|consider|accept)\w*\b${gap(60)}\b${VISA}\b`,
  // "we are unable to sponsor", "we do not currently sponsor"
  String.raw`\b${NOT}\s+(?:(?:currently|presently|able to|be able to|at this time)\s+)*sponsor\b`,
  // "visa sponsorship (including H-1B) is not available", "Visa sponsorship: No"
  String.raw`\b${VISA}\b${gap(60)}\b${NEGATED}\b`,
  String.raw`\bsponsorship\b${gap(20)}:\s*no\b`,
  String.raw`\bnot eligible for\b${gap(20)}\b(?:${VISA}|sponsorship)\b`,
];
const OFFERS = [
  // "Visa sponsorship is available", "Visa sponsorship & relocation available"
  String.raw`\b${VISA}\b${gap(40)}\b(?:available|offered|provided|possible|supported)\b`,
  // "We can sponsor visas", "we are able to offer visa sponsorship", "we support work permits"
  String.raw`\b(?:we|company|team)\b${gap(30)}\b(?:offer|provide|support|sponsor|help)\w*\b${gap(30)}\b${VISA}\b(?!\s+interview)`,
  // "including visa and housing assistance", "full visa & permit support"
  String.raw`\b(?:offer|offers|offering|provide|provides|providing|including|includes|with|full)\b${gap(20)}\bvisa\b${gap(30)}\b(?:support|assistance|sponsorship|help)\b`,
  // "open to sponsoring H-1B transfers", "happy to sponsor", "willing to sponsor"
  String.raw`\b(?:open to|happy to|willing to)\s${gap(20)}\bsponsor`,
  // A benefit line that starts with it: "Visa and work permit support if required". At least one
  // word must sit between, so a bare "Visa Sponsorship" heading is not an offer.
  String.raw`(?:^|[\n•|✅✔])\s*(?:full\s+)?${VISA}\s+\S${gap(30)}\b(?:support|assistance|sponsorship|help)\b`,
];
const REFUSAL = new RegExp(REFUSALS.join('|'), 'i');
const OFFER = new RegExp(OFFERS.join('|'), 'gi');
const RELOCATION = new RegExp(
  [
    String.raw`\brelocation\s+(?:package|support|assistance|bonus|allowance|help|budget|stipend)\b`,
    String.raw`\b(?:help|support|assist)\w*\s+(?:you\s+)?(?:with\s+)?(?:your\s+)?relocat(?:ion|e|ing)\b`,
    String.raw`\b(?:pay|cover)\w*\s+(?:for\s+)?(?:your\s+)?relocation\b`,
  ].join('|'),
  'i',
);
const NO_RELOCATION = new RegExp(
  [
    String.raw`\b(?:no|nor|without|${NOT})\s${gap(30)}\brelocation\b`,
    String.raw`\brelocation\b${gap(30)}\b(?:is|are|will|was)\s+not\b`,
    // "Relocation Assistance Provided: No"
    String.raw`\brelocation\b${gap(30)}:\s*no\b`,
  ].join('|'),
  'i',
);

// Sentences that say nothing either way. Each starts at a sentence boundary so the engine never
// rescans a long run of text from every position (a plain leading `[^.]*` is quadratic).
const SENTENCE_START = String.raw`(?:^|(?<=[.!?;\n]))`;
const NEUTRAL = new RegExp(
  [
    // Source boilerplate: "Visa sponsorship details were not provided."
    String.raw`${SENTENCE_START}[^.!?;\n]*\bvisa sponsorship (?:policy|details|information|status)\s+(?:was|were|is|are)\s+not\s+(?:provided|specified|stated)\b[^.!?;\n]*`,
    // Hedged: "considered case by case", "not guaranteed", "for roles outside of engineering",
    // "for every role", "without sponsorship is preferred", "may not meet the requirement"
    String.raw`${SENTENCE_START}[^.!?;\n]*\b(?:case[- ]by[- ]case|not guaranteed|outside of|every role|preferred|may not|may be)\b[^.!?;\n]*`,
  ].join('|'),
  'gim',
);
// Questions ask, they don't offer: "Is visa sponsorship available?"
const QUESTION = new RegExp(String.raw`${SENTENCE_START}[^.!?;\n]*\?`, 'g');

/** Collapse runs of spaces; drop sentences that can't decide either way. */
function prepare(text: string): string {
  return (
    text
      .replace(/[ \t]+/g, ' ')
      // "e.g." and "i.e." don't end a sentence; a one-dot leader (U+2024) looks the same in quotes.
      .replace(/\b(e|i)\.(g|e)\./gi, '$1\u2024$2\u2024')
      .replace(NEUTRAL, ' ')
      .replace(QUESTION, ' ')
  );
}

/** The sentence around a match, list bullets dropped, at most 200 characters. */
function sentenceAt(text: string, index: number, length: number): string {
  const start = Math.max(
    ...['.', '!', '?', ';', '\n'].map((c) => text.lastIndexOf(c, index) + 1),
    index - 80,
  );
  const stops = ['.', '!', '?', ';', '\n']
    .map((c) => text.indexOf(c, index + length))
    .filter((i) => i >= 0);
  const end = Math.min(...stops, index + length + 80);
  // A sentence longer than the window is cut at a word, marked with an ellipsis.
  let from = start;
  if (from > 0 && /\w/.test(text[from - 1])) from = text.indexOf(' ', from) + 1 || from;
  const sentence = text
    .slice(from, end)
    .replace(/\s+/g, ' ')
    // List bullets, emoji markers and a stray "Â" (UTF-8 read as Latin-1 at the source) are
    // layout, not the listing's words.
    .replace(/^[\s•·*–—Â-]+/u, '')
    .trim();
  const quote = from > start ? `…${sentence}` : sentence;
  return quote.length > 200 ? `${quote.slice(0, 199)}…` : quote;
}

/**
 * Visa and relocation facts from a listing's title and description. Expects plain text with
 * line breaks between blocks, as `plainText` in data.ts produces.
 */
export function visaFacts(text: string): VisaFacts {
  const plain = prepare(text);
  const facts: VisaFacts = {};
  const refusal = REFUSAL.exec(plain);
  if (refusal) {
    facts.visa = 'not-offered';
    facts.visaQuote = sentenceAt(plain, refusal.index, refusal[0].length);
  } else {
    for (const offer of plain.matchAll(OFFER)) {
      const sentence = sentenceAt(plain, offer.index, offer[0].length);
      // "Visa sponsorship available only for ..." is a condition, not an offer to everyone.
      if (/\bonly\b/i.test(sentence)) continue;
      facts.visa = 'offered';
      facts.visaQuote = sentence;
      break;
    }
  }
  if (RELOCATION.test(plain) && !NO_RELOCATION.test(plain)) facts.relocation = true;
  return facts;
}
