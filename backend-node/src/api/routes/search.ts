/** Retrieval only (no LLM): what the agent would see for a query. */
import { posix } from "node:path";
import { Router } from "express";
import { SearchRequest, type SearchResponse } from "../../schemas/search.ts";
import { search } from "../../services/retrieval/hybrid.ts";
import { parse } from "../errors.ts";

export function searchRoutes(): Router {
  const router = Router();

  router.post("/search", async (req, res) => {
    const { query, top_k, mode } = parse(SearchRequest, req.body);
    const { hits, topSimilarity } = await search(query, top_k, mode);
    res.json({
      query,
      mode,
      top_similarity: topSimilarity,
      results: hits.map((hit, index) => ({
        chunk_id: hit.chunkId,
        document_name: posix.basename(hit.path),
        path: hit.path,
        content: hit.content,
        score: hit.score,
        similarity: hit.similarity,
        rank: index + 1,
        retrieval_method: hit.method,
        metadata: hit.metadata,
      })),
    } satisfies SearchResponse);
  });

  return router;
}
