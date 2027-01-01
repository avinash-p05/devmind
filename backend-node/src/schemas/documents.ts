/** Documents and the asynchronous ingestion queue. */
import { z } from "zod";

export const DocumentCreate = z.object({
  name: z.string().min(1).max(255).describe("File name or relative path"),
  content: z
    .string()
    .min(1)
    .refine((text) => text.trim() !== "", "must contain some text"),
  source_type: z
    .enum(["document", "code", "config", "log", "incident", "repository"])
    .nullish()
    .describe("Inferred from the path when missing"),
});
export type DocumentCreate = z.infer<typeof DocumentCreate>;

export const DocumentListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(5000).default(100),
});

export const DocumentOut = z.object({
  id: z.uuid(),
  name: z.string(),
  path: z.string(),
  source_type: z.string(),
  content_length: z.int(),
  metadata: z.record(z.string(), z.string()),
  created_at: z.iso.datetime(),
});
export type DocumentOut = z.infer<typeof DocumentOut>;

export const DocumentList = z.object({ items: z.array(DocumentOut), total: z.int() });
export type DocumentList = z.infer<typeof DocumentList>;

export const IngestionJob = z.object({
  id: z.uuid(),
  status: z.enum(["queued", "processing", "retrying", "completed", "failed"]),
  attempts: z.int().default(0),
  document_id: z.uuid().nullable().default(null),
  error: z.string().nullable().default(null),
});
export type IngestionJob = z.infer<typeof IngestionJob>;
