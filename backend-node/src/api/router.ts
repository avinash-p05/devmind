/** All HTTP endpoints, mounted under /api. */
import { Router } from "express";
import type { Redis } from "../services/redis.ts";
import { agentRoutes } from "./routes/agent.ts";
import { documentRoutes } from "./routes/documents.ts";
import { evaluationRoutes } from "./routes/evaluations.ts";
import { searchRoutes } from "./routes/search.ts";
import { systemRoutes } from "./routes/system.ts";

export function apiRouter(redis: Redis): Router {
  return Router()
    .use(systemRoutes(redis))
    .use(documentRoutes(redis))
    .use(searchRoutes())
    .use(agentRoutes(redis))
    .use("/evaluations", evaluationRoutes());
}
