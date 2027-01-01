/**
 * Global hourly cap on LLM calls, shared by all visitors: one Redis counter per clock hour.
 *
 * The edge proxy limits each IP; this bounds the total number of paid calls even when many IPs
 * are involved. Only real model calls count: questions the guardrail refuses never reach it.
 */
import { getSettings } from "../core/config.ts";

const KEY_PREFIX = "devmind:llm_calls:"; // shared with backend-python: one budget for both
const WINDOW_SECONDS = 3600;

/** The Redis commands used here; the real client has them, and tests pass a small fake. */
export type QuotaStore = {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number, mode: "NX"): Promise<unknown>;
  get(key: string): Promise<string | null>;
};

export class LlmQuotaExceeded extends Error {
  readonly limit: number;
  readonly retryAfter: number;

  constructor(limit: number, retryAfter: number) {
    super(`hourly LLM call limit of ${limit} reached`);
    this.name = "LlmQuotaExceeded";
    this.limit = limit;
    this.retryAfter = retryAfter;
  }
}

/** Redis key of the current clock hour and the seconds until it ends. */
function currentWindow(): { key: string; resetsIn: number } {
  const now = Math.floor(Date.now() / 1000);
  return {
    key: `${KEY_PREFIX}${Math.floor(now / WINDOW_SECONDS)}`,
    resetsIn: WINDOW_SECONDS - (now % WINDOW_SECONDS),
  };
}

/** Count one LLM call, or throw LlmQuotaExceeded if this hour's budget is used up. */
export async function acquire(store: QuotaStore): Promise<void> {
  const limit = getSettings().llmCallsPerHour;
  if (limit <= 0) return;
  const { key, resetsIn } = currentWindow();
  const used = await store.incr(key); // atomic, so concurrent requests can't overspend
  await store.expire(key, WINDOW_SECONDS, "NX");
  if (used > limit) throw new LlmQuotaExceeded(limit, resetsIn);
}

export async function usage(store: QuotaStore) {
  const limit = getSettings().llmCallsPerHour;
  const { key, resetsIn } = currentWindow();
  const used = Number((await store.get(key)) ?? 0);
  return { limit, used: limit > 0 ? Math.min(used, limit) : used, resets_in_seconds: resetsIn };
}
