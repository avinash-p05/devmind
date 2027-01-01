/** Queries on the documents table (and inserting a document together with its chunks). */
import type pg from "pg";
import { query } from "./pool.ts";

export type Metadata = Record<string, string>;

export type DocumentRow = {
  id: string;
  name: string;
  source_type: string;
  path: string;
  content_hash: string;
  content_length: number;
  metadata: Metadata;
  created_at: Date;
};

export type NewChunk = { id: string; content: string; embedding: number[] };
export type NewDocument = DocumentRow & { chunks: NewChunk[] };

export async function listDocuments(
  limit: number,
): Promise<{ items: DocumentRow[]; total: number }> {
  const [items, counts] = await Promise.all([
    query<DocumentRow>("SELECT * FROM documents ORDER BY created_at DESC LIMIT $1", [limit]),
    query<{ total: number }>("SELECT count(*)::int AS total FROM documents"),
  ]);
  return { items, total: counts[0]?.total ?? 0 };
}

export async function findDocumentByHash(hash: string): Promise<DocumentRow | undefined> {
  const rows = await query<DocumentRow>("SELECT * FROM documents WHERE content_hash = $1", [hash]);
  return rows[0];
}

export async function findExistingHashes(hashes: string[]): Promise<Set<string>> {
  const rows = await query<{ content_hash: string }>(
    "SELECT content_hash FROM documents WHERE content_hash = ANY($1)",
    [hashes],
  );
  return new Set(rows.map((row) => row.content_hash));
}

/** Returns false when another process stored the same content first (nothing is inserted). */
export async function insertDocument(client: pg.PoolClient, doc: NewDocument): Promise<boolean> {
  const metadata = JSON.stringify(doc.metadata);
  const inserted = await client.query(
    `INSERT INTO documents
       (id, name, source_type, path, content_hash, content_length, metadata, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (content_hash) DO NOTHING`,
    [
      doc.id,
      doc.name,
      doc.source_type,
      doc.path,
      doc.content_hash,
      doc.content_length,
      metadata,
      doc.created_at,
    ],
  );
  if (!inserted.rowCount) return false;
  // One statement for all chunks: unnest turns the parallel arrays into rows.
  await client.query(
    `INSERT INTO chunks
       (id, document_id, ordinal, content, path, source_type, metadata, embedding)
     SELECT c.id, $1, c.position - 1, c.content, $2, $3, $4, c.embedding::vector
     FROM unnest($5::uuid[], $6::text[], $7::text[])
       WITH ORDINALITY AS c (id, content, embedding, position)`,
    [
      doc.id,
      doc.path,
      doc.source_type,
      metadata,
      doc.chunks.map((chunk) => chunk.id),
      doc.chunks.map((chunk) => chunk.content),
      doc.chunks.map((chunk) => JSON.stringify(chunk.embedding)), // pgvector reads "[1,2,3]"
    ],
  );
  return true;
}
