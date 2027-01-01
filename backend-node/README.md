# DevMind backend in Node.js + TypeScript

The same API as [backend-python](../backend-python), rewritten in TypeScript. Both serve the same
[frontend](../frontend), use the same Postgres tables, Redis keys, settings and
[data](../data), so you can stop one and start the other on the same database.

**Stack:** Node.js 22, TypeScript, Express 5, zod, `pg` (plain SQL) + pgvector, Redis, LangGraph.js,
OpenAI SDK, transformers.js (local embeddings), Vitest, Biome.

## Run it

Needs Postgres with pgvector, Redis, and an LLM (Ollama locally).

```bash
cd backend-node
npm install
cp .env.example .env               # set DATABASE_URL
npm run ingest -- ../data/corpus   # index the documents (the first run downloads a 66 MB model)
npm run dev                        # API on http://localhost:8000, docs at /api/docs
npm run dev:worker                 # second terminal: ingestion worker
cd ../frontend && npm install && npm run dev   # third terminal: UI on http://localhost:5173
```

Node runs the `.ts` files directly in development (it strips the types); `npm run build` compiles
them to `dist/` for production. With Docker, from `deploy/`:
`docker compose up -d --build` (this is also what production runs).

| Command                                | What it does                                                  |
| -------------------------------------- | ------------------------------------------------------------- |
| `npm test`                             | Unit and API tests; nothing to install or start               |
| `npm run typecheck` / `npm run lint`   | TypeScript / Biome                                            |
| `npm run evaluate -- --retrieval-only` | Retrieval benchmark, no LLM; without the flag, the full agent |
| `npm run mcp`                          | MCP server over stdio                                         |

Tests in `tests/integration` also need `TEST_DATABASE_URL` and `TEST_REDIS_URL`, and are skipped
without them. They empty Redis database 15, so point them at throwaway containers.

## MCP server

`src/mcp-server.ts` gives Claude Code, Cursor or any MCP client the agent's four search tools. It
reads `backend-node/.env` and needs Postgres running with documents indexed.

```bash
claude mcp add devmind -- node /path/to/DevMind/backend-node/src/mcp-server.ts
```

## Where things are

| Python                    | Node.js                     |                                                 |
| ------------------------- | --------------------------- | ----------------------------------------------- |
| `app/main.py`             | `src/app.ts`, `src/main.ts` | building the app / starting it                  |
| `app/api/routes/`         | `src/api/routes/`           | one module per area, each route calls a service |
| `app/schemas/` (Pydantic) | `src/schemas/` (zod)        | validation; types are inferred from the schemas |
| `app/core/`               | `src/core/`                 | settings, admin token, logger                   |
| `app/db/` (SQLAlchemy)    | `src/db/` (SQL)             | tables and queries                              |
| `app/services/`           | `src/services/`             | agent, retrieval, ingestion, evaluation, LLM    |
| `app/worker.py`           | `src/worker.ts`             | Redis queue worker                              |
| `app/mcp_server.py`       | `src/mcp-server.ts`         | MCP server                                      |

`scripts/generate_corpus.py` stays in Python only: both backends must be measured on the same
generated documents.

## What is different from Python, and why

- **CPU work goes to a worker thread** (`services/embedding/`). Node runs all JavaScript on one
  thread, so running the embedding model there would block every other request. Python uses
  `asyncio.to_thread` for this. The LLM call needs no thread here: the SDK is already
  asynchronous, while the Python code uses the synchronous one.
- **The agent's tools run in parallel** (`Promise.all`). Each query takes its own connection from
  the pool. In Python the tools share one SQLAlchemy session, which allows one operation at a time.
- **Plain SQL instead of an ORM.** The important queries use pgvector and full-text operators, so
  they are SQL either way. Values are always passed as `$1` parameters, never put in the text.
- **Dependencies are function arguments** (`createApp(redis)`, `createAgent({ tools, chat })`), so
  tests pass fakes. FastAPI does this with `Depends`, and the Python tests with monkeypatching.
- **Types disappear at runtime**, so everything from outside (requests, environment variables,
  queue jobs) is checked with zod before use.
- **Graceful shutdown is written by hand** (`main.ts`): on SIGTERM, stop accepting requests, finish
  the running ones, then close the pool. Uvicorn does this for FastAPI.
- **Same vectors.** The model file is the one Python's `fastembed` uses, so one index and one
  `MIN_SCORE` work for both. transformers.js drops the closing `[SEP]` token when it truncates a
  long text; `model-worker.ts` puts it back.

## Results

Same 60 questions and 1,050 documents as the [main README](../README.md#retrieval-results), run
with this backend. Reports: `data/evaluation/node/`.

|                          | Recall@5  | Hit@5     | MRR       |
| ------------------------ | --------- | --------- | --------- |
| Vector only              | 0.904     | 0.963     | 0.894     |
| Keyword only             | 0.691     | 0.759     | 0.688     |
| **Hybrid: RRF + rerank** | **0.963** | **1.000** | **0.966** |

Full agent with llama3.2 (3B): answer correctness 0.926, citation accuracy 0.926, 6 of 6
unanswerable questions refused, no answerable question refused.

The Python backend, run on the same day on its own index of the same files, gave exactly the same
retrieval numbers. The main README's differ slightly because they come from an earlier index. Don't
compare the latencies in the two reports: they were measured on different days, and most of the
time is spent in Postgres.
