/**
 * Turns a plain-text job description into typed blocks (paragraphs, sub-headings, lists).
 * Input is text only; output is rendered as React text nodes, so no HTML is ever injected.
 */
export type DescriptionBlock =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] };

const BULLET = /^\s*(?:[•●▪◦‣∙·*■□➤►▸✓✔]|[-–—](?=\s))\s*/u;
const NUMBERED = /^\s*(\d{1,2})[.)]\s+/;

function isBullet(line: string) {
  return BULLET.test(line) && line.replace(BULLET, '').trim().length > 0;
}
function isNumbered(line: string) {
  return NUMBERED.test(line);
}

/** Short lines that read as section titles: "Requirements:", "WHAT YOU'LL DO", "Benefits". */
function isHeading(line: string, next: string | undefined): boolean {
  const text = line.trim();
  if (text.length < 3 || text.length > 80) return false;
  if (isBullet(text) || isNumbered(text)) return false;
  const words = text.split(/\s+/).length;
  // "Requirements:" – a short line ending in a colon, no sentence before the colon.
  if (/:$/.test(text) && words <= 6 && !/[.!?]\s/.test(text)) return true;
  const letters = text.replace(/[^\p{L}]/gu, '');
  // "ABOUT THE ROLE" – all capitals, mostly letters (not "$120,000—$150,000 USD").
  if (
    letters.length >= 4 &&
    letters === letters.toUpperCase() &&
    letters !== letters.toLowerCase() &&
    letters.length / text.replace(/\s/g, '').length > 0.7 &&
    words <= 8
  )
    return true;
  // "What you'll do" followed by a list – short, no closing punctuation.
  if (next && (isBullet(next) || isNumbered(next)) && words <= 6 && !/[.!?,;]$/.test(text))
    return true;
  // "About the project" followed by a full paragraph – very short, capitalised, unpunctuated.
  if (next && next.length > 80 && words <= 5 && /^\p{Lu}/u.test(text) && !/[.!?,;:)]$/.test(text))
    return true;
  return false;
}

export function parseDescription(text: string): DescriptionBlock[] {
  const lines = text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    // A bullet glyph alone on its line belongs to the text on the next line.
    .reduce<string[]>((out, line) => {
      const previous = out[out.length - 1];
      if (previous !== undefined && BULLET.test(previous) && !isBullet(previous)) {
        out[out.length - 1] = `${previous.trim()} ${line}`;
      } else out.push(line);
      return out;
    }, []);
  const blocks: DescriptionBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isBullet(line) || isNumbered(line)) {
      const ordered = !isBullet(line);
      const items: string[] = [];
      while (i < lines.length && (ordered ? isNumbered(lines[i]) : isBullet(lines[i]))) {
        items.push(lines[i].replace(ordered ? NUMBERED : BULLET, '').trim());
        i++;
      }
      i--;
      blocks.push({ type: 'list', ordered, items });
    } else if (isHeading(line, lines[i + 1])) {
      blocks.push({ type: 'heading', text: line.replace(/:$/, '').trim() });
    } else {
      blocks.push({ type: 'paragraph', text: line });
    }
  }
  // A heading with nothing after it is just a short closing line.
  const last = blocks[blocks.length - 1];
  if (last?.type === 'heading') blocks[blocks.length - 1] = { type: 'paragraph', text: last.text };
  return blocks;
}
