/**
 * Run the evaluation dataset and write a JSON report to data/evaluation/node/.
 *
 *     npm run evaluate -- --retrieval-only   # vector vs keyword vs hybrid, no LLM calls
 *     npm run evaluate                       # full agent: answers, citations, tokens
 */
import { mkdir, open, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { REPORT_DIR } from "../src/core/config.ts";
import { closePool } from "../src/db/pool.ts";
import { initDb } from "../src/db/schema.ts";
import { evaluate, loadDataset } from "../src/services/evaluation/runner.ts";
import { embed, providerInfo } from "../src/services/llm.ts";

const { values: args } = parseArgs({
  options: {
    dataset: { type: "string", default: "v1" },
    "top-k": { type: "string", default: "5" },
    "retrieval-only": { type: "boolean", default: false },
    output: { type: "string" },
  },
});
const topK = Number(args["top-k"]);
const name = args["retrieval-only"] ? "retrieval-report.json" : "agent-report.json";
const output = args.output ?? join(REPORT_DIR, name);

// Before the first LLM call: a full run is too expensive to lose because the file can't be
// written. "a" creates the file but keeps an existing report until there is a new one.
await mkdir(dirname(output), { recursive: true });
await (await open(output, "a")).close();

await initDb();
await embed(["warm up"]); // so loading the model doesn't count as the first question's latency
const cases = await loadDataset(args.dataset);
const report: Record<string, unknown> = { dataset: args.dataset, cases: cases.length, top_k: topK };

if (args["retrieval-only"]) {
  for (const mode of ["vector", "keyword", "hybrid"] as const) {
    const { summary, results } = await evaluate(cases, { mode, topK, retrievalOnly: true });
    report[mode] = summary;
    if (mode === "hybrid") {
      report.misses_hybrid = results
        .filter((row) => row.expected_sources.length > 0 && row.retrieval_recall < 1)
        .map(({ id, question, expected_sources, retrieved_sources }) => ({
          id,
          question,
          expected_sources,
          retrieved_sources,
        }));
    }
  }
} else {
  const { summary, results } = await evaluate(cases, { topK });
  Object.assign(report, { providers: providerInfo(), agent: summary, results });
}

const { results: _, ...printable } = report;
console.log(JSON.stringify(printable, null, 2));
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
await closePool();
