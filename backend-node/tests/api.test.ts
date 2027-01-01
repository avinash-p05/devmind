/** Routing, validation, access control and error mapping of the HTTP API (nothing connects). */
import type { Express } from "express";
import { APIConnectionError } from "openai";
import request from "supertest";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { Secret } from "../src/core/config.ts";
import * as service from "../src/services/agent/service.ts";
import { LlmQuotaExceeded } from "../src/services/llm-quota.ts";
import { createRedis } from "../src/services/redis.ts";
import { withSettings } from "./helpers.ts";

vi.mock("../src/services/agent/service.ts", { spy: true });

let app: Express;
beforeAll(() => {
  app = createApp(createRedis()); // never connected
});
beforeEach(() => {
  vi.mocked(service.ask).mockReset();
});

it("serves the API under /api only", async () => {
  const health = await request(app).get("/api/health").expect(200);
  expect(health.body.status).toBe("ok");
  const missing = await request(app).get("/health").expect(404);
  expect(missing.body).toEqual({ detail: "Not Found" });
});

it("documents every endpoint", async () => {
  const { body } = await request(app).get("/api/openapi.json").expect(200);
  expect(Object.keys(body.paths).sort()).toEqual([
    "/api/chat",
    "/api/documents",
    "/api/evaluations/run",
    "/api/evaluations/{run_id}",
    "/api/health",
    "/api/incidents/analyze",
    "/api/ingestions",
    "/api/ingestions/{job_id}",
    "/api/search",
    "/api/stats",
  ]);
  await request(app).get("/api/docs/").expect(200);
});

it.each([
  ["/api/chat", {}],
  ["/api/chat", { query: "" }],
  ["/api/chat", { query: "x", top_k: 11 }],
  ["/api/search", { query: "x", mode: "magic" }],
  ["/api/incidents/analyze", { query: "x" }],
  ["/api/evaluations/run", { dataset_version: "../secrets", retrieval_only: true }],
  ["/api/documents", { name: "a.md", content: "  \n " }],
])("answers 422 to invalid input: %s %j", async (path, body) => {
  const response = await request(app).post(path).send(body).expect(422);
  expect(response.body.detail[0].loc[0]).toBe("body");
});

it("answers 422 to a malformed id and 400 to malformed JSON", async () => {
  await request(app).get("/api/ingestions/not-a-uuid").expect(422);
  const response = await request(app)
    .post("/api/chat")
    .set("Content-Type", "application/json")
    .send("{oops")
    .expect(400);
  expect(typeof response.body.detail).toBe("string");
});

it("requires the admin token for writes and full benchmark runs", async () => {
  withSettings({ adminToken: new Secret("s3cret") });
  const document = { name: "a.md", content: "text" };
  for (const token of ["", "wrong", "s3cret-and-more"]) {
    await request(app)
      .post("/api/documents")
      .set("X-Admin-Token", token)
      .send(document)
      .expect(403);
  }
  await request(app).post("/api/ingestions").send(document).expect(403);
  await request(app).post("/api/evaluations/run").send({}).expect(403);
  // With the right token the request gets past the guard, to validation.
  await request(app).post("/api/documents").set("X-Admin-Token", "s3cret").send({}).expect(422);
});

it("maps LLM problems to 503 and 429, and hides unexpected errors", async () => {
  const chat = () => request(app).post("/api/chat").send({ query: "why?" });

  vi.mocked(service.ask).mockRejectedValueOnce(new APIConnectionError({ message: "refused" }));
  expect((await chat().expect(503)).body).toEqual({ detail: "LLM provider unavailable" });

  vi.mocked(service.ask).mockRejectedValueOnce(new LlmQuotaExceeded(20, 600));
  const limited = await chat().expect(429);
  expect(limited.headers["retry-after"]).toBe("600");
  expect(limited.body.detail).toContain("about 10 min");

  vi.mocked(service.ask).mockRejectedValueOnce(new Error("password=hunter2"));
  expect((await chat().expect(500)).body).toEqual({ detail: "Internal Server Error" });
});
