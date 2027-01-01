import { pino } from "pino";

// stderr, not stdout: the MCP server speaks JSON-RPC over stdout and the scripts print results.
export const logger = pino({ level: process.env.LOG_LEVEL ?? "info" }, pino.destination(2));
