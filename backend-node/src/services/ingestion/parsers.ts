/** Turn files into plain text plus metadata. One parser per format, chosen by extension. */
import { execFile } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, posix, sep } from "node:path";
import { promisify } from "node:util";
import type { Metadata } from "../../db/documents.ts";

const CODE = new Set([".py", ".js", ".jsx", ".ts", ".tsx", ".java", ".go", ".rs", ".sql"]);
const CONFIG = new Set([".yaml", ".yml", ".json", ".toml", ".ini"]);
const TEXT = new Set([".md", ".txt", ".log", ".html", ".htm", ".pdf"]);
const SUPPORTED = CODE.union(CONFIG).union(TEXT);
const SKIPPED_DIRECTORIES = new Set([
  ".git",
  ".venv",
  "node_modules",
  "__pycache__",
  "dist",
  "build",
]);

export type ParsedSource = {
  name: string;
  /** POSIX-style path relative to the indexed root; this is what gets cited. */
  path: string;
  /** code | config | log | incident | document */
  sourceType: string;
  content: string;
  metadata: Metadata;
};

const extension = (path: string) => posix.extname(path).toLowerCase();

async function readText(file: string): Promise<string> {
  const suffix = extension(file);
  if (suffix === ".pdf") {
    const { extractText } = await import("unpdf"); // loaded only when there is a PDF
    const { text } = await extractText(new Uint8Array(await readFile(file)));
    return text.join("\n");
  }
  // Same text on every OS: with Windows line endings the content hash would differ, and the same
  // file would be indexed twice. (Python's read_text does this by itself.)
  const raw = (await readFile(file, "utf8")).replace(/\r\n?/g, "\n");
  return suffix === ".html" || suffix === ".htm" ? htmlToText(raw) : raw;
}

async function htmlToText(html: string): Promise<string> {
  const { Parser } = await import("htmlparser2");
  const parts: string[] = [];
  const parser = new Parser({ ontext: (text) => parts.push(text) });
  parser.write(html);
  parser.end();
  return parts.join("\n");
}

export function classify(path: string): string {
  const lowered = path.toLowerCase();
  const suffix = extension(lowered);
  if (CODE.has(suffix)) return "code";
  if (CONFIG.has(suffix)) return "config";
  if (suffix === ".log" || lowered.startsWith("logs/")) return "log";
  if (lowered.startsWith("incidents/") || lowered.startsWith("postmortems/")) return "incident";
  return "document";
}

/** Pull out the fields people filter and ask about: title, service, incident id, severity. */
export function extractMetadata(path: string, content: string): Metadata {
  const metadata: Metadata = { format: posix.extname(path).slice(1) || "text" };
  const title = content.match(/^#\s+(.+)$/m)?.[1];
  if (title) metadata.title = title.trim();
  const fields = content.matchAll(/^(Incident ID|Service|Severity|Date):\s*(.+)$/gm);
  for (const [, key = "", value = ""] of fields) {
    metadata[key.toLowerCase().replaceAll(" ", "_")] = value.trim();
  }
  return metadata;
}

export function parseText(name: string, content: string, sourceType?: string | null): ParsedSource {
  const path = name.replaceAll("\\", "/");
  return {
    name: posix.basename(path),
    path,
    sourceType: sourceType || classify(path),
    content,
    metadata: extractMetadata(path, content),
  };
}

/** Parse every supported file under `root` (a repository or a folder of docs). */
export async function parseDirectory(root: string): Promise<ParsedSource[]> {
  const isDirectory = await stat(root).then(
    (info) => info.isDirectory(),
    () => false,
  );
  if (!isDirectory) throw new Error(`directory does not exist: ${root}`);

  const commitSha = await gitCommitSha(root);
  const sources: ParsedSource[] = [];
  for (const path of (await listFiles(root)).sort()) {
    const source = parseText(path, await readText(join(root, path)));
    if (commitSha) source.metadata.commit_sha = commitSha;
    sources.push(source);
  }
  return sources;
}

/** Supported files below `directory`, as POSIX paths relative to `root`. */
async function listFiles(root: string, directory = ""): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
    const path = join(directory, entry.name).replaceAll(sep, "/");
    if (entry.isDirectory()) {
      // Not entering node_modules at all is much faster than filtering its files afterwards.
      if (!SKIPPED_DIRECTORIES.has(entry.name)) files.push(...(await listFiles(root, path)));
    } else if (entry.isFile() && SUPPORTED.has(extension(entry.name))) {
      files.push(path);
    }
  }
  return files;
}

async function gitCommitSha(root: string): Promise<string | null> {
  try {
    // execFile, not exec: arguments go to git directly, never through a shell.
    const { stdout } = await promisify(execFile)("git", ["-C", root, "rev-parse", "HEAD"]);
    return stdout.trim() || null;
  } catch {
    return null; // not a git repository, or git isn't installed
  }
}
