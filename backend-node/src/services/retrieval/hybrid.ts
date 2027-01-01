/** Hybrid retrieval: pgvector cosine search + Postgres full-text search, fused and reranked. */
import type { Metadata } from "../../db/documents.ts";
import { query as sql } from "../../db/pool.ts";
import { embed } from "../llm.ts";
import { reciprocalRankFusion, rerank } from "./reranker.ts";

const CANDIDATES_PER_RETRIEVER = 20;

export type SearchMode = "vector" | "keyword" | "hybrid";

export type Hit = {
  chunkId: string;
  path: string;
  sourceType: string;
  content: string;
  metadata: Metadata;
  /** Final ranking score for the mode used. */
  score: number;
  /** Cosine similarity to the query, when the vector search found it. */
  similarity: number | null;
  method: SearchMode;
};

export type Retrieval = {
  hits: Hit[];
  /** Best cosine similarity among vector candidates. The agent's guardrail uses it to decide
   * whether retrieval found anything relevant enough to be worth an LLM call. */
  topSimilarity: number;
};

type ChunkRow = {
  id: string;
  path: string;
  source_type: string;
  content: string;
  metadata: Metadata;
  score: number;
};

async function vectorSearch(vector: number[], sourceTypes?: string[]): Promise<ChunkRow[]> {
  // <=> is cosine distance; ordering by it directly is what lets Postgres use the HNSW index.
  return sql<ChunkRow>(
    `SELECT id, path, source_type, content, metadata, 1 - (embedding <=> $1::vector) AS score
     FROM chunks
     WHERE $2::text[] IS NULL OR source_type = ANY($2)
     ORDER BY embedding <=> $1::vector
     LIMIT ${CANDIDATES_PER_RETRIEVER}`,
    [JSON.stringify(vector), sourceTypes ?? null],
  );
}

async function keywordSearch(query: string, sourceTypes?: string[]): Promise<ChunkRow[]> {
  // plainto_tsquery ANDs every term, so a full question ("where is retry backoff configured?")
  // would only match chunks containing all of them. OR the stemmed, stopword-free terms
  // instead; ts_rank_cd still ranks chunks matching more terms higher.
  return sql<ChunkRow>(
    `SELECT id, path, source_type, content, metadata,
            ts_rank_cd(search_vector, terms.query)::float8 AS score
     FROM chunks,
          to_tsquery('english', replace(plainto_tsquery('english', $1)::text, '&', '|'))
            AS terms (query)
     WHERE search_vector @@ terms.query
       AND ($2::text[] IS NULL OR source_type = ANY($2))
     ORDER BY score DESC
     LIMIT ${CANDIDATES_PER_RETRIEVER}`,
    [query, sourceTypes ?? null],
  );
}

/** `sourceTypes` restricts the search (e.g. code only). */
export async function search(
  query: string,
  topK = 5,
  mode: SearchMode = "hybrid",
  sourceTypes?: string[],
): Promise<Retrieval> {
  // The two searches are independent, so run them at the same time (each borrows its own
  // connection from the pool).
  const [vectorRows, keywordRows] = await Promise.all([
    mode === "keyword" ? [] : embed([query]).then(([v]) => vectorSearch(v ?? [], sourceTypes)),
    mode === "vector" ? [] : keywordSearch(query, sourceTypes),
  ]);

  const chunks = new Map([...vectorRows, ...keywordRows].map((row) => [row.id, row]));
  const similarity = new Map(vectorRows.map((row) => [row.id, row.score]));
  const inKeyword = new Set(keywordRows.map((row) => row.id));

  const ranked =
    mode === "hybrid"
      ? fuse(query, vectorRows, keywordRows, chunks)
      : [...vectorRows, ...keywordRows].map((row) => ({ item: row, score: row.score }));

  return {
    hits: ranked.slice(0, topK).map(({ item: row, score }) => {
      const cosine = similarity.get(row.id);
      return {
        chunkId: row.id,
        path: row.path,
        sourceType: row.source_type,
        content: row.content,
        metadata: row.metadata,
        score: round4(score),
        similarity: cosine === undefined ? null : round4(cosine),
        method: cosine === undefined ? "keyword" : inKeyword.has(row.id) ? "hybrid" : "vector",
      };
    }),
    topSimilarity: round4(Math.max(0, ...similarity.values())),
  };
}

function fuse(
  query: string,
  vectorRows: ChunkRow[],
  keywordRows: ChunkRow[],
  chunks: Map<string, ChunkRow>,
) {
  const fused = reciprocalRankFusion([
    vectorRows.map((row) => row.id),
    keywordRows.map((row) => row.id),
  ]);
  const candidates = [...chunks.values()].map((row) => ({
    item: row,
    text: `${row.path} ${row.content}`,
    score: fused.get(row.id) ?? 0,
  }));
  return rerank(query, candidates);
}

const round4 = (value: number) => Number(value.toFixed(4));
