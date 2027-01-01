import { expect, it } from "vitest";
import { reciprocalRankFusion, rerank, termCoverage } from "../src/services/retrieval/reranker.ts";

it("RRF rewards agreement between retrievers", () => {
  const scores = reciprocalRankFusion([
    ["a", "b", "c"],
    ["b", "d"],
  ]);
  expect(scores.get("a")).toBeCloseTo(1 / 61);
  expect(scores.get("b")).toBeCloseTo(1 / 62 + 1 / 61); // 2nd + 1st beats a lone 1st
  expect(Math.max(...scores.values())).toBe(scores.get("b"));
});

it("RRF treats both retrievers equally and rejects a non-positive k", () => {
  const scores = reciprocalRankFusion([["vector_top"], ["keyword_top"]]);
  expect(scores.get("vector_top")).toBe(scores.get("keyword_top"));
  expect(() => reciprocalRankFusion([["a"]], 0)).toThrow(RangeError);
});

it("term coverage uses prefix stemming and ignores stopwords", () => {
  expect(termCoverage("Where is severity normalized?", "normalize_severity maps labels")).toBe(1);
  expect(termCoverage("the of and", "anything")).toBe(0);
});

it("rerank promotes the candidate that covers the question", () => {
  const ranked = rerank("retry backoff configuration", [
    { item: "noise", text: "deploy record with unrelated changes", score: 1 },
    { item: "answer", text: "config/retries.yaml retry backoff configuration", score: 0.6 },
  ]);
  expect(ranked.map((entry) => entry.item)).toEqual(["answer", "noise"]);
});

it("rerank with zero coverage weight keeps the fusion order, and accepts no candidates", () => {
  const candidates = [
    { item: "first", text: "x", score: 1 },
    { item: "second", text: "retry backoff", score: 0.5 },
  ];
  expect(rerank("retry backoff", candidates, 0).map((entry) => entry.item)).toEqual([
    "first",
    "second",
  ]);
  expect(rerank("anything", [])).toEqual([]);
});
