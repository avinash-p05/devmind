/** Fusion and reranking for hybrid search: reciprocal rank fusion, then term coverage. */

const RRF_K = 60; // standard Reciprocal Rank Fusion constant

export const STOPWORDS = new Set(
  (
    "a an and are as at be by did do does for from how in is it of on or should the this " +
    "to was what when where which who why with"
  ).split(" "),
);

/**
 * score(item) = sum over rankings of 1 / (k + rank).
 *
 * Uses only rank positions, so cosine similarities and full-text scores, which live on
 * different scales, never have to be compared. An item ranked high by *either* retriever
 * scores well; an item ranked high by both scores best.
 */
export function reciprocalRankFusion<T>(rankings: T[][], k = RRF_K): Map<T, number> {
  if (k <= 0) throw new RangeError("k must be positive");
  const scores = new Map<T, number>();
  for (const ranking of rankings) {
    for (const [index, item] of ranking.entries()) {
      scores.set(item, (scores.get(item) ?? 0) + 1 / (k + index + 1));
    }
  }
  return scores;
}

/** A 5-character prefix is a cheap stemmer: "normalized" and "normalization" both match. */
function terms(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return new Set(
    words.filter((word) => word.length > 2 && !STOPWORDS.has(word)).map((word) => word.slice(0, 5)),
  );
}

/** Fraction of the distinct query terms that appear in the text. */
export function termCoverage(query: string, text: string): number {
  const queryTerms = terms(query);
  if (queryTerms.size === 0) return 0;
  return queryTerms.intersection(terms(text)).size / queryTerms.size;
}

export type Candidate<T> = { item: T; text: string; score: number };

/**
 * Second-stage rerank of fused candidates. RRF only sees rank positions; this stage reads the
 * text and rewards chunks that cover more of the question, so a chunk that one retriever ranked
 * low but that matches the whole question can move up.
 */
export function rerank<T>(
  query: string,
  candidates: Candidate<T>[],
  coverageWeight = 0.5,
): { item: T; score: number }[] {
  if (coverageWeight < 0 || coverageWeight > 1) {
    throw new RangeError("coverageWeight must be between 0 and 1");
  }
  const topScore = Math.max(...candidates.map((candidate) => candidate.score)) || 1;
  return candidates
    .map(({ item, text, score }) => ({
      item,
      score: (1 - coverageWeight) * (score / topScore) + coverageWeight * termCoverage(query, text),
    }))
    .sort((a, b) => b.score - a.score);
}
