/** Workspace statistics for the dashboard: what is indexed, ingestion state, benchmark. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getSettings, REPORT_DIR } from "../core/config.ts";
import { query } from "../db/pool.ts";
import type { StatsResponse } from "../schemas/system.ts";
import { queueStats } from "./ingestion/queue.ts";
import { providerInfo } from "./llm.ts";
import { usage } from "./llm-quota.ts";
import type { Redis } from "./redis.ts";

type Totals = {
  documents: number;
  characters: number;
  last_indexed_at: Date | null;
  chunks: number;
};

export async function workspaceStats(redis: Redis): Promise<StatsResponse> {
  const [totals, byType, services, redisStats, benchmark] = await Promise.all([
    query<Totals>(
      `SELECT count(*)::int AS documents,
              coalesce(sum(content_length), 0)::float8 AS characters,
              max(created_at) AS last_indexed_at,
              (SELECT count(*)::int FROM chunks) AS chunks
       FROM documents`,
    ),
    query<{ source_type: string; count: number }>(
      "SELECT source_type, count(*)::int AS count FROM documents GROUP BY source_type",
    ),
    query<{ name: string; documents: number }>(
      `SELECT metadata->>'service' AS name, count(*)::int AS documents
       FROM documents WHERE metadata->>'service' IS NOT NULL
       GROUP BY 1 ORDER BY 2 DESC`,
    ),
    // The dashboard should still load if Redis is down.
    Promise.all([queueStats(redis), usage(redis)]).catch(() => null),
    readBenchmark(),
  ]);
  const total = totals[0];
  return {
    documents: total?.documents ?? 0,
    chunks: total?.chunks ?? 0,
    characters: total?.characters ?? 0,
    last_indexed_at: total?.last_indexed_at?.toISOString() ?? null,
    by_source_type: Object.fromEntries(byType.map((row) => [row.source_type, row.count])),
    services,
    ingestion: redisStats?.[0] ?? { pending: null, jobs_by_status: {} },
    providers: providerInfo(),
    min_score: getSettings().minScore,
    llm_quota: redisStats?.[1] ?? null,
    benchmark,
  };
}

type Report = Record<string, Record<string, unknown> | undefined>;

/** Latest measured results from scripts/evaluate.ts, if they have been generated. */
async function readBenchmark(): Promise<Record<string, unknown> | null> {
  const [retrieval, agent] = await Promise.all([
    readReport("retrieval-report.json"),
    readReport("agent-report.json"),
  ]);
  if (!retrieval && !agent) return null;
  const result: Record<string, unknown> = {};
  if (retrieval) {
    result.retrieval = Object.fromEntries(
      ["vector", "keyword", "hybrid"]
        .filter((mode) => retrieval[mode])
        .map((mode) => [mode, pick(retrieval[mode], ["recall_at_k", "hit_rate_at_k", "mrr"])]),
    );
    result.cases = retrieval.cases;
  }
  if (agent) {
    result.agent = {
      model: agent.providers?.llm_model ?? null,
      ...pick(agent.agent, [
        "answer_correctness",
        "citation_accuracy",
        "correct_refusal_rate",
        "false_refusal_rate",
        "latency_ms_p50",
        "avg_prompt_tokens",
        "avg_completion_tokens",
      ]),
    };
  }
  return result;
}

function pick(source: Record<string, unknown> | undefined, keys: string[]) {
  return Object.fromEntries(keys.map((key) => [key, source?.[key] ?? null]));
}

async function readReport(name: string): Promise<Report | null> {
  try {
    return JSON.parse(await readFile(join(REPORT_DIR, name), "utf8")) as Report;
  } catch {
    return null; // not generated yet, or unreadable
  }
}
