import { query } from "./pool.ts";

export type EvaluationRunRow = {
  id: string;
  dataset: string;
  mode: string;
  summary: Record<string, unknown>;
  results: Record<string, unknown>[];
  created_at: Date;
};

export async function saveEvaluationRun(run: EvaluationRunRow): Promise<void> {
  await query(
    `INSERT INTO evaluation_runs (id, dataset, mode, summary, results, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    // Stringified here: pg would turn a JS array into a Postgres array, not into jsonb.
    [
      run.id,
      run.dataset,
      run.mode,
      JSON.stringify(run.summary),
      JSON.stringify(run.results),
      run.created_at,
    ],
  );
}

export async function getEvaluationRun(id: string): Promise<EvaluationRunRow | undefined> {
  return (await query<EvaluationRunRow>("SELECT * FROM evaluation_runs WHERE id = $1", [id]))[0];
}
