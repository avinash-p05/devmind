/**
 * Index a directory (repository or document folder) and print ingestion stats.
 *
 *     npm run ingest -- ../data/corpus
 */
import { parseArgs } from "node:util";
import { closePool } from "../src/db/pool.ts";
import { initDb } from "../src/db/schema.ts";
import { parseDirectory } from "../src/services/ingestion/parsers.ts";
import { indexSources } from "../src/services/ingestion/pipeline.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "batch-size": { type: "string", default: "64" } },
});
const [path] = positionals;
const batchSize = Number(values["batch-size"]);
if (!path || !Number.isInteger(batchSize) || batchSize < 1) {
  console.error("usage: npm run ingest -- <directory> [--batch-size 64]");
  process.exit(2);
}

await initDb();
const stats = await indexSources(await parseDirectory(path), batchSize);
console.log(JSON.stringify(stats, null, 2));
await closePool();
if (stats.failed > 0) process.exitCode = 1;
