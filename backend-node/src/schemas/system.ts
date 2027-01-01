/** Health and workspace statistics. */
import { z } from "zod";

const Providers = z.object({
  llm_base_url: z.string(),
  llm_model: z.string(),
  embedding_provider: z.string(),
});

export const HealthResponse = z.object({
  status: z.string(),
  environment: z.string(),
  providers: Providers,
});
export type HealthResponse = z.infer<typeof HealthResponse>;

export const StatsResponse = z.object({
  documents: z.int(),
  chunks: z.int(),
  characters: z.int(),
  last_indexed_at: z.iso.datetime().nullable(),
  by_source_type: z.record(z.string(), z.int()),
  services: z.array(z.object({ name: z.string(), documents: z.int() })),
  ingestion: z.object({
    pending: z.int().nullable(),
    jobs_by_status: z.record(z.string(), z.int()),
  }),
  providers: Providers,
  min_score: z.number(),
  llm_quota: z
    .object({ limit: z.int(), used: z.int(), resets_in_seconds: z.int() })
    .nullable()
    .describe("LLM calls in the current clock hour"),
  benchmark: z.record(z.string(), z.unknown()).nullable(),
});
export type StatsResponse = z.infer<typeof StatsResponse>;
