import { randomUUID } from "node:crypto";
import { onTestFinished } from "vitest";
import { getSettings, type Settings } from "../src/core/config.ts";
import { createAgent } from "../src/services/agent/graph.ts";
import type { Tool, Tools } from "../src/services/agent/tools.ts";
import type { ChatMessage } from "../src/services/llm.ts";
import type { QuotaStore } from "../src/services/llm-quota.ts";
import type { Hit } from "../src/services/retrieval/hybrid.ts";

export function makeHit(path: string, sourceType = "config"): Hit {
  return {
    chunkId: randomUUID(),
    path,
    sourceType,
    content: "pool_size: 20",
    metadata: {},
    score: 1,
    similarity: 0.8,
    method: "hybrid",
  };
}

/** Change settings for the current test only. */
export function withSettings(overrides: Partial<Settings>): void {
  const settings = getSettings();
  const original = { ...settings };
  Object.assign(settings, overrides);
  onTestFinished(() => {
    Object.assign(settings, original);
  });
}

export const sameTool = (tool: Tool): Tools => ({
  search_knowledge_base: tool,
  search_code: tool,
  search_logs: tool,
  search_incidents: tool,
});

/** The real agent graph with fake tools (two hits each) and a model that replies in order. */
export function fakeAgent(answers: string[] = [], similarity = 0.8) {
  const hits = [makeHit("config/payment-service.yaml"), makeHit("docs/database.md")];
  const calls: ChatMessage[][] = [];
  const agent = createAgent({
    tools: sameTool(async () => ({ hits, topSimilarity: similarity })),
    chat: async (messages) => {
      calls.push(messages);
      const text = answers.shift();
      if (text === undefined) throw new Error("the model was called more often than expected");
      return { text, promptTokens: 100, completionTokens: 20 };
    },
  });
  return { agent, calls };
}

/** A minimal in-memory stand-in for the Redis commands the quota uses. */
export class FakeQuotaStore implements QuotaStore {
  values = new Map<string, number>();
  ttls = new Map<string, number>();

  async incr(key: string) {
    const value = (this.values.get(key) ?? 0) + 1;
    this.values.set(key, value);
    return value;
  }

  async expire(key: string, seconds: number, _mode: "NX") {
    if (!this.ttls.has(key)) this.ttls.set(key, seconds);
  }

  async get(key: string) {
    return this.values.get(key)?.toString() ?? null;
  }
}
