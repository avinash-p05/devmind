/**
 * The agent: route -> call retrieval tools -> guardrail -> generate -> validate citations.
 *
 *     route_question
 *           |
 *        retrieve  (general search + the route's specialised tool as a coverage guarantee)
 *           |
 *     enough evidence? --no--> refuse   (no LLM call: nothing to ground an answer in)
 *           | yes
 *        generate  <-----------------+
 *           |                        |
 *    validate_citations --invalid--> + (one bounded correction retry)
 *           | valid
 *          END
 */
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { getSettings } from "../../core/config.ts";
import { type Chat, type ChatMessage, chat } from "../llm.ts";
import { acquire, LlmQuotaExceeded, type QuotaStore } from "../llm-quota.ts";
import type { Hit, Retrieval } from "../retrieval/hybrid.ts";
import {
  answerPrompt,
  citationCorrection,
  formatContext,
  incidentPrompt,
  REFUSAL,
  SYSTEM_PROMPT,
} from "./prompts.ts";
import { ROUTE_TOOLS, type Route, TOOLS, type ToolName, type Tools } from "./tools.ts";

export const MAX_GENERATIONS = 2; // first answer + one correction

const CODE =
  /\b(implemented|implementation|defined|function|class|method|module|code|source file|configured|configuration|config|setting|yaml)\b|\.(py|ts|js|go|java|ya?ml)\b/i;
const LOGS = /\b(log|logs|logged|stack trace|exception|request id|emitted)\b/i;
const INCIDENT =
  /\b(incident|outage|root cause|postmortem|post-mortem|sev-?\d|rollback|rolled back|degradation|degraded|fail(s|ed|ing|ure)?|delay(ed)?|backlog)\b/i;
const CITATION = /\[(\d+)\]/g;
const DONT_KNOW =
  /\b(don't|do not|cannot|can't) (know|find|answer)\b|not in the (context|sources)/i;

/** Set for POST /incidents/analyze; plain questions leave it out. */
export type IncidentContext = { service: string; severity: string };

// A node returns only the fields it changed. A plain field is overwritten; the counters have a
// reducer that adds, so the correction retry's tokens are counted on top of the first answer's.
const add = { reducer: (a: number, b: number) => a + b, default: () => 0 };
const AgentAnnotation = Annotation.Root({
  question: Annotation<string>,
  topK: Annotation<number>,
  incident: Annotation<IncidentContext | undefined>,
  route: Annotation<Route>,
  toolsUsed: Annotation<ToolName[]>,
  hits: Annotation<Hit[]>,
  topSimilarity: Annotation<number>,
  answer: Annotation<string>,
  cited: Annotation<number[]>,
  citationsValid: Annotation<boolean>,
  refused: Annotation<boolean>,
  budgetExhausted: Annotation<boolean>,
  generationAttempts: Annotation<number>(add),
  promptTokens: Annotation<number>(add),
  completionTokens: Annotation<number>(add),
});
export type AgentState = typeof AgentAnnotation.State;
type Update = Partial<AgentState>;

/** Rule-based router: free and deterministic, and good enough for four routes. */
export function routeQuestion(question: string, isIncident = false): Route {
  if (isIncident || INCIDENT.test(question)) return "incident";
  if (LOGS.test(question)) return "logs";
  if (CODE.test(question)) return "code";
  return "docs";
}

/**
 * The general search ranking is the backbone; the specialised tool only guarantees that the
 * source type the question is about appears in the top-k.
 *
 * Fusing the two rankings with RRF was measured to *lower* recall@5 (0.96 -> 0.93): every hit
 * the specialised tool shares with the general search gets double credit, so e.g. "where is
 * incident severity normalized?" filled the top-k with incident reports and pushed out the code
 * file that answers it.
 */
export function mergeWithCoverage(results: Retrieval[], topK: number): Hit[] {
  const general = results.at(-1)?.hits.slice(0, topK) ?? [];
  const specialised = results.length > 1 ? (results[0]?.hits ?? []) : [];
  const [best] = specialised;
  const wantedTypes = new Set(specialised.map((hit) => hit.sourceType));
  if (!best || general.some((hit) => wantedTypes.has(hit.sourceType))) return general;
  return [...general.slice(0, topK - 1), best];
}

