/**
 * The LangGraph agent: grounded answers and incident analysis.
 * These call the LLM, so they count against the hourly cap (services/llm-quota.ts).
 */
import { Router } from "express";
import { ChatRequest, IncidentAnalyzeRequest } from "../../schemas/agent.ts";
import { analyzeIncident, ask } from "../../services/agent/service.ts";
import type { Redis } from "../../services/redis.ts";
import { parse } from "../errors.ts";

export function agentRoutes(redis: Redis): Router {
  const router = Router();

  router.post("/chat", async (req, res) => {
    const { query, top_k } = parse(ChatRequest, req.body);
    res.json(await ask(query, top_k, redis));
  });

  router.post("/incidents/analyze", async (req, res) => {
    res.json(await analyzeIncident(parse(IncidentAnalyzeRequest, req.body), redis));
  });

  return router;
}
