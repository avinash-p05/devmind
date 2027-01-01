/** Benchmark runs. Retrieval-only runs are public; full agent runs need the admin token. */
import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import {
  type EvaluationRunRow,
  getEvaluationRun,
  saveEvaluationRun,
} from "../../db/evaluation-runs.ts";
import { EvaluationRunRequest, type EvaluationRunResponse } from "../../schemas/evaluation.ts";
import { evaluate, loadDataset } from "../../services/evaluation/runner.ts";
import { ensureAdmin } from "../admin.ts";
import { HttpError, parse } from "../errors.ts";

const toResponse = (run: EvaluationRunRow): EvaluationRunResponse => ({
  id: run.id,
  dataset_version: run.dataset,
  mode: run.mode,
  summary: run.summary,
  results: run.results,
  created_at: run.created_at.toISOString(),
});

export function evaluationRoutes(): Router {
  const router = Router();

  router.post("/run", async (req, res) => {
    const { dataset_version, mode, top_k, retrieval_only } = parse(EvaluationRunRequest, req.body);
    if (!retrieval_only) ensureAdmin(req); // the full agent run makes ~60 LLM calls
    const { summary, results } = await evaluate(await loadDataset(dataset_version), {
      mode,
      topK: top_k,
      retrievalOnly: retrieval_only,
    });
    const run: EvaluationRunRow = {
      id: randomUUID(),
      dataset: dataset_version,
      mode: retrieval_only ? `retrieval:${mode}` : "agent",
      summary,
      results,
      created_at: new Date(),
    };
    await saveEvaluationRun(run);
    res.json(toResponse(run));
  });

  router.get("/:runId", async (req, res) => {
    const run = await getEvaluationRun(parse(z.uuid(), req.params.runId, "path"));
    if (!run) throw new HttpError(404, "evaluation run not found");
    res.json(toResponse(run));
  });

  return router;
}
