import { Fragment } from "react";
import type { Citation } from "@/api/types";

/** Renders "[1]" markers as clickable chips that highlight the matching source. */
export function AnswerText({
  text,
  citations,
  onCite,
}: {
  text: string;
  citations: Citation[];
  onCite: (n: number) => void;
}) {
  const known = new Set(citations.map((c) => c.number));
  const parts = text.split(/(\[\d+\])/g);
  return (
    <p className="answer-text">
      {parts.map((part, i) => {
        const match = part.match(/^\[(\d+)\]$/);
        if (!match) return <Fragment key={i}>{part}</Fragment>;
        const n = Number(match[1]);
        return known.has(n) ? (
          <button className="cite-chip" key={i} onClick={() => onCite(n)} type="button">
            {n}
          </button>
        ) : (
          <span className="cite-chip cite-chip-invalid" key={i} title="Not a retrieved source">
            {n}
          </span>
        );
      })}
    </p>
  );
}
