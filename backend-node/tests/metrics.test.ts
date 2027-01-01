import { expect, it } from "vitest";
import * as metrics from "../src/services/evaluation/metrics.ts";

it("computes recall, precision and reciprocal rank", () => {
  const retrieved = ["a.md", "b.md", "a.md", "c.md"];
  const expected = ["b.md", "d.md"];
  expect(metrics.recallAtK(retrieved, expected)).toBe(0.5);
  expect(metrics.precisionAtK(retrieved, expected)).toBeCloseTo(1 / 3); // unique documents
  expect(metrics.reciprocalRank(retrieved, expected)).toBe(0.5);
  expect(metrics.reciprocalRank(["a.md"], expected)).toBe(0);
});

it("matches facts across rephrasing but requires the details", () => {
  expect(metrics.factSupported("The URI gets validated before exchange", "URI validated")).toBe(
    true,
  );
  expect(metrics.factSupported("It retries up to 4 times", "4")).toBe(true);
  expect(metrics.factSupported("It retries up to 5 times", "4")).toBe(false);
  expect(metrics.factSupported("The timeout is 3000ms", "3000")).toBe(true);
});

it("accepts any of a fact's alternatives", () => {
  expect(metrics.factSupported("Requests waited 5 seconds", "5 seconds|5000")).toBe(true);
  expect(metrics.factSupported("waited=5000ms", "5 seconds|5000ms")).toBe(true);
});

it("needs every fact for a correct answer", () => {
  const facts = ["502", "503", "504"];
  expect(metrics.answerCorrect("codes 502, 503 and 504", facts)).toBe(true);
  expect(metrics.answerCorrect("codes 502 and 503", facts)).toBe(false);
  expect(metrics.answerCorrect("anything", [])).toBe(false);
});

it("computes citation precision", () => {
  expect(metrics.citationPrecision(["a.md", "b.md"], ["a.md"])).toBe(0.5);
  expect(metrics.citationPrecision([], ["a.md"])).toBe(0);
});

it("summarizes answerable and unanswerable questions separately", () => {
  const answerable: metrics.AgentRow = {
    id: "q1",
    question: "?",
    type: "docs",
    expected_sources: ["a.md"],
    retrieved_sources: ["a.md", "b.md"],
    retrieval_recall: 1,
    retrieval_precision: 0.5,
    reciprocal_rank: 1,
    hit: true,
    latency_ms: 10,
    answer: "x [1]",
    refused: false,
    answer_correct: true,
    cited_sources: ["a.md"],
    citation_valid: true,
    citation_precision: 1,
    citation_accurate: true,
    route: "docs",
    prompt_tokens: 100,
    completion_tokens: 10,
    llm_calls: 1,
  };
  const unanswerable: metrics.AgentRow = {
    ...answerable,
    type: "unanswerable",
    expected_sources: [],
    retrieval_recall: 0,
    reciprocal_rank: 0,
    hit: false,
    latency_ms: 30,
    refused: true,
    prompt_tokens: 0,
    completion_tokens: 0,
    llm_calls: 0,
  };
  expect(metrics.summarize([answerable, unanswerable])).toMatchObject({
    recall_at_k: 1, // the unanswerable row does not drag recall down
    correct_refusal_rate: 1,
    false_refusal_rate: 0,
    latency_ms_p50: 20,
    total_tokens: 110,
    llm_calls: 1,
  });
});
