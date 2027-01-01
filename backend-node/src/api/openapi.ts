/** The OpenAPI document behind /api/docs, generated from the zod schemas the routes use. */
import { z } from "zod";
import * as agent from "../schemas/agent.ts";
import * as documents from "../schemas/documents.ts";
import * as evaluation from "../schemas/evaluation.ts";
import * as search from "../schemas/search.ts";
import * as system from "../schemas/system.ts";

type Endpoint = {
  method: "get" | "post";
  path: string;
  tag: string;
  summary: string;
  body?: z.ZodType;
  response: z.ZodType;
  status?: number;
  parameters?: object[];
  admin?: boolean;
};

const uuidInPath = (name: string) => ({
  name,
  in: "path",
  required: true,
  schema: { type: "string", format: "uuid" },
});

const ENDPOINTS: Endpoint[] = [
  {
    method: "get",
    path: "/api/health",
    tag: "system",
    summary: "Service health",
    response: system.HealthResponse,
  },
  {
    method: "get",
    path: "/api/stats",
    tag: "system",
    summary: "What is indexed, queue state, configured models and the latest benchmark",
    response: system.StatsResponse,
  },
  {
    method: "post",
    path: "/api/documents",
    tag: "ingestion",
    summary: "Index a single document now",
    body: documents.DocumentCreate,
    response: documents.DocumentOut,
    status: 201,
    admin: true,
  },
  {
    method: "get",
    path: "/api/documents",
    tag: "ingestion",
    summary: "List documents, newest first",
    parameters: [
      {
        name: "limit",
        in: "query",
        schema: { type: "integer", minimum: 1, maximum: 5000, default: 100 },
      },
    ],
    response: documents.DocumentList,
  },
  {
    method: "post",
    path: "/api/ingestions",
    tag: "ingestion",
    summary: "Queue a document for the worker",
    body: documents.DocumentCreate,
    response: documents.IngestionJob,
    status: 202,
    admin: true,
  },
  {
    method: "get",
    path: "/api/ingestions/{job_id}",
    tag: "ingestion",
    summary: "Status of a queued document",
    parameters: [uuidInPath("job_id")],
    response: documents.IngestionJob,
  },
  {
    method: "post",
    path: "/api/search",
    tag: "retrieval",
    summary: "Search only, no LLM",
    body: search.SearchRequest,
    response: search.SearchResponse,
  },
  {
    method: "post",
    path: "/api/chat",
    tag: "agent",
    summary: "Answer a question with citations",
    body: agent.ChatRequest,
    response: agent.ChatResponse,
  },
  {
    method: "post",
    path: "/api/incidents/analyze",
    tag: "agent",
    summary: "Analyze an incident",
    body: agent.IncidentAnalyzeRequest,
    response: agent.IncidentAnalysis,
  },
  {
    method: "post",
    path: "/api/evaluations/run",
    tag: "evaluation",
    summary: "Run the benchmark (the full agent run needs the admin token)",
    body: evaluation.EvaluationRunRequest,
    response: evaluation.EvaluationRunResponse,
    admin: true,
  },
  {
    method: "get",
    path: "/api/evaluations/{run_id}",
    tag: "evaluation",
    summary: "A stored benchmark run",
    parameters: [uuidInPath("run_id")],
    response: evaluation.EvaluationRunResponse,
  },
];

const jsonContent = (schema: z.ZodType, io: "input" | "output") => {
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema, { io });
  return { "application/json": { schema: jsonSchema } };
};

export function openApiDocument() {
  const paths: Record<string, Record<string, object>> = {};
  for (const endpoint of ENDPOINTS) {
    const operations = paths[endpoint.path] ?? {};
    paths[endpoint.path] = operations;
    operations[endpoint.method] = {
      tags: [endpoint.tag],
      summary: endpoint.summary,
      parameters: endpoint.parameters ?? [],
      ...(endpoint.admin ? { security: [{ adminToken: [] }] } : {}),
      ...(endpoint.body
        ? { requestBody: { required: true, content: jsonContent(endpoint.body, "input") } }
        : {}),
      responses: {
        [endpoint.status ?? 200]: {
          description: "Success",
          content: jsonContent(endpoint.response, "output"),
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "DevMind API", version: "1.0.0" },
    paths,
    components: {
      securitySchemes: { adminToken: { type: "apiKey", in: "header", name: "X-Admin-Token" } },
    },
  };
}
