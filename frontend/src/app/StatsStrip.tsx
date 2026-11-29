import type { Stats } from "@/api/types";
import { compact, num, pct, timeAgo } from "@/lib/format";

const TYPE_ORDER = ["document", "incident", "code", "log", "config"];

export function StatsStrip({ stats }: { stats: Stats }) {
  const total = Object.values(stats.by_source_type).reduce((a, b) => a + b, 0) || 1;
  const types = [...Object.entries(stats.by_source_type)].sort(
    (a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]),
  );
  const jobs = stats.ingestion.jobs_by_status;
  const hybrid = stats.benchmark?.retrieval?.hybrid;
  return (
    <section className="stats">
      <div className="stat">
        <span className="stat-label">Indexed</span>
        <strong>{num(stats.documents)}</strong>
        <span className="stat-sub">documents · {num(stats.chunks)} chunks · {compact(stats.characters)} characters</span>
      </div>
      <div className="stat stat-wide">
        <span className="stat-label">By source type</span>
        <div className="type-bar">
          {types.map(([type, count]) => (
            <span className={`seg seg-${type}`} key={type} style={{ flexGrow: count / total }} title={`${type}: ${count}`} />
          ))}
        </div>
        <div className="type-legend">
          {types.map(([type, count]) => (
            <span key={type}><i className={`dot seg-${type}`} />{type} <b>{count}</b></span>
          ))}
        </div>
      </div>
      <div className="stat">
        <span className="stat-label">Ingestion</span>
        <strong>{stats.ingestion.pending ?? "—"}</strong>
        <span className="stat-sub">
          queued · {jobs.completed ?? 0} done · {jobs.failed ?? 0} failed (24 h) · last {timeAgo(stats.last_indexed_at)}
        </span>
      </div>
      <div className="stat">
        <span className="stat-label">Services</span>
        <strong>{stats.services.length}</strong>
        <span className="stat-sub">with indexed docs</span>
      </div>
      <div className="stat">
        <span className="stat-label">Benchmark</span>
        <strong>{pct(hybrid?.recall_at_k)}</strong>
        <span className="stat-sub">
          recall@5 · answers {pct(stats.benchmark?.agent?.answer_correctness)} correct
        </span>
      </div>
    </section>
  );
}
