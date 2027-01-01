/**
 * The SQL, the queue and the worker against real Postgres (pgvector) and Redis.
 * Skipped unless both TEST_DATABASE_URL and TEST_REDIS_URL are set. The test creates its own
 * database schema and uses Redis database 15, which it empties: never point it at real data.
 */
import type { Express } from "express";
import pg from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.ts";
import { getSettings, Secret } from "../../src/core/config.ts";
import { closePool, query } from "../../src/db/pool.ts";
import { initDb } from "../../src/db/schema.ts";
import * as llm from "../../src/services/llm.ts";
import { createRedis, type Redis } from "../../src/services/redis.ts";
import { processJob } from "../../src/worker.ts";

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;

// A tiny deterministic "model": texts that share words get similar vectors.
vi.mock("../../src/services/llm.ts", { spy: true });
function fakeEmbedding(text: string): number[] {
  const vector = new Array<number>(384).fill(0.001);
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    let hash = 0;
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) % 384;
    vector[hash] = (vector[hash] ?? 0) + 1;
  }
  const length = Math.hypot(...vector);
  return vector.map((value) => value / length);
}

describe.skipIf(!databaseUrl || !redisUrl)("with Postgres and Redis", () => {
  const schema = `devmind_test_${process.pid}`;
  let app: Express;
  let redis: Redis;
  let admin: pg.Client;

  beforeAll(async () => {
    admin = new pg.Client(databaseUrl);
    await admin.connect();
    await admin.query("CREATE EXTENSION IF NOT EXISTS vector");
    await admin.query(`CREATE SCHEMA ${schema}`);
    const url = new URL(databaseUrl as string);
    url.searchParams.set("options", `-c search_path=${schema},public`);
    const testRedis = new URL(redisUrl as string);
    testRedis.pathname = "/15";
    Object.assign(getSettings(), {
      databaseUrl: new Secret(url.href),
      redisUrl: testRedis.href,
    });
    vi.mocked(llm.embed).mockImplementation(async (texts) => texts.map(fakeEmbedding));
    await Promise.all([initDb(), initDb()]); // the API and the worker start together
    redis = createRedis();
    await redis.connect();
    await redis.flushDb();
    app = createApp(redis);
  });

  afterAll(async () => {
    await redis?.flushDb();
    redis?.destroy();
    await closePool();
    await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin?.end();
  });

  const retries = {
    name: "config/retries.yaml",
    content: "retry:\n  max_attempts: 4\n  backoff: exponential",
  };

  it("indexes a document once and finds it by vector, keyword and file name", async () => {
    const created = await request(app).post("/api/documents").send(retries).expect(201);
    expect(created.body).toMatchObject({ path: retries.name, source_type: "config" });
    expect(created.body).not.toHaveProperty("content_hash");
    const again = await request(app).post("/api/documents").send(retries).expect(201);
    expect(again.body.id).toBe(created.body.id);
    await request(app)
      .post("/api/documents")
      .send({ name: "docs/oauth.md", content: "# OAuth\n\nService: auth-service\n\nTokens." })
      .expect(201);

    for (const mode of ["vector", "keyword", "hybrid"]) {
      const { body } = await request(app)
        .post("/api/search")
        .send({ query: "which yaml sets the retry backoff?", mode })
        .expect(200);
      expect(body.results[0]).toMatchObject({ path: retries.name, rank: 1 });
    }
  });

  it("survives quotes, operators and stopword-only queries in keyword search", async () => {
    for (const text of ["it's & | ! (x) :* <->", "the of and", "'; DROP TABLE chunks; --"]) {
      await request(app).post("/api/search").send({ query: text, mode: "keyword" }).expect(200);
    }
    expect(await query("SELECT 1 FROM chunks LIMIT 1")).toHaveLength(1);
  });

  it("queues a document, and the worker indexes it", async () => {
    const queued = await request(app)
      .post("/api/ingestions")
      .send({ name: "logs/api.log", content: "ERROR req-7f3a91 timeout" })
      .expect(202);
    expect(queued.body).toMatchObject({ status: "queued", attempts: 0 });
    const jobId = await redis.lPop("devmind:ingestion");
    expect(jobId).toBe(queued.body.id);
    await processJob(redis, jobId as string);
    const done = await request(app).get(`/api/ingestions/${jobId}`).expect(200);
    expect(done.body).toMatchObject({ status: "completed", attempts: 1, error: null });
    expect(done.body.document_id).toBeTruthy();
    expect(done.body).not.toHaveProperty("payload");
  });

  it("retries a failing job, then marks it failed", async () => {
    vi.mocked(llm.embed).mockRejectedValue(new Error("model down"));
    const { body } = await request(app)
      .post("/api/ingestions")
      .send({ name: "a.md", content: "never indexed" });
    const statuses: string[] = [];
    for (let i = 0; i < 3; i++) {
      await processJob(redis, (await redis.lPop("devmind:ingestion")) as string);
      statuses.push((await request(app).get(`/api/ingestions/${body.id}`)).body.status);
    }
    vi.mocked(llm.embed).mockImplementation(async (texts) => texts.map(fakeEmbedding));
    expect(statuses).toEqual(["retrying", "retrying", "failed"]);
    expect(await redis.lLen("devmind:ingestion")).toBe(0);
  });

  it("reports statistics, lists documents and stores benchmark runs", async () => {
    const stats = await request(app).get("/api/stats").expect(200);
    expect(stats.body).toMatchObject({
      documents: 3,
      by_source_type: { config: 1, document: 1, log: 1 },
      services: [{ name: "auth-service", documents: 1 }],
      ingestion: { pending: 0, jobs_by_status: { completed: 1, failed: 1 } },
    });
    const list = await request(app).get("/api/documents?limit=2").expect(200);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.total).toBe(3);

    const run = await request(app)
      .post("/api/evaluations/run")
      .send({ retrieval_only: true, mode: "keyword" })
      .expect(200);
    expect(run.body.summary.cases).toBe(60);
    const stored = await request(app).get(`/api/evaluations/${run.body.id}`).expect(200);
    expect(stored.body).toEqual(run.body);
    await request(app).get("/api/evaluations/00000000-0000-4000-8000-000000000000").expect(404);
  });
});
