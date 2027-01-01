/**
 * Runs the local embedding model in a worker thread.
 *
 * Node executes all JavaScript on one thread, and running the model is pure CPU work: on the
 * main thread it would freeze every other request until it finished. (Network and database
 * calls don't need this: Node already waits for those without blocking.)
 */
import { extname } from "node:path";
import { Worker } from "node:worker_threads";
import { getSettings } from "../../core/config.ts";
import type { EmbedReply, EmbedRequest, ModelOptions } from "./model-worker.ts";

type Pending = { resolve: (vectors: number[][]) => void; reject: (error: Error) => void };

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, Pending>();

export function embedLocally(texts: string[]): Promise<number[][]> {
  worker ??= startWorker();
  const thread = worker;
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    thread.ref(); // keep the process alive while a request is running
    thread.postMessage({ id, texts } satisfies EmbedRequest);
  });
}

function startWorker(): Worker {
  const settings = getSettings();
  const options: ModelOptions = {
    model: settings.localEmbeddingModel,
    threads: settings.embeddingThreads,
    batchSize: settings.embeddingBatchSize,
  };
  // .ts when Node runs the sources, .js after `npm run build`.
  const file = new URL(`./model-worker${extname(import.meta.filename)}`, import.meta.url);
  const thread = new Worker(file, { workerData: options });
  thread.unref(); // an idle worker must not stop the process from exiting

  thread.on("message", (reply: EmbedReply) => {
    const request = pending.get(reply.id);
    pending.delete(reply.id);
    if (pending.size === 0) thread.unref();
    if ("error" in reply) request?.reject(new Error(`embedding failed: ${reply.error}`));
    else request?.resolve(reply.vectors);
  });
  const stopped = (error: Error) => {
    if (worker !== thread) return;
    worker = undefined; // the next call starts a new one
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  thread.on("error", stopped);
  thread.on("exit", (code) => stopped(new Error(`embedding worker exited with code ${code}`)));
  return thread;
}
