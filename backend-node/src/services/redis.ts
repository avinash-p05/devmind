/** Redis connections: the ingestion queue and the hourly LLM call counter. */
import { createClient } from "redis";
import { getSettings } from "../core/config.ts";
import { logger } from "../core/logger.ts";

export function createRedis() {
  const client = createClient({
    url: getSettings().redisUrl,
    // Fail at once while disconnected instead of holding requests until Redis is back.
    disableOfflineQueue: true,
  });
  // The client reconnects by itself; without a listener an "error" event would exit Node.
  client.on("error", (error: Error) => logger.warn(`redis: ${error.message || error.name}`));
  return client;
}

export type Redis = ReturnType<typeof createRedis>;
