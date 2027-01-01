/** Starts the API server: `npm run dev`, or `npm start` after a build. */
import { createApp } from "./app.ts";
import { getSettings } from "./core/config.ts";
import { logger } from "./core/logger.ts";
import { closePool } from "./db/pool.ts";
import { initDb } from "./db/schema.ts";
import { createRedis } from "./services/redis.ts";

const { host, port } = getSettings();
await initDb();

const redis = createRedis();
// Not awaited: search still works without Redis, and the client keeps trying to connect.
redis.connect().catch((error: Error) => logger.error(`redis: ${error.message}`));

const server = createApp(redis).listen(port, host, (error) => {
  if (error) {
    logger.fatal(`cannot listen on ${host}:${port}: ${error.message}`);
    process.exit(1);
  }
  logger.info(`DevMind API (Node.js) on http://${host}:${port}  docs: /api/docs`);
});

// The edge proxy keeps idle connections for 2 minutes. Node must keep them longer (its default is
// 5 seconds), or it may close one just as the proxy sends a request on it: a 502 for the visitor.
server.keepAliveTimeout = 130_000;

/** `docker stop` sends SIGTERM: finish the running requests, then close the connections. */
function shutdown(signal: string): void {
  logger.info(`${signal}: shutting down`);
  server.close(async () => {
    redis.destroy();
    await closePool();
    process.exit(0);
  });
  // Close each kept-alive connection as soon as its last request is done.
  setInterval(() => server.closeIdleConnections(), 200);
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
