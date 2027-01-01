/** Turns errors into JSON responses: {"detail": ...}, the shape the frontend reads. */
import type { ErrorRequestHandler, RequestHandler } from "express";
import { APIError } from "openai";
import type { z } from "zod";
import { logger } from "../core/logger.ts";
import { DatasetNotFound } from "../services/evaluation/runner.ts";
import { LlmQuotaExceeded } from "../services/llm-quota.ts";

export class HttpError extends Error {
  readonly status: number;
  readonly detail: unknown;

  constructor(status: number, detail: unknown) {
    super(typeof detail === "string" ? detail : `HTTP ${status}`);
    this.status = status;
    this.detail = detail;
  }
}

/** Validate request input: returns typed data, or answers 422 listing what is wrong. */
export function parse<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  location: "body" | "query" | "path" = "body",
): z.output<Schema> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new HttpError(
    422,
    result.error.issues.map((issue) => ({
      loc: [location, ...issue.path],
      msg: issue.message,
      type: issue.code,
    })),
  );
}

export const notFound: RequestHandler = () => {
  throw new HttpError(404, "Not Found");
};

// Express recognises an error handler by its four parameters, so _next has to stay.
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ detail: error.detail });
  } else if (error instanceof LlmQuotaExceeded) {
    const minutes = Math.max(1, Math.round(error.retryAfter / 60));
    res
      .status(429)
      .set("Retry-After", String(error.retryAfter))
      .json({
        detail:
          `This demo's limit of ${error.limit} AI answers per hour is used up. ` +
          `Try again in about ${minutes} min. Search still works.`,
      });
  } else if (error instanceof APIError) {
    // The SDK has already retried (maxRetries = 2). Tell the caller it's the model, not us.
    logger.error(`LLM provider error: ${error.message}`);
    res.status(503).json({ detail: "LLM provider unavailable" });
  } else if (error instanceof DatasetNotFound) {
    res.status(404).json({ detail: error.message });
  } else if (error?.expose && error.status >= 400 && error.status < 500) {
    // From express.json(): malformed JSON (400) or a body over the limit (413).
    res.status(error.status).json({ detail: error.message });
  } else {
    logger.error({ err: error }, "unhandled error");
    res.status(500).json({ detail: "Internal Server Error" }); // never leak internals
  }
};
