/**
 * Database tables. pgvector stores embeddings next to the text; Postgres full-text search
 * indexes the same rows, so hybrid retrieval needs only one database.
 *
 * This is the same schema that backend-python creates (app/db/models.py), so either backend
 * can run on a database the other one filled. Change both together.
 */
import { getSettings } from "../core/config.ts";
import { transaction } from "./pool.ts";

const INIT_LOCK = 4_711_001; // any constant: identifies "DevMind schema creation"

const schema = (dimension: number) => `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS documents (
  id             uuid PRIMARY KEY,
  name           varchar(255) NOT NULL,
  source_type    varchar(32) NOT NULL,
  path           varchar(1024) NOT NULL,
  content_hash   varchar(64) NOT NULL UNIQUE,  -- dedupe re-ingestion
  content_length integer NOT NULL,
  metadata       jsonb NOT NULL,
  created_at     timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS chunks (
  id            uuid PRIMARY KEY,
  document_id   uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  ordinal       integer NOT NULL,
  content       text NOT NULL,
  -- Denormalized from the document so retrieval never needs a join to filter or cite.
  path          varchar(1024) NOT NULL,
  source_type   varchar(32) NOT NULL,
  metadata      jsonb NOT NULL,
  embedding     vector(${dimension}) NOT NULL,
  -- Postgres keeps this up to date itself. The path is included with separators turned into
  -- spaces ("config/retries.yaml" -> "config retries yaml") so file names are searchable.
  search_vector tsvector GENERATED ALWAYS AS (
    to_tsvector('english', content || ' ' || translate(path, '/._-', '    '))
  ) STORED
);
CREATE INDEX IF NOT EXISTS ix_chunks_search_vector ON chunks USING gin (search_vector);
CREATE INDEX IF NOT EXISTS ix_chunks_embedding_hnsw
  ON chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS evaluation_runs (
  id         uuid PRIMARY KEY,
  dataset    varchar(64) NOT NULL,
  mode       varchar(32) NOT NULL,
  summary    jsonb NOT NULL,
  results    jsonb NOT NULL,
  created_at timestamptz NOT NULL
);
`;

export async function initDb(): Promise<void> {
  await transaction(async (client) => {
    // The API and the worker start together; IF NOT EXISTS alone can still race.
    await client.query("SELECT pg_advisory_xact_lock($1)", [INIT_LOCK]);
    await client.query(schema(getSettings().embeddingDimension));
  });
}
