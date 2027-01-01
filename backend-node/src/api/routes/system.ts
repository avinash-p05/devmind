/** Service health and workspace statistics. */
import { Router } from "express";
import { getSettings } from "../../core/config.ts";
import type { HealthResponse } from "../../schemas/system.ts";
import { providerInfo } from "../../services/llm.ts";
import type { Redis } from "../../services/redis.ts";
import { workspaceStats } from "../../services/stats.ts";

export function systemRoutes(redis: Redis): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      environment: getSettings().appEnv,
      providers: providerInfo(),
    } satisfies HealthResponse);
  });

  router.get("/stats", async (_req, res) => {
    res.json(await workspaceStats(redis));
  });

  return router;
}
