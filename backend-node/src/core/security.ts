/** Admin token check for actions that write data or spend LLM calls. */
import { createHash, timingSafeEqual } from "node:crypto";
import { getSettings } from "./config.ts";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** True when the token matches ADMIN_TOKEN, or when no ADMIN_TOKEN is set (local dev). */
export function isAdmin(token: string | undefined): boolean {
  const expected = getSettings().adminToken.reveal();
  if (!expected) return true;
  // Constant-time comparison, so response timing doesn't leak how much of the token matched.
  // timingSafeEqual needs equal lengths, which hashing both sides guarantees.
  return timingSafeEqual(digest(token ?? ""), digest(expected));
}
