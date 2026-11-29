import type { Citation } from "@/api/types";
import { Badge } from "./Badge";

/** Numbered sources of an answer; `active` highlights the one a citation chip points to. */
export function SourceList({ citations, active }: { citations: Citation[]; active?: number | null }) {
  if (citations.length === 0) return null;
  return (
    <ol className="source-list">
      {citations.map((c) => (
        <li className={active === c.number ? "active" : ""} id={`source-${c.number}`} key={c.number}>
          <span className="source-num">{c.number}</span>
          <span className="source-path">{c.path}</span>
          {c.metadata.service && <Badge>{c.metadata.service}</Badge>}
        </li>
      ))}
    </ol>
  );
}
