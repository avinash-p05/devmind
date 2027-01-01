/** parse -> chunk -> embed -> store. Shared by the API, the Redis worker and the CLI script. */
import { createHash, randomUUID } from "node:crypto";
import { getSettings } from "../../core/config.ts";
import {
  type DocumentRow,
  findDocumentByHash,
  findExistingHashes,
  insertDocument,
  type NewDocument,
} from "../../db/documents.ts";
import { transaction } from "../../db/pool.ts";
import { embed } from "../llm.ts";
import { chunkText } from "./chunking.ts";
import type { ParsedSource } from "./parsers.ts";

export type IndexStats = {
  discovered: number;
  indexed: number;
  skipped_duplicates: number;
  failed: number;
  chunks: number;
  errors: string[];
  duration_ms: number;
};

/** Index sources in batches. One embedding call and one transaction per batch. */
export async function indexSources(sources: ParsedSource[], batchSize = 64): Promise<IndexStats> {
  const started = performance.now();
  const stats: IndexStats = {
    discovered: sources.length,
    indexed: 0,
    skipped_duplicates: 0,
    failed: 0,
    chunks: 0,
    errors: [],
    duration_ms: 0,
  };
  for (let offset = 0; offset < sources.length; offset += batchSize) {
    const batch = sources.slice(offset, offset + batchSize);
    const unique = await dropDuplicates(batch);
    stats.skipped_duplicates += batch.length - unique.length;
    if (unique.length === 0) continue;
    try {
      const stored = await storeDocuments(await buildDocuments(unique));
      stats.indexed += stored.length;
      stats.skipped_duplicates += unique.length - stored.length;
      stats.chunks += stored.reduce((sum, document) => sum + document.chunks.length, 0);
    } catch (error) {
      // One bad batch must not stop a 1,000-file ingestion.
      stats.failed += unique.length;
      stats.errors.push(`batch at ${offset}: ${error instanceof Error ? error.message : error}`);
    }
  }
  stats.duration_ms = Number((performance.now() - started).toFixed(1));
  return stats;
}

/** Index one source; returns the stored document (the existing one for duplicates). */
export async function indexSource(source: ParsedSource): Promise<DocumentRow> {
  const stats = await indexSources([source]);
  if (stats.errors[0]) throw new Error(stats.errors[0]);
  const document = await findDocumentByHash(hash(source.content));
  if (!document) throw new Error("document has no text to index");
  return document;
}

async function dropDuplicates(batch: ParsedSource[]): Promise<ParsedSource[]> {
  const seen = await findExistingHashes(batch.map((source) => hash(source.content)));
  return batch.filter((source) => {
    const digest = hash(source.content);
    if (seen.has(digest) || !source.content.trim()) return false;
    seen.add(digest);
    return true;
  });
}

async function buildDocuments(batch: ParsedSource[]): Promise<NewDocument[]> {
  const { chunkSize, chunkOverlap } = getSettings();
  const chunked = batch.map((source) => ({
    source,
    texts: chunkText(source.content, chunkSize, chunkOverlap),
  }));
  // Prefix each chunk with its path and title before embedding, so a chunk from the middle of a
  // file still "knows" which file and topic it belongs to.
  const vectors = await embed(
    chunked.flatMap(({ source, texts }) =>
      texts.map((text) => `${source.path}\n${source.metadata.title ?? ""}\n${text}`),
    ),
  );
  let next = 0;
  return chunked.map(({ source, texts }) => ({
    id: randomUUID(),
    name: source.name,
    source_type: source.sourceType,
    path: source.path,
    content_hash: hash(source.content),
    content_length: [...source.content].length, // characters, not UTF-16 units
    metadata: source.metadata,
    created_at: new Date(),
    chunks: texts.map((content) => ({
      id: randomUUID(),
      content,
      embedding: vectors[next++] ?? [],
    })),
  }));
}

async function storeDocuments(documents: NewDocument[]): Promise<NewDocument[]> {
  return transaction(async (client) => {
    const stored: NewDocument[] = [];
    // One at a time on purpose: a transaction lives on a single connection.
    for (const document of documents) {
      if (await insertDocument(client, document)) stored.push(document);
    }
    return stored;
  });
}

const hash = (content: string) => createHash("sha256").update(content, "utf8").digest("hex");
