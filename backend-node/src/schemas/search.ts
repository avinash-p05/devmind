/** Retrieval without the agent: ranked chunks for a query. */
import { z } from "zod";

export const SearchRequest = z.object({
  query: z.string().min(1).max(2000),
  top_k: z.int().min(1).max(20).default(5),
  mode: z
    .enum(["hybrid", "vector", "keyword", "semantic"])
    .default("hybrid")
    .transform((mode) => (mode === "semantic" ? "vector" : mode)),
});

export const SearchResponse = z.object({
  query: z.string(),
  mode: z.string(),
  top_similarity: z.number(),
  results: z.array(
    z.object({
      chunk_id: z.uuid(),
      document_name: z.string(),
      path: z.string(),
      content: z.string(),
      score: z.number(),
      similarity: z.number().nullable(),
      rank: z.int(),
      retrieval_method: z.enum(["hybrid", "vector", "keyword"]),
      metadata: z.record(z.string(), z.string()),
    }),
  ),
});
export type SearchResponse = z.infer<typeof SearchResponse>;
