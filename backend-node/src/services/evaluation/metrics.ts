/** Metric definitions. Pure functions so each one is easy to test and to explain. */
import { STOPWORDS } from "../retrieval/reranker.ts";

const FACT_MATCH_THRESHOLD = 0.75; // share of a fact's terms the answer must contain

// snake_case: these rows are the JSON of the reports and of /api/evaluations.
export type RetrievalRow = {
  id: string;
  question: string;
  type: string;
  expected_sources: string[];
  retrieved_sources: string[];
  retrieval_recall: number;
  retrieval_precision: number;
  reciprocal_rank: number;
  hit: boolean;
  latency_ms: number;
};

export type AgentRow = RetrievalRow & {
  answer: string;
  refused: boolean;
  answer_correct: boolean;
  cited_sources: string[];
  citation_valid: boolean;
  citation_precision: number;
  citation_accurate: boolean;
  route: string;
  prompt_tokens: number;
  completion_tokens: number;
  llm_calls: number;
};

/** Share of `of` that is also in `other` (duplicates count once). */
function shareIn(of: string[], other: string[]): number {
  const unique = new Set(of);
  return unique.size === 0 ? 0 : unique.intersection(new Set(other)).size / unique.size;
}

/** Share of the expected sources that appear in the top-k retrieved sources. */
export const recallAtK = (retrieved: string[], expected: string[]) => shareIn(expected, retrieved);

/** Share of the retrieved sources that are expected. */
export const precisionAtK = (retrieved: string[], expected: string[]) =>
  shareIn(retrieved, expected);

/** Share of the cited sources that are actually relevant sources. */
export const citationPrecision = (cited: string[], expected: string[]) => shareIn(cited, expected);

export function reciprocalRank(retrieved: string[], expected: string[]): number {
  const index = retrieved.findIndex((path) => expected.includes(path));
  return index === -1 ? 0 : 1 / (index + 1);
}

function factTerms(text: string): Set<string> {
  // Unlike retrieval terms, keep short numbers: "4" attempts or "6" replicas is the fact.
  // Split digits from letters so "3000ms" yields "3000" and "v2" yields "2".
  const words = text.toLowerCase().match(/[a-z]+|[0-9]+/g) ?? [];
  return new Set(
    words
      .filter((word) => /^\d/.test(word) || (word.length > 2 && !STOPWORDS.has(word)))
      .map((word) => (/^\d/.test(word) ? word : word.slice(0, 5))),
  );
}

/**
 * A fact counts as stated when most of its terms appear in the answer.
 *
 * Exact substring matching would fail on any rephrasing ("validated" vs "validates"); term
 * overlap tolerates that while still requiring the specific details (numbers, versions, names)
 * to be present. "a|b" lists equivalent forms, e.g. "5 seconds|5000".
 */
export function factSupported(answer: string, fact: string): boolean {
  const answerTerms = factTerms(answer);
  return fact.split("|").some((alternative) => {
    const wanted = factTerms(alternative);
    return (
      wanted.size > 0 && wanted.intersection(answerTerms).size / wanted.size >= FACT_MATCH_THRESHOLD
    );
  });
}

export function answerCorrect(answer: string, keyFacts: string[]): boolean {
  return keyFacts.length > 0 && keyFacts.every((fact) => factSupported(answer, fact));
}

export function percentile(values: number[], pct: number): number {
  const ordered = values.toSorted((a, b) => a - b);
  return ordered[Math.round((pct / 100) * (ordered.length - 1))] ?? 0;
}

function median(values: number[]): number {
  const ordered = values.toSorted((a, b) => a - b);
  const middle = ordered.length / 2;
  // Even count: the mean of the two middle values.
  return ((ordered[Math.ceil(middle) - 1] ?? 0) + (ordered[Math.floor(middle)] ?? 0)) / 2;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** Mean of one field over the rows; booleans count as 0 or 1. */
function average<Row>(rows: Row[], value: (row: Row) => number | boolean, digits = 4): number {
  if (rows.length === 0) return 0;
  return round(rows.reduce((sum, row) => sum + Number(value(row)), 0) / rows.length, digits);
}

const isAnswerable = (row: RetrievalRow) => row.expected_sources.length > 0;

export function summarize(rows: (RetrievalRow | AgentRow)[]) {
  const answerable = rows.filter(isAnswerable);
  const latencies = rows.map((row) => row.latency_ms);
  const types = [...new Set(answerable.map((row) => row.type))].sort();
  const generated = rows.filter((row): row is AgentRow => "answer" in row);
  return {
    cases: rows.length,
    answerable_cases: answerable.length,
    unanswerable_cases: rows.length - answerable.length,
    recall_at_k: average(answerable, (row) => row.retrieval_recall),
    hit_rate_at_k: average(answerable, (row) => row.hit),
    mrr: average(answerable, (row) => row.reciprocal_rank),
    precision_at_k: average(answerable, (row) => row.retrieval_precision),
    latency_ms_p50: round(median(latencies), 1),
    latency_ms_p95: round(percentile(latencies, 95), 1),
    recall_by_type: Object.fromEntries(
      types.map((type) => [
        type,
        average(
          answerable.filter((row) => row.type === type),
          (row) => row.retrieval_recall,
        ),
      ]),
    ),
    ...(generated.length > 0 ? summarizeAnswers(generated) : {}),
  };
}

function summarizeAnswers(rows: AgentRow[]) {
  const answerable = rows.filter(isAnswerable);
  const unanswerable = rows.filter((row) => !isAnswerable(row));
  const answered = answerable.filter((row) => !row.refused);
  return {
    answer_correctness: average(answerable, (row) => row.answer_correct),
    citation_accuracy: average(answered, (row) => row.citation_accurate),
    citation_precision: average(answered, (row) => row.citation_precision),
    citation_valid_rate: average(answered, (row) => row.citation_valid),
    false_refusal_rate: average(answerable, (row) => row.refused),
    correct_refusal_rate: average(unanswerable, (row) => row.refused),
    avg_prompt_tokens: average(rows, (row) => row.prompt_tokens, 1),
    avg_completion_tokens: average(rows, (row) => row.completion_tokens, 1),
    total_tokens: rows.reduce((sum, row) => sum + row.prompt_tokens + row.completion_tokens, 0),
    llm_calls: rows.reduce((sum, row) => sum + row.llm_calls, 0),
  };
}
