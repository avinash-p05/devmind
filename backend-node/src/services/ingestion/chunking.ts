/** Overlapping, line-aware chunking: chunks break on line boundaries where possible. */

/** Collapse runs of spaces and blank lines; keep line structure (it matters for code/logs). */
export function normalize(text: string): string {
  return text
    .split(/\r\n|[\n\r\v\f\x85\u2028\u2029]/)
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Split into ~chunkSize character windows that overlap by `overlap` characters.
 *
 * Each window ends at the last line break inside it when there is one, so chunks don't cut a
 * sentence or a code line in half. The overlap keeps a fact that sits on a boundary retrievable
 * from either side.
 */
export function chunkText(input: string, chunkSize = 1000, overlap = 150): string[] {
  if (chunkSize <= 0) throw new RangeError("chunkSize must be positive");
  if (overlap < 0 || overlap >= chunkSize) {
    throw new RangeError("overlap must be non-negative and smaller than chunkSize");
  }

  const text = normalize(input);
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length) {
      const boundary = text.slice(start, end).lastIndexOf("\n");
      if (boundary > Math.floor(chunkSize / 2)) end = start + boundary;
      else if (splitsCharacter(text, end) && end - 1 > start) end -= 1;
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= text.length) break;

    // Start the next chunk `overlap` characters back, snapped forward to a line start.
    let next = end - overlap;
    const lineBreak = text.indexOf("\n", Math.max(next, 0));
    if (lineBreak !== -1 && lineBreak < end) next = lineBreak + 1;
    next = Math.max(next, start + 1);
    start = splitsCharacter(text, next) ? next + 1 : next;
  }
  return chunks;
}

/** JavaScript strings are UTF-16: an emoji is two units, and half of one is invalid text. */
function splitsCharacter(text: string, index: number): boolean {
  return (
    /[\uDC00-\uDFFF]/.test(text.charAt(index)) && /[\uD800-\uDBFF]/.test(text.charAt(index - 1))
  );
}
