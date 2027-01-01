/**
 * Application settings, read from environment variables (and backend-node/.env for local runs).
 *
 * Credentials have no defaults in code: DATABASE_URL and LLM_API_KEY must be provided by the
 * environment. They are wrapped in Secret, so they never show up in logs or error messages;
 * call .reveal() where they are actually used.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { inspect } from "node:util";
import { z } from "zod";

export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return "**********";
  }

  toJSON(): string {
    return this.toString();
  }

  [inspect.custom](): string {
    return this.toString();
  }
}

const secret = () => z.string().transform((value) => new Secret(value));

const Environment = z.object({
  APP_ENV: z.string().default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().default(8000),

  // ---- Infrastructure ----
  // The Python backend writes postgresql+asyncpg://...; drop the driver so one .env fits both.
  DATABASE_URL: z
    .string()
    .transform((url) => new Secret(url.replace(/^postgres(ql)?\+\w+:/, "postgresql:"))),
  REDIS_URL: z.string().default("redis://localhost:6379/0"),
  // Only needed when the UI runs on another origin; empty = same origin (production).
  API_CORS_ORIGINS: z.string().default(""),
  // X-Admin-Token required to add documents or run the full agent benchmark.
  // Empty = open, for local development only; production must set it.
  ADMIN_TOKEN: secret().prefault(""),
  // The built frontend, served at / when present.
  STATIC_DIR: z.string().default("static"),

  // ---- Chat model: any OpenAI-compatible API (Ollama locally, OpenAI in production) ----
  LLM_BASE_URL: z.string().default("http://localhost:11434/v1"),
  LLM_API_KEY: secret(),
  LLM_MODEL: z.string().default("llama3.2"),
  MAX_COMPLETION_TOKENS: z.coerce.number().int().default(600), // per-answer cost cap
  LLM_TIMEOUT_SECONDS: z.coerce.number().default(30),
  // Global cap on LLM calls per clock hour, across all visitors (0 = no cap).
  LLM_CALLS_PER_HOUR: z.coerce.number().int().default(20),

  // ---- Embeddings: "local" (ONNX model, free, CPU) or "openai" (uses the LLM_* client) ----
  EMBEDDING_PROVIDER: z.enum(["local", "openai"]).default("local"),
  LOCAL_EMBEDDING_MODEL: z.string().default("BAAI/bge-small-en-v1.5"),
  OPENAI_EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  // The pgvector column is created with this size. Changing it requires re-indexing.
  EMBEDDING_DIMENSION: z.coerce.number().int().positive().default(384),
  // Local model only: CPU threads and texts per forward pass; they bound CPU and memory use.
  EMBEDDING_THREADS: z.coerce.number().int().positive().default(2),
  EMBEDDING_BATCH_SIZE: z.coerce.number().int().positive().default(16),

  // ---- Chunking (characters) ----
  CHUNK_SIZE: z.coerce.number().int().default(1000),
  CHUNK_OVERLAP: z.coerce.number().int().default(150),

  // ---- Retrieval ----
  // Below this best cosine similarity the agent refuses instead of calling the LLM.
  // Calibrated for bge-small on the eval set; re-tune when the embedding model changes.
  MIN_SCORE: z.coerce.number().default(0.6),
});

export function parseSettings(env: NodeJS.ProcessEnv) {
  // "KEY=" in a .env file means "not set". Without this, Number("") would silently become 0.
  const values = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const result = Environment.safeParse(values);
  if (!result.success) {
    // Name the variables but never print their values: they may be credentials.
    const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid configuration: ${problems.join("; ")}`);
  }
  const e = result.data;
  return {
    appEnv: e.APP_ENV,
    host: e.HOST,
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    corsOrigins: e.API_CORS_ORIGINS.split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    adminToken: e.ADMIN_TOKEN,
    staticDir: e.STATIC_DIR,
    llmBaseUrl: e.LLM_BASE_URL,
    llmApiKey: e.LLM_API_KEY,
    llmModel: e.LLM_MODEL,
    maxCompletionTokens: e.MAX_COMPLETION_TOKENS,
    llmTimeoutSeconds: e.LLM_TIMEOUT_SECONDS,
    llmCallsPerHour: e.LLM_CALLS_PER_HOUR,
    embeddingProvider: e.EMBEDDING_PROVIDER,
    localEmbeddingModel: e.LOCAL_EMBEDDING_MODEL,
    openaiEmbeddingModel: e.OPENAI_EMBEDDING_MODEL,
    embeddingDimension: e.EMBEDDING_DIMENSION,
    embeddingThreads: e.EMBEDDING_THREADS,
    embeddingBatchSize: e.EMBEDDING_BATCH_SIZE,
    chunkSize: e.CHUNK_SIZE,
    chunkOverlap: e.CHUNK_OVERLAP,
    minScore: e.MIN_SCORE,
  };
}

export type Settings = ReturnType<typeof parseSettings>;

let cached: Settings | undefined;

/** Parsed once, on first use, so importing a module never requires a full environment. */
export function getSettings(): Settings {
  if (!cached) {
    const file = join(BACKEND_DIR, ".env");
    if (existsSync(file)) process.loadEnvFile(file); // real env vars win over the file
    cached = parseSettings(process.env);
  }
  return cached;
}

/** The nearest folder above this file that contains `path`. */
function findAbove(path: string): string {
  for (let dir = import.meta.dirname; ; dir = dirname(dir)) {
    if (existsSync(join(dir, path))) return dir;
    if (dir === dirname(dir)) throw new Error(`${path} not found above the backend`);
  }
}

// backend-node/, or /app in the container. Not the current folder: an MCP client starts the
// server from whatever project is open, and that project's .env is not ours.
const BACKEND_DIR = findAbove("package.json");
/** data/corpus and data/evaluation, shared with backend-python (repo root, or /app). */
export const DATA_DIR = join(findAbove(join("data", "evaluation")), "data");
/** Reports measured with this backend; data/evaluation/*.json are the Python backend's. */
export const REPORT_DIR = join(DATA_DIR, "evaluation", "node");
