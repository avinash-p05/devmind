import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, test } from "vitest";
import { chunkText, normalize } from "../src/services/ingestion/chunking.ts";
import { classify, extractMetadata, parseDirectory } from "../src/services/ingestion/parsers.ts";

describe("chunkText", () => {
  const lines = Array.from(
    { length: 200 },
    (_, i) => `line ${String(i).padStart(3, "0")} of the runbook`,
  ).join("\n");

  it("keeps short text as one chunk", () => {
    expect(chunkText("hello world", 100, 10)).toEqual(["hello world"]);
  });

  it("overlaps chunks and covers the whole text", () => {
    const chunks = chunkText(lines, 300, 60);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 300)).toBe(true);
    expect(chunks[0]).toMatch(/^line 000/);
    expect(chunks.at(-1)).toMatch(/line 199 of the runbook$/);
    expect(chunks[0]).toContain(chunks[1]?.split("\n")[0]);
  });

  it("breaks on line boundaries", () => {
    for (const chunk of chunkText(lines, 300, 60)) expect(chunk).toMatch(/^line [\s\S]*runbook$/);
  });

  it("never cuts an emoji in half", () => {
    for (const size of [10, 11]) {
      const chunks = chunkText("🚀".repeat(50), size, 3);
      expect(chunks.every((chunk) => chunk.isWellFormed())).toBe(true);
    }
  });

  it.each([
    [0, 0],
    [100, 100],
    [100, -1],
  ])("rejects size %i with overlap %i", (size, overlap) => {
    expect(() => chunkText("text", size, overlap)).toThrow(RangeError);
  });
});

test("normalize collapses whitespace but keeps lines", () => {
  expect(normalize("a   b\n\n\n\nc\t\td  ")).toBe("a b\n\nc d");
  expect(normalize("a\r\nb")).toBe("a\nb");
});

test.each([
  ["src/db/pool.py", "code"],
  ["config/retries.yaml", "config"],
  ["logs/payment-service.log", "log"],
  ["incidents/payment.md", "incident"],
  ["postmortems/payment.md", "incident"],
  ["docs/oauth.md", "document"],
])("classifies %s as %s", (path, kind) => {
  expect(classify(path)).toBe(kind);
});

test("extractMetadata reads incident fields", () => {
  const content =
    "# Payment outage\n\nIncident ID: INC-1\nService: payment-service\nSeverity: SEV-1\n";
  expect(extractMetadata("incidents/payment.md", content)).toEqual({
    format: "md",
    title: "Payment outage",
    incident_id: "INC-1",
    service: "payment-service",
    severity: "SEV-1",
  });
});

test("parseDirectory returns POSIX relative paths, reads HTML and skips vendored files", async () => {
  // "build" is a skipped name, but only below the indexed folder, not above it.
  const temp = await mkdtemp(join(tmpdir(), "devmind-"));
  onTestFinished(() => rm(temp, { recursive: true }));
  const root = join(temp, "build", "repo");
  await mkdir(join(root, "src", "db"), { recursive: true });
  await mkdir(join(root, "node_modules"));
  await writeFile(join(root, "src", "db", "pool.py"), "POOL = 20\r\nMIN = 1\r\n");
  await writeFile(join(root, "page.html"), "<h1>Pool</h1><p>size &amp; limits</p>");
  await writeFile(join(root, "node_modules", "lib.js"), "ignored");
  await writeFile(join(root, "image.png"), "PNG");

  const sources = await parseDirectory(root);

  expect(sources.map((source) => source.path)).toEqual(["page.html", "src/db/pool.py"]);
  expect(sources[0]?.content).toContain("Pool");
  expect(sources[0]?.content).not.toContain("<");
  expect(sources[1]).toMatchObject({ sourceType: "code", content: "POOL = 20\nMIN = 1\n" });
});
