/** Run the evaluation dataset through the retriever (retrievalOnly) or the full agent. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DATA_DIR } from "../../core/config.ts";
import { type AgentState, runAgent } from "../agent/graph.ts";
import { type SearchMode, search } from "../retrieval/hybrid.ts";
import * as metrics from "./metrics.ts";

export type EvaluationCase = {
  id: string;
  type: string;
  question: string;
  expected_sources: string[];
  key_facts: string[];
};

export class DatasetNotFound extends Error {
  override name = "DatasetNotFound";
}

export async function loadDataset(version = "v1"): Promise<EvaluationCase[]> {
  let text: string;
  try {
    text = await readFile(join(DATA_DIR, "evaluation", `${version}.jsonl`), "utf8");
  } catch {
    throw new DatasetNotFound(`evaluation dataset not found: ${version}`);
  }
  return text
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as EvaluationCase);
}

type EvaluateOptions = { mode?: SearchMode; topK?: number; retrievalOnly?: boolean };

export async function evaluate(
  cases: EvaluationCase[],
  { mode = "hybrid", topK = 5, retrievalOnly = false }: EvaluateOptions = {},
) {
  const results: (metrics.RetrievalRow | metrics.AgentRow)[] = [];
  // One question at a time: running them together would distort the measured latencies.
  for (const testCase of cases) {
    const started = performance.now();
    const elapsed = () => Number((performance.now() - started).toFixed(1));
    if (retrievalOnly) {
      const { hits } = await search(testCase.question, topK, mode);
      const paths = hits.map((hit) => hit.path);
      results.push(retrievalRow(testCase, paths, elapsed()));
    } else {
      const state = await runAgent(testCase.question, { topK });
      results.push(agentRow(testCase, state, elapsed()));
    }
  }
  return { summary: metrics.summarize(results), results };
}

function retrievalRow(
  testCase: EvaluationCase,
  retrieved: string[],
  latencyMs: number,
): metrics.RetrievalRow {
  const expected = testCase.expected_sources;
  const recall = metrics.recallAtK(retrieved, expected);
  return {
    id: testCase.id,
    question: testCase.question,
    type: testCase.type,
    expected_sources: expected,
    retrieved_sources: retrieved,
    retrieval_recall: recall,
    retrieval_precision: metrics.precisionAtK(retrieved, expected),
    reciprocal_rank: metrics.reciprocalRank(retrieved, expected),
    hit: recall > 0,
    latency_ms: latencyMs,
  };
}

function agentRow(
  testCase: EvaluationCase,
  state: AgentState,
  latencyMs: number,
): metrics.AgentRow {
  const paths = state.hits.map((hit) => hit.path);
  const cited = state.cited.flatMap((number) => paths[number - 1] ?? []);
  const precision = metrics.citationPrecision(cited, testCase.expected_sources);
  const answerable = testCase.expected_sources.length > 0;
  return {
    ...retrievalRow(testCase, paths, latencyMs),
    answer: state.answer,
    refused: state.refused,
    // The right answer to an unanswerable question is "I don't know".
    answer_correct: answerable
      ? !state.refused && metrics.answerCorrect(state.answer, testCase.key_facts)
      : state.refused,
    cited_sources: cited,
    citation_valid: state.citationsValid,
    citation_precision: precision,
    // Valid citations, and at least one of them points at a source that holds the answer.
    citation_accurate: state.citationsValid && precision > 0,
    route: state.route,
    prompt_tokens: state.promptTokens,
    completion_tokens: state.completionTokens,
    llm_calls: state.generationAttempts,
  };
}
