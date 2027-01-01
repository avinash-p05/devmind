import type { Request, RequestHandler } from "express";
import { isAdmin } from "../core/security.ts";
import { HttpError } from "./errors.ts";

export function ensureAdmin(req: Request): void {
  if (!isAdmin(req.get("X-Admin-Token"))) {
    throw new HttpError(403, "This action needs the admin token");
  }
}

/** Middleware form, for routes that always need the token. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  ensureAdmin(req);
  next();
};
