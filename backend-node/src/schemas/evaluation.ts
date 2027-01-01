/** Benchmark runs over the evaluation dataset. */
import { z } from "zod";

export const EvaluationRunRequest = z.object({
  // Becomes a file name (data/evaluation/<version>.jsonl), so no slashes.
  dataset_version: z
    .string()
    .regex(/^[\w-]+$/)
    .default("v1"),
  mode: z.enum(["hybrid", "vector", "keyword"]).default("hybrid"),
  top_k: z.int().min(1).max(20).default(5),
  retrieval_only: z.boolean().default(false).describe("Skip the LLM; measure retrieval"),
});

export const EvaluationRunResponse = z.object({
  id: z.uuid(),
  dataset_version: z.string(),
  mode: z.string(),
  summary: z.record(z.string(), z.unknown()),
  results: z.array(z.record(z.string(), z.unknown())),
  created_at: z.iso.datetime(),
});
export type EvaluationRunResponse = z.infer<typeof EvaluationRunResponse>;
