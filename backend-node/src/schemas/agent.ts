/** Agent answers: grounded chat and incident analysis. */
import { z } from "zod";

const Confidence = z.enum(["high", "low"]);

export const ChatRequest = z.object({
  query: z.string().min(1).max(2000),
  top_k: z.int().min(1).max(10).default(5),
});

export const Citation = z.object({
  number: z.int(),
  chunk_id: z.uuid(),
  document_name: z.string(),
  path: z.string(),
  score: z.number(),
  metadata: z.record(z.string(), z.string()),
});
export type Citation = z.infer<typeof Citation>;

export const ChatResponse = z.object({
  query: z.string(),
  answer: z.string(),
  route: z.string(),
  tools_used: z.array(z.string()),
  refused: z.boolean(),
  confidence: Confidence,
  evidence_sufficient: z.boolean(),
  citations: z.array(Citation),
  citation_validation_passed: z.boolean(),
  top_similarity: z.number(),
  llm_model: z.string(),
  prompt_tokens: z.int(),
  completion_tokens: z.int(),
  total_tokens: z.int(),
  latency_ms: z.number(),
});
export type ChatResponse = z.infer<typeof ChatResponse>;

export const IncidentAnalyzeRequest = z.object({
  query: z.string().min(1).max(2000),
  service: z.string().min(1).max(120),
  severity: z.string().max(32).default("unknown"),
  top_k: z.int().min(1).max(10).default(5),
});
export type IncidentAnalyzeRequest = z.infer<typeof IncidentAnalyzeRequest>;

export const IncidentAnalysis = z.object({
  service: z.string(),
  severity: z.string(),
  root_cause_hypothesis: z.string(),
  affected_component: z.string(),
  recommended_next_steps: z.array(z.string()),
  unresolved_questions: z.array(z.string()),
  evidence: z.array(Citation).describe("Sources the analysis cited"),
  retrieved: z.array(Citation).describe("Everything the agent retrieved and showed the model"),
  confidence: Confidence,
  route: z.string(),
  total_tokens: z.int(),
});
export type IncidentAnalysis = z.infer<typeof IncidentAnalysis>;
