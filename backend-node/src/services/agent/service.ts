/** Runs the agent and turns its final state into API responses (chat, incident analysis). */
import { posix } from "node:path";
import { getSettings } from "../../core/config.ts";
import type {
  ChatResponse,
  Citation,
  IncidentAnalysis,
  IncidentAnalyzeRequest,
} from "../../schemas/agent.ts";
import type { QuotaStore } from "../llm-quota.ts";
import { type AgentState, runAgent } from "./graph.ts";

function allSources(state: AgentState): Citation[] {
  return state.hits.map((hit, index) => ({
    number: index + 1,
    chunk_id: hit.chunkId,
    document_name: posix.basename(hit.path),
    path: hit.path,
    score: hit.score,
    metadata: hit.metadata,
  }));
}

/** Only the sources the answer cited, in the order it cited them. */
function citedSources(state: AgentState): Citation[] {
  const sources = allSources(state);
  return state.cited.flatMap((number) => sources[number - 1] ?? []);
}

const confidence = (state: AgentState) => (!state.refused && state.citationsValid ? "high" : "low");

export async function ask(
  question: string,
  topK: number,
  quota?: QuotaStore,
): Promise<ChatResponse> {
  const started = performance.now();
  const state = await runAgent(question, { topK, quota });
  return {
    query: question,
    answer: state.answer,
    route: state.route,
    tools_used: state.toolsUsed,
    refused: state.refused,
    confidence: confidence(state),
    evidence_sufficient: !state.refused,
    citations: citedSources(state),
    citation_validation_passed: state.citationsValid,
    top_similarity: state.topSimilarity,
    llm_model: getSettings().llmModel,
    prompt_tokens: state.promptTokens,
    completion_tokens: state.completionTokens,
    total_tokens: state.promptTokens + state.completionTokens,
    latency_ms: Number((performance.now() - started).toFixed(1)),
  };
}

export async function analyzeIncident(
  { query, service, severity, top_k }: IncidentAnalyzeRequest,
  quota?: QuotaStore,
): Promise<IncidentAnalysis> {
  const state = await runAgent(`${service}: ${query}`, {
    topK: top_k,
    incident: { service, severity },
    quota,
  });
  const report = state.refused ? {} : parseReport(state.answer);
  return {
    service,
    severity,
    root_cause_hypothesis: asText(report.root_cause) || state.answer,
    affected_component: asText(report.affected_component) || service,
    recommended_next_steps: asList(report.next_steps),
    unresolved_questions: asList(report.unresolved_questions),
    evidence: citedSources(state),
    retrieved: allSources(state),
    confidence: confidence(state),
    route: state.route,
    total_tokens: state.promptTokens + state.completionTokens,
  };
}

/** Models sometimes wrap JSON in prose or ``` fences; take the outermost object. */
export function parseReport(text: string): Record<string, unknown> {
  const match = text.match(/\{.*\}/s);
  if (!match) return {};
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return {};
  }
}

// The report is model output, so its shape is a request, not a guarantee.
const asText = (value: unknown) => (typeof value === "string" ? value : "");

export function asList(value: unknown): string[] {
  if (typeof value === "string") return value ? [value] : [];
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === "string" ? item : JSON.stringify(item)));
}
