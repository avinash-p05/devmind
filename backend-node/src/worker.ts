/** Ingestion worker: `npm run dev:worker`. Retries a failing job up to MAX_ATTEMPTS times. */
import { setTimeout as sleep } from "node:timers/promises";
import { logger } from "./core/logger.ts";
import { closePool } from "./db/pool.ts";
import { initDb } from "./db/schema.ts";
import { DocumentCreate } from "./schemas/documents.ts";
import { parseText } from "./services/ingestion/parsers.ts";
import { indexSource } from "./services/ingestion/pipeline.ts";
import { loadJob, QUEUE, saveJob } from "./services/ingestion/queue.ts";
import { createRedis, type Redis } from "./services/redis.ts";

const MAX_ATTEMPTS = 3;

export async function processJob(redis: Redis, jobId: string): Promise<void> {
  const job = await loadJob(redis, jobId);
  if (!job) return; // expired
  job.attempts += 1;
  job.status = "processing";
  await saveJob(redis, job);
  try {
    const { name, content, source_type } = DocumentCreate.parse(job.payload);
    const document = await indexSource(parseText(name, content, source_type));
    await saveJob(redis, { ...job, status: "completed", document_id: document.id, error: null });
  } catch (error) {
    logger.error({ err: error }, `ingestion job ${jobId} failed (attempt ${job.attempts})`);
    const retry = job.attempts < MAX_ATTEMPTS;
    const message = error instanceof Error ? error.message : String(error);
    await saveJob(redis, { ...job, status: retry ? "retrying" : "failed", error: message });
    if (retry) await redis.rPush(QUEUE, jobId);
  }
}

async function main(): Promise<void> {
  let stopping = false;
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      stopping = true; // finish the current job; the wait below ends within 5 seconds
    });
  }
  await initDb();
  const redis = createRedis();
  await redis.connect();
  logger.info("DevMind worker (Node.js) waiting for jobs");
  while (!stopping) {
    try {
      const item = await redis.blPop(QUEUE, 5);
      if (item) await processJob(redis, item.element);
    } catch (error) {
      logger.warn({ err: error }, "queue unavailable, trying again");
      await sleep(1000);
    }
  }
  redis.destroy();
  await closePool();
}

if (import.meta.main) await main();
