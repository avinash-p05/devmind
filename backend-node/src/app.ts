/** The Express application: wiring only. Endpoints live in api/routes, logic in services. */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import cors from "cors";
import express, { type RequestHandler } from "express";
import swaggerUi from "swagger-ui-express";
import { errorHandler, notFound } from "./api/errors.ts";
import { openApiDocument } from "./api/openapi.ts";
import { apiRouter } from "./api/router.ts";
import { getSettings } from "./core/config.ts";
import { logger } from "./core/logger.ts";
import type { Redis } from "./services/redis.ts";

const requestLog: RequestHandler = (req, res, next) => {
  const started = performance.now();
  const { method, path } = req; // no query string or headers: they can hold private data
  res.on("finish", () => {
    logger.info(`${method} ${path} ${res.statusCode} ${Math.round(performance.now() - started)}ms`);
  });
  next();
};

/** Middleware runs in the order it is added here; the error handler has to be last. */
export function createApp(redis: Redis) {
  const { corsOrigins, staticDir } = getSettings();
  const app = express();
  app.disable("x-powered-by");
  app.use(requestLog);
  if (corsOrigins.length > 0) app.use(cors({ origin: corsOrigins })); // UI on another origin
  app.use(express.json({ limit: "20mb" })); // the default, 100 kB, is too small for documents

  const openApi = openApiDocument();
  app.get("/api/openapi.json", (_req, res) => {
    res.json(openApi);
  });
  app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApi));
  app.use("/api", apiRouter(redis));

  // The built frontend (the Dockerfile copies it to ./static). Added last so /api/* wins.
  // No Cache-Control from here: the edge proxy sets it, and two different values would conflict.
  if (existsSync(staticDir)) app.use(express.static(resolve(staticDir), { cacheControl: false }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
