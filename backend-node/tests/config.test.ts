import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { expect, it, onTestFinished } from "vitest";
import { getSettings, parseSettings, Secret } from "../src/core/config.ts";
import { isAdmin } from "../src/core/security.ts";
import { withSettings } from "./helpers.ts";

const REQUIRED = { DATABASE_URL: "postgresql+asyncpg://u:p@db:5432/x", LLM_API_KEY: "key" };

it("masks secrets however the settings are printed", () => {
  for (const text of [
    inspect(getSettings(), { depth: 5 }),
    JSON.stringify(getSettings()),
    `${getSettings().databaseUrl}`,
  ]) {
    expect(text).not.toContain("test-key");
    expect(text).not.toContain("test:test@");
  }
});

it("accepts the Python backend's database URL", () => {
  expect(parseSettings(REQUIRED).databaseUrl.reveal()).toBe("postgresql://u:p@db:5432/x");
});

it("treats empty variables as unset", () => {
  const settings = parseSettings({ ...REQUIRED, LLM_CALLS_PER_HOUR: "", ADMIN_TOKEN: "" });
  expect(settings.llmCallsPerHour).toBe(20);
  expect(settings.adminToken.reveal()).toBe("");
});

it("names missing or invalid variables without printing values", () => {
  expect(() => parseSettings({ LLM_API_KEY: "key" })).toThrow("DATABASE_URL");
  expect(() => parseSettings({ ...REQUIRED, PORT: "hunter2" })).toThrow(/^(?!.*hunter2).*PORT/);
});

it("is open without a configured admin token and strict with one", () => {
  withSettings({ adminToken: new Secret("") });
  expect(isAdmin(undefined)).toBe(true);
  getSettings().adminToken = new Secret("s3cret");
  expect([undefined, "", "wrong", "s3cret"].map(isAdmin)).toEqual([false, false, false, true]);
});

it("does not read the .env of the folder it is started from", async () => {
  const folder = await mkdtemp(join(tmpdir(), "devmind-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  await writeFile(join(folder, ".env"), "LLM_MODEL=from-another-project\n");
  const config = pathToFileURL(resolve("src/core/config.ts")).href;
  const script = `const c = await import(${JSON.stringify(config)}); console.log(c.getSettings().llmModel)`;
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: folder,
    env: { ...process.env, LLM_MODEL: undefined },
    encoding: "utf8",
  });
  expect(output).not.toContain("from-another-project");
});
