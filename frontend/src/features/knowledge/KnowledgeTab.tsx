import { ChangeEvent, FormEvent, useState } from "react";
import { getAdminToken, setAdminToken } from "@/api/client";
import { devmindApi } from "@/api/endpoints";
import type { IngestionJob } from "@/api/types";
import { Badge } from "@/components/Badge";

const STEPS: IngestionJob["status"][] = ["queued", "processing", "completed"];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function KnowledgeTab({ onIndexed }: { onIndexed: () => void }) {
  const [name, setName] = useState("runbooks/my-runbook.md");
  const [sourceType, setSourceType] = useState("");
  const [content, setContent] = useState("");
  const [job, setJob] = useState<IngestionJob | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const [token, setToken] = useState(getAdminToken);
  const [busy, setBusy] = useState(false);

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setName(file.name);
    setContent(await file.text());
  }

  async function submitDocument(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setJobError(null);
    try {
      let current = await devmindApi.enqueueDocument({
        name,
        content,
        source_type: sourceType || undefined,
      });
      setJob(current);
      // Poll the Redis-backed job until the worker finishes (or gives up after ~60 s).
      for (let i = 0; i < 120 && !["completed", "failed"].includes(current.status); i += 1) {
        await sleep(500);
        current = await devmindApi.ingestionJob(current.id);
        setJob(current);
      }
      if (current.status === "completed") {
        setContent("");
        onIndexed();
      } else {
        setJobError(current.error ?? `Job is still ${current.status}. Is the worker running?`);
      }
    } catch (e) {
      setJobError(e instanceof Error ? e.message : "Ingestion failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="two-col">
      <form className="card form-card" onSubmit={submitDocument}>
        <h3>Add a document</h3>
        <p className="card-note">
          Queued in Redis and indexed by the worker: parse → chunk → embed → store. The path decides
          the source type (e.g. <code>logs/</code>, <code>incidents/</code>, <code>.py</code>) unless you set it.
        </p>
        <div className="form-row">
          <label>
            Path / name
            <input onChange={(e) => setName(e.target.value)} required value={name} />
          </label>
          <label>
            Type
            <select onChange={(e) => setSourceType(e.target.value)} value={sourceType}>
              <option value="">auto-detect</option>
              {["document", "incident", "log", "code", "config"].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
        </div>
        <label>
          Content
          <textarea
            onChange={(e) => setContent(e.target.value)}
            placeholder="Paste a runbook, postmortem, log excerpt or source file…"
            required
            rows={9}
            value={content}
          />
        </label>
        <div className="form-actions">
          <label className="file-button">
            Load file
            <input accept=".md,.txt,.log,.json,.yaml,.yml,.py,.ts,.tsx,.js,.sql,.html" onChange={loadFile} type="file" />
          </label>
          <button className="primary" disabled={busy || !content.trim() || !name.trim()} type="submit">
            Queue for indexing
          </button>
        </div>
        {job && (
          <div className="job">
            <div className="job-steps">
              {STEPS.map((step) => {
                const reached = STEPS.indexOf(job.status) >= STEPS.indexOf(step) || job.status === "completed";
                return <span className={reached ? "done" : ""} key={step}>{step}</span>;
              })}
              {job.status === "retrying" && <Badge tone="warn">retrying (attempt {job.attempts})</Badge>}
              {job.status === "failed" && <Badge tone="bad">failed</Badge>}
            </div>
            <small>job {job.id.slice(0, 8)} · attempts {job.attempts}</small>
          </div>
        )}
        {jobError && <div className="alert">{jobError}</div>}
      </form>

      <section className="card form-card">
        <h3>Admin token</h3>
        <p className="card-note">
          This is a public demo, so adding knowledge needs the admin token. Asking questions,
          incident analysis and the retrieval benchmark are open to everyone. The token stays in this
          browser. Whole folders are indexed from the server with <code>scripts/ingest.py</code>.
        </p>
        <label>
          Token
          <input
            autoComplete="off"
            onChange={(e) => {
              setToken(e.target.value);
              setAdminToken(e.target.value.trim());
            }}
            placeholder="not needed when running locally"
            type="password"
            value={token}
          />
        </label>
      </section>
    </div>
  );
}
