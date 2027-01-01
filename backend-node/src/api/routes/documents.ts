/** Adding and listing documents: synchronous indexing or the Redis-backed queue. */
import { Router } from "express";
import { z } from "zod";
import { type DocumentRow, listDocuments } from "../../db/documents.ts";
import {
  DocumentCreate,
  type DocumentList,
  DocumentListQuery,
  type DocumentOut,
} from "../../schemas/documents.ts";
import { parseText } from "../../services/ingestion/parsers.ts";
import { indexSource } from "../../services/ingestion/pipeline.ts";
import * as queue from "../../services/ingestion/queue.ts";
import type { Redis } from "../../services/redis.ts";
import { requireAdmin } from "../admin.ts";
import { HttpError, parse } from "../errors.ts";

/** The public fields of a row (content_hash stays internal). */
const toDocumentOut = (row: DocumentRow): DocumentOut => ({
  id: row.id,
  name: row.name,
  path: row.path,
  source_type: row.source_type,
  content_length: row.content_length,
  metadata: row.metadata,
  created_at: row.created_at.toISOString(),
});

export function documentRoutes(redis: Redis): Router {
  const router = Router();

  /** Synchronous ingestion of a single document. */
  router.post("/documents", requireAdmin, async (req, res) => {
    const { name, content, source_type } = parse(DocumentCreate, req.body);
    const document = await indexSource(parseText(name, content, source_type));
    res.status(201).json(toDocumentOut(document));
  });

  router.get("/documents", async (req, res) => {
    const { limit } = parse(DocumentListQuery, req.query, "query");
    const { items, total } = await listDocuments(limit);
    res.json({ items: items.map(toDocumentOut), total } satisfies DocumentList);
  });

  /** Async ingestion: queued in Redis and indexed by the worker. */
  router.post("/ingestions", requireAdmin, async (req, res) => {
    res.status(202).json(await queue.enqueue(redis, parse(DocumentCreate, req.body)));
  });

  router.get("/ingestions/:jobId", async (req, res) => {
    const job = await queue.getJob(redis, parse(z.uuid(), req.params.jobId, "path"));
    if (!job) throw new HttpError(404, "ingestion job not found");
    res.json(job);
  });

  return router;
}
