/**
 * Visa sponsorship and relocation help, read from what a listing itself says.
 *
 * Honesty rules (as in locations.ts): a listing is marked only when its own text says so in a
 * recognisable phrase. Silence means unknown, never "no". A listing that both refuses and offers
 * (often "we can't sponsor US visas, but can in Germany") is marked by its refusal: telling a
 * developer "sponsors visas" about a job that may not sponsor theirs costs them an application.
 *
 * `visaEvidence` returns the sentence that decided, so the job page can quote it instead of
 * asking people to trust a badge. Patterns only look inside one sentence (`GAP`), so a "not" in
 * one sentence never flips an offer in the next.
 */
export type VisaSponsorship = 'offered' | 'not-offered';
export interface VisaFacts {
  visa?: VisaSponsorship;
  /** The listing offers relocation help (package, support, assistance, bonus, allowance). */
  relocation?: true;
}

/** Up to `n` characters inside the same sentence. */
const gap = (n: number) => String.raw`[^.!?;\n]{0,${n}}?`;
// What a listing sponsors: visas, work permits, or a named visa route. Bare "sponsorship" counts
// only in refusals ("authorized to work without sponsorship"); in offers it is too often a
// security clearance or a conference.
const VISA = String.raw`(?:visas?|(?:visa|work|immigration|employment-based|employment)\s+sponsorships?|work permits?|h-?1b|blue card|skilled worker visa|tn visa|o-1)`;
const PERMIT = String.raw`(?:${VISA}|sponsorships?)`;
const NOT = String.raw`(?:not|unable to|cannot|can ?not|can't|can’t|do not|don't|don’t|does not|doesn't|doesn’t|will not|won't|won’t|are not able to|is not able to|aren't able to|isn't able to)`;
const REFUSALS = [
  // "no visa sponsorship", "without sponsorship", "without the need for current or future sponsorship"
  String.raw`\b(?:no|without)\b${gap(40)}\b${PERMIT}\b`,
  // "we are unable to offer visa sponsorship", "cannot sponsor", "do not provide work permits"
  String.raw`\b${NOT}\s${gap(40)}\b(?:offer|provide|support|sponsor|consider|accept)\w*\b${gap(60)}\b${PERMIT}\b`,
  // "work authorization that does not require visa sponsorship", "must not now, nor at any point
  // in the future, require sponsorship"
  String.raw`\b(?:${NOT}|never|nor)\s${gap(50)}\brequir\w*\s${gap(20)}\b${PERMIT}\b`,
  String.raw`\b${NOT}\s${gap(20)}\bsponsor\b`,
  // "visa sponsorship (including H-1B) is not available"
  String.raw`\b${PERMIT}\b${gap(60)}\b(?:is|are|will|was|were)\s+not\b`,
  // "Visa sponsorship: Not available for this role"
  String.raw`\b${PERMIT}\b${gap(20)}\bnot\s+(?:available|offered|provided|possible|supported)\b`,
  String.raw`\bnot eligible for\b${gap(20)}\b${PERMIT}\b`,
];
const OFFERS = [
  // "Visa sponsorship is available", "visa and relocation available"
  String.raw`\b${VISA}\b${gap(40)}\b(?:is|are|can be|will be)\s+(?:also\s+|fully\s+)?(?:available|offered|provided|possible|supported)\b`,
  String.raw`\b${VISA}\b${gap(40)}\b(?:available|offered|provided)\b`,
  // "We can sponsor visas", "we are able to offer visa sponsorship", "we support work permits"
  String.raw`\b(?:we|company|team)\b${gap(30)}\b(?:offer|provide|support|sponsor|help)\w*\b${gap(30)}\b${VISA}\b`,
  // "including visa and housing assistance", "full visa & permit support"
  String.raw`\b(?:offer|offers|offering|provide|provides|providing|including|includes|with|full)\b${gap(20)}\bvisa\b${gap(30)}\b(?:support|assistance|sponsorship|help)\b`,
  // "open to sponsoring H-1B transfers", "happy to sponsor", "willing to sponsor"
  String.raw`\b(?:open to|happy to|willing to)\s${gap(20)}\bsponsor`,
  // A benefit line that starts with it: "Visa and work permit support if required",
  // "Visa Sponsorship & relocation support"
  String.raw`(?:^|[\n•|✅✔])\s*(?:full\s+)?${VISA}\b${gap(30)}\b(?:support|assistance|sponsorship|help)\b`,
];
const REFUSAL = new RegExp(REFUSALS.join('|'), 'i');
const OFFER = new RegExp(OFFERS.join('|'), 'i');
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

// Source boilerplate that says nothing either way ("Visa sponsorship details were not provided").
const NO_INFO =
  /\bvisa sponsorship (?:policy|details|information|status)\s+(?:was|were|is|are)\s+not\s+(?:provided|specified|stated)\b[^.!?\n]*/gi;

// "considers sponsorship on a case-by-case basis" is neither an offer nor a refusal.
const HEDGED = /[^.!?\n]*\bcase[- ]by[- ]case\b[^.!?\n]*/gi;

/** Plain text of a description: tags dropped, the common entities decoded, spaces collapsed. */
function plainText(text: string): string {
  return text
    .replace(/<\/(?:p|li|h\d|div)>|<br\s*\/?>/gi, '.\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, '’')
    .replace(NO_INFO, ' ')
    .replace(HEDGED, ' ')
    .replace(/[ \t]+/g, ' ');
}

/** Visa and relocation facts from a listing's title and description (plain text or HTML). */
export function visaFacts(text: string): VisaFacts {
  const plain = plainText(text);
  const facts: VisaFacts = {};
  if (REFUSAL.test(plain)) facts.visa = 'not-offered';
  else if (OFFER.test(plain)) facts.visa = 'offered';
  if (RELOCATION.test(plain) && !NO_RELOCATION.test(plain)) facts.relocation = true;
  return facts;
}

/** The sentence that set `visa`, trimmed to at most 200 characters; undefined when unknown. */
export function visaEvidence(text: string): string | undefined {
  const plain = plainText(text);
  const match = REFUSAL.exec(plain) ?? OFFER.exec(plain);
  if (!match) return undefined;
  const start = Math.max(
    plain.lastIndexOf('.', match.index) + 1,
    plain.lastIndexOf('\n', match.index) + 1,
    match.index - 80,
  );
  const stops = ['.', '!', '?', '\n'].map((c) => plain.indexOf(c, match.index + match[0].length));
  const end = Math.min(...stops.filter((i) => i >= 0), match.index + match[0].length + 80);
  // List bullets and emoji markers ("• ", "✅ ") are layout, not the listing's words.
  const sentence = plain
    .slice(start, end)
    .replace(/\s+/g, ' ')
    .replace(/^[\s•·*–—-]+/u, '')
    .trim();
  return sentence.length > 200 ? `${sentence.slice(0, 199)}…` : sentence;
}
