import { expect, it } from "vitest";
import { runAgent } from "../src/services/agent/graph.ts";
import { acquire, LlmQuotaExceeded, usage } from "../src/services/llm-quota.ts";
import { FakeQuotaStore, fakeAgent, withSettings } from "./helpers.ts";

const QUESTION = "how is the pool sized?";

it("allows calls up to the limit, then refuses", async () => {
  withSettings({ llmCallsPerHour: 3 });
  const quota = new FakeQuotaStore();
  for (let i = 0; i < 3; i++) await acquire(quota);
  const error = await acquire(quota).catch((e) => e);
  expect(error).toBeInstanceOf(LlmQuotaExceeded);
  expect(error.retryAfter).toBeGreaterThan(0);
  expect(error.retryAfter).toBeLessThanOrEqual(3600);
  expect([...quota.ttls.values()]).toEqual([3600]); // the counter expires with its hour
  expect(await usage(quota)).toMatchObject({ used: 3, limit: 3 });
});

it("has no cap at zero", async () => {
  withSettings({ llmCallsPerHour: 0 });
  const quota = new FakeQuotaStore();
  for (let i = 0; i < 50; i++) await acquire(quota);
  expect(quota.values.size).toBe(0);
});

it("stops before the LLM is called when the budget is used up", async () => {
  withSettings({ llmCallsPerHour: 1 });
  const quota = new FakeQuotaStore();
  await acquire(quota); // someone else used this hour's only call
  const { agent, calls } = fakeAgent(["never used"]);
  await expect(runAgent(QUESTION, { quota }, agent)).rejects.toBeInstanceOf(LlmQuotaExceeded);
  expect(calls).toHaveLength(0);
});

it("keeps the first answer when there is no budget for the correction", async () => {
  withSettings({ llmCallsPerHour: 1 });
  const { agent, calls } = fakeAgent(["The pool size is 20 [7]."]);
  const state = await runAgent(QUESTION, { quota: new FakeQuotaStore() }, agent);
  expect(calls).toHaveLength(1);
  expect(state).toMatchObject({ answer: "The pool size is 20 [7].", citationsValid: false });
});

it("does not cap runs without a quota store (benchmark, scripts)", async () => {
  withSettings({ llmCallsPerHour: 1 });
  const { agent, calls } = fakeAgent(["The pool size is 20 [1].", "The pool size is 20 [1]."]);
  await runAgent(QUESTION, {}, agent);
  await runAgent(QUESTION, {}, agent);
  expect(calls).toHaveLength(2);
});
