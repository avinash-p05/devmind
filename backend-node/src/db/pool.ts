/** The Postgres connection pool. Each query borrows a connection and returns it. */
import pg from "pg";
import { getSettings } from "../core/config.ts";
import { logger } from "../core/logger.ts";

let pool: pg.Pool | undefined;

export function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: getSettings().databaseUrl.reveal(),
      max: 10,
      // Fail instead of waiting forever when Postgres is unreachable or every connection is busy.
      connectionTimeoutMillis: 30_000,
    });
    // An idle connection can drop (e.g. Postgres restarts). The pool replaces it, but without
    // this listener Node would treat the event as an uncaught error and exit.
    pool.on("error", (error) => logger.warn({ err: error }, "idle Postgres connection lost"));
  }
  return pool;
}

/** Always pass values through $1, $2...: they are sent separately from the SQL text. */
export async function query<Row extends pg.QueryResultRow>(
  sql: string,
  values: unknown[] = [],
): Promise<Row[]> {
  return (await getPool().query<Row>(sql, values)).rows;
}

/** Run `work` on one connection: commit if it succeeds, roll back if it throws. */
export async function transaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch((rollbackError: Error) => {
      broken = rollbackError; // the connection is unusable: drop it instead of reusing it
    });
    throw error;
  } finally {
    client.release(broken);
  }
}

export async function closePool(): Promise<void> {
  await pool?.end();
  pool = undefined;
}
