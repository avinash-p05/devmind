/** Retrieval tools the agent can call. Each is the hybrid retriever scoped to a source type. */
import { type Retrieval, search } from "../retrieval/hybrid.ts";

export type Tool = (query: string, topK: number) => Promise<Retrieval>;
export type ToolName = "search_knowledge_base" | "search_code" | "search_logs" | "search_incidents";
export type Tools = Record<ToolName, Tool>;
export type Route = "code" | "logs" | "incident" | "docs";

export const TOOLS: Tools = {
  /** Everything that was indexed. */
  search_knowledge_base: (query, topK) => search(query, topK),
  /** Source files and configuration only: "where is X implemented / configured?". */
  search_code: (query, topK) => search(query, topK, "hybrid", ["code", "config"]),
  search_logs: (query, topK) => search(query, topK, "hybrid", ["log"]),
  /** Incident reports and postmortems. */
  search_incidents: (query, topK) => search(query, topK, "hybrid", ["incident"]),
};

// Which tools each route calls. The general search (last) provides the ranking; the specialised
// tool (first) guarantees its source type is represented - see mergeWithCoverage in graph.ts.
export const ROUTE_TOOLS: Record<Route, ToolName[]> = {
  code: ["search_code", "search_knowledge_base"],
  logs: ["search_logs", "search_knowledge_base"],
  incident: ["search_incidents", "search_knowledge_base"],
  docs: ["search_knowledge_base"],
};
