/**
 * Async ingestion: the API pushes a job id onto a Redis list; worker.ts pops and indexes it.
 * The keys and the job format match backend-python, so either worker can process either API's jobs.
 */
import { randomUUID } from "node:crypto";
import { type DocumentCreate, IngestionJob } from "../../schemas/documents.ts";
import type { Redis } from "../redis.ts";

export const QUEUE = "devmind:ingestion";
const JOB_PREFIX = "devmind:job:";
const JOB_TTL_SECONDS = 24 * 3600;

export type JobRecord = IngestionJob & { payload?: unknown };

const key = (jobId: string) => `${JOB_PREFIX}${jobId}`;

export async function enqueue(redis: Redis, payload: DocumentCreate): Promise<IngestionJob> {
  const job: IngestionJob = {
    id: randomUUID(),
    status: "queued",
    attempts: 0,
    document_id: null,
    error: null,
  };
  await saveJob(redis, { ...job, payload });
  await redis.rPush(QUEUE, job.id);
  return job;
}

export async function loadJob(redis: Redis, jobId: string): Promise<JobRecord | null> {
  const raw = await redis.get(key(jobId));
  return raw ? (JSON.parse(raw) as JobRecord) : null;
}

export async function saveJob(redis: Redis, job: JobRecord): Promise<void> {
  await redis.set(key(job.id), JSON.stringify(job), {
    expiration: { type: "EX", value: JOB_TTL_SECONDS },
  });
}

/** The public view of a job: parsing drops the payload. */
export async function getJob(redis: Redis, jobId: string): Promise<IngestionJob | null> {
  const record = await loadJob(redis, jobId);
  return record && IngestionJob.parse(record);
}

/** Jobs waiting in the queue, plus job counts by status (jobs expire after 24 h). */
export async function queueStats(redis: Redis) {
  const byStatus: Record<string, number> = {};
  // SCAN walks the keys in small steps; KEYS would block Redis for everyone.
  for await (const keys of redis.scanIterator({ MATCH: `${JOB_PREFIX}*`, COUNT: 500 })) {
    if (keys.length === 0) continue;
    for (const raw of await redis.mGet(keys)) {
      if (!raw) continue; // expired between SCAN and MGET
      const { status } = JSON.parse(raw) as JobRecord;
      byStatus[status] = (byStatus[status] ?? 0) + 1;
    }
  }
  return { pending: await redis.lLen(QUEUE), jobs_by_status: byStatus };
}