/** Every [n] must point at a retrieved source, and there must be at least one. */
export function validateCitations(answer: string, sourceCount: number): Update {
  const cited = [...new Set([...answer.matchAll(CITATION)].map((match) => Number(match[1])))];
  const words = answer.replace(CITATION, "").split(/\s+/).filter(Boolean);
  if (words.length < 3) {
    // e.g. the model replied with just "[1]": a valid citation but no answer.
    return { cited: [], citationsValid: false };
  }
  if (cited.length === 0 && DONT_KNOW.test(answer)) {
    // The model declined because the sources don't answer the question. That is the correct
    // behaviour, not a citation failure, so don't spend a correction retry on it.
    return { cited: [], citationsValid: true, refused: true };
  }
  const existing = cited.filter((n) => n >= 1 && n <= sourceCount);
  return {
    cited: existing,
    citationsValid: cited.length > 0 && existing.length === cited.length,
  };
}

export type AgentDependencies = { tools: Tools; chat: Chat };

/** The tools and the model are parameters, so tests can run the real graph with fakes. */
export function createAgent({ tools, chat }: AgentDependencies) {
  type Config = { configurable?: { quota?: QuotaStore } };

  async function retrieve(state: AgentState): Promise<Update> {
    const toolsUsed = ROUTE_TOOLS[state.route];
    const results = await Promise.all(
      toolsUsed.map((name) => tools[name](state.question, state.topK)),
    );
    return {
      toolsUsed,
      hits: mergeWithCoverage(results, state.topK),
      topSimilarity: Math.max(...results.map((result) => result.topSimilarity)),
    };
  }

  /** Guardrail: weak retrieval means we'd be asking the LLM to guess. Refuse instead. */
  function hasEnoughEvidence(state: AgentState): "generate" | "refuse" {
    const enough = state.hits.length > 0 && state.topSimilarity >= getSettings().minScore;
    return enough ? "generate" : "refuse";
  }

  async function generate(state: AgentState, config: Config): Promise<Update> {
    const isRetry = state.generationAttempts > 0;
    const quota = config.configurable?.quota;
    if (quota) {
      try {
        await acquire(quota);
      } catch (error) {
        // Out of budget for the correction retry: keep the first answer (it stays low
        // confidence) rather than failing the whole request.
        if (isRetry && error instanceof LlmQuotaExceeded) return { budgetExhausted: true };
        throw error;
      }
    }

    const context = formatContext(state.hits);
    const prompt = state.incident
      ? incidentPrompt(context, { ...state.incident, report: state.question })
      : answerPrompt(context, state.question);
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ];
    if (isRetry) {
      // Show the model its bad answer and what was wrong with it.
      messages.push(
        { role: "assistant", content: state.answer },
        { role: "user", content: citationCorrection(state.hits.length) },
      );
    }
    const result = await chat(messages);
    return {
      answer: result.text,
      refused: false,
      generationAttempts: 1,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
    };
  }

  function needsCorrection(state: AgentState): "generate" | typeof END {
    const canRetry = state.generationAttempts < MAX_GENERATIONS && !state.budgetExhausted;
    return !state.citationsValid && canRetry ? "generate" : END;
  }

  return new StateGraph(AgentAnnotation)
    .addNode("route_question", (state) => ({
      route: routeQuestion(state.question, state.incident !== undefined),
    }))
    .addNode("retrieve", retrieve)
    .addNode("refuse", () => ({
      answer: REFUSAL,
      refused: true,
      cited: [],
      citationsValid: true,
    }))
    .addNode("generate", generate)
    .addNode("validate_citations", (state) => validateCitations(state.answer, state.hits.length))
    .addEdge(START, "route_question")
    .addEdge("route_question", "retrieve")
    .addConditionalEdges("retrieve", hasEnoughEvidence, ["refuse", "generate"])
    .addEdge("refuse", END)
    .addEdge("generate", "validate_citations")
    .addConditionalEdges("validate_citations", needsCorrection, ["generate", END])
    .compile();
}

export type Agent = ReturnType<typeof createAgent>;
export const agent: Agent = createAgent({ tools: TOOLS, chat });

export type RunOptions = {
  topK?: number;
  incident?: IncidentContext;
  /** Enables the hourly LLM call cap; API requests always pass it, the benchmark doesn't. */
  quota?: QuotaStore;
};

export async function runAgent(
  question: string,
  { topK = 5, incident, quota }: RunOptions = {},
  graph: Agent = agent,
): Promise<AgentState> {
  return graph.invoke({ question, topK, incident }, { configurable: { quota } });
}
