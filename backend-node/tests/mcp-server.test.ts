/** The MCP server, called through a real MCP client connected in-process (no database needed). */
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { expect, it, onTestFinished } from "vitest";
import { createMcpServer } from "../src/mcp-server.ts";
import { TOOLS, type ToolName, type Tools } from "../src/services/agent/tools.ts";
import { makeHit, sameTool } from "./helpers.ts";

const NAMES = Object.keys(TOOLS) as ToolName[];

async function connect(tools: Tools) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await createMcpServer(tools).connect(serverSide);
  await client.connect(clientSide);
  onTestFinished(() => client.close());
  return client;
}

/** Records [tool, query, topK] for every search. */
function recordingTools() {
  const calls: [string, string, number][] = [];
  const tools = Object.fromEntries(
    NAMES.map((name) => [
      name,
      async (query: string, topK: number) => {
        calls.push([name, query, topK]);
        const topSimilarity = query === "off topic" ? 0.3 : 0.8;
        return { hits: [makeHit("config/retries.yaml")], topSimilarity };
      },
    ]),
  ) as Tools;
  return { calls, tools };
}

it("exposes every agent tool as read-only and described", async () => {
  const { tools } = await (await connect(recordingTools().tools)).listTools();
  expect(tools.map((tool) => tool.name).sort()).toEqual([...NAMES].sort());
  for (const tool of tools) {
    expect(tool.annotations?.readOnlyHint).toBe(true);
    expect(tool.description).toBeTruthy();
    expect(tool.inputSchema.required).toEqual(["query"]);
  }
});

it.each(NAMES)("%s runs its own search", async (name) => {
  const { calls, tools } = recordingTools();
  const client = await connect(tools);
  const result = await client.callTool({ name, arguments: { query: "retry backoff", top_k: 3 } });
  expect(result.isError).toBeFalsy();
  expect(calls).toEqual([[name, "retry backoff", 3]]);
  expect(result.structuredContent).toMatchObject({
    likely_relevant: true,
    sources: [{ path: "config/retries.yaml" }],
  });
});

it("flags weak matches", async () => {
  const client = await connect(recordingTools().tools);
  const result = await client.callTool({
    name: "search_knowledge_base",
    arguments: { query: "off topic" },
  });
  expect(result.structuredContent).toMatchObject({ likely_relevant: false });
});

it.each([{ query: "" }, { query: "x", top_k: 21 }, {}])(
  "rejects invalid arguments before searching: %j",
  async (args) => {
    const { calls, tools } = recordingTools();
    const client = await connect(tools);
    const result = await client.callTool({ name: "search_code", arguments: args });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
  },
);

it("explains a database failure without leaking details", async () => {
  const client = await connect(
    sameTool(async () => {
      throw new Error("connect ECONNREFUSED secret-host:5432");
    }),
  );
  const result = await client.callTool({ name: "search_logs", arguments: { query: "timeout" } });
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result.content)).toContain("Postgres");
  expect(JSON.stringify(result.content)).not.toContain("secret-host");
});
