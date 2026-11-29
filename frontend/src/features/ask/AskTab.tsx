import { ArrowUp, ChevronRight, MessageSquareText, Search, ShieldAlert } from "lucide-react";
import { FormEvent, KeyboardEvent, useRef, useState } from "react";
import { devmindApi } from "@/api/endpoints";
import type { ChatResponse, SearchMode, SearchResponse } from "@/api/types";
import { AnswerText } from "@/components/AnswerText";
import { Badge } from "@/components/Badge";
import { Empty } from "@/components/Empty";
import { SourceList } from "@/components/SourceList";
import { EXAMPLE_GROUPS } from "./examples";

const MODES: { id: SearchMode; label: string }[] = [
  { id: "hybrid", label: "Hybrid" },
  { id: "vector", label: "Vector" },
  { id: "keyword", label: "Keyword" },
];

export function AskTab({ minScore, onAnswered }: { minScore: number; onAnswered: () => void }) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [answer, setAnswer] = useState<ChatResponse | null>(null);
  const [evidence, setEvidence] = useState<SearchResponse | null>(null);
  const [mode, setMode] = useState<SearchMode>("hybrid");
  const [group, setGroup] = useState(0);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSource, setActiveSource] = useState<number | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  async function loadEvidence(query: string, searchMode: SearchMode) {
    setSearching(true);
    try {
      setEvidence(await devmindApi.search({ query, mode: searchMode, top_k: 5 }));
    } finally {
      setSearching(false);
    }
  }

  async function ask(text: string) {
    const query = text.trim();
    if (!query || loading) return;
    setQuestion(query);
    setAsked(query);
    setLoading(true);
    setError(null);
    setAnswer(null);
    setActiveSource(null);
    // Bring the results into view (on phones they sit below the examples).
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    try {
      // Retrieval is fast (~50 ms); show the evidence while the model is still answering.
      void loadEvidence(query, mode).catch(() => setEvidence(null));
      setAnswer(await devmindApi.chat({ query, top_k: 5 }));
      onAnswered();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setLoading(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends, Shift+Enter adds a line (the usual chat convention).
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void ask(question);
    }
  }

  function switchMode(next: SearchMode) {
    setMode(next);
    if (asked) void loadEvidence(asked, next).catch(() => setEvidence(null));
  }

  function cite(n: number) {
    setActiveSource(n);
    document.getElementById(`source-${n}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  const guardrailRefusal = answer?.refused && answer.total_tokens === 0;
  const examples = EXAMPLE_GROUPS[group];

  return (
    <div className="stack">
      <form className="composer" onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(question); }}>
        <textarea
          aria-label="Question"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ask about an incident, a service, a config value or a code path…"
          rows={2}
          value={question}
        />
        <div className="composer-bar">
          <span className="composer-hint">Answers use only indexed sources and cite them.</span>
          <button className="primary" disabled={loading || !question.trim()} type="submit">
            {loading ? "Thinking…" : <>Ask <ArrowUp aria-hidden size={16} /></>}
          </button>
        </div>
      </form>

      <section className="card">
        <div className="card-head">
          <h3>Try an example</h3>
        </div>
        <div className="pill-tabs" role="tablist" aria-label="Example categories">
          {EXAMPLE_GROUPS.map((g, i) => (
            <button aria-selected={group === i} className={group === i ? "active" : ""} key={g.label} onClick={() => setGroup(i)} role="tab" type="button">
              {g.label}
            </button>
          ))}
        </div>
        <p className="card-note">{examples.hint}</p>
        <ul className="example-list">
          {examples.prompts.map((prompt) => (
            <li key={prompt}>
              <button disabled={loading} onClick={() => void ask(prompt)} type="button">
                <span>{prompt}</span>
                <ChevronRight aria-hidden size={16} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {error && <div className="alert">{error}</div>}

      {(asked || answer) && (
        <div className="results" ref={resultsRef}>
          <section className="card">
            <header className="card-head">
              <h3><MessageSquareText aria-hidden size={18} /> Answer</h3>
              {answer && (
                <div className="badges">
                  <Badge tone={answer.confidence === "high" ? "good" : "warn"}>{answer.confidence} confidence</Badge>
                  <Badge>route: {answer.route}</Badge>
                </div>
              )}
            </header>
            <p className="asked">{asked}</p>

            {loading && <div className="skeleton"><span /><span /><span /></div>}

            {answer && (
              <>
                {guardrailRefusal && (
                  <div className="guardrail">
                    <ShieldAlert aria-hidden size={18} />
                    <span>
                      <strong>Guardrail: no LLM call made.</strong> Best similarity {answer.top_similarity.toFixed(2)} is
                      below {minScore.toFixed(2)}, so nothing indexed is relevant enough to ground an answer.
                    </span>
                  </div>
                )}
                <AnswerText citations={answer.citations} onCite={cite} text={answer.answer} />
                <SourceList active={activeSource} citations={answer.citations} />

                <dl className="meta">
                  <div><dt>Model</dt><dd>{answer.total_tokens ? answer.llm_model : "not called"}</dd></div>
                  <div><dt>Latency</dt><dd>{(answer.latency_ms / 1000).toFixed(1)} s</dd></div>
                  <div><dt>Tokens</dt><dd>{answer.prompt_tokens.toLocaleString()} in · {answer.completion_tokens} out</dd></div>
                  <div><dt>Top similarity</dt><dd>{answer.top_similarity.toFixed(2)} <small>min {minScore.toFixed(2)}</small></dd></div>
                  <div><dt>Citations</dt><dd>{answer.citation_validation_passed ? "valid" : "invalid"}</dd></div>
                  <div><dt>Tools</dt><dd>{answer.tools_used.join(", ")}</dd></div>
                </dl>
              </>
            )}
          </section>

          <section className="card">
            <header className="card-head">
              <h3><Search aria-hidden size={18} /> Retrieved evidence</h3>
              <div className="segmented" role="group" aria-label="Retrieval mode">
                {MODES.map((m) => (
                  <button className={mode === m.id ? "active" : ""} key={m.id} onClick={() => switchMode(m.id)} type="button">
                    {m.label}
                  </button>
                ))}
              </div>
            </header>
            <p className="card-note">Top 5 chunks. Switch modes to compare vector, keyword and hybrid retrieval.</p>
            {guardrailRefusal && evidence && (
              <div className="guardrail">
                <ShieldAlert aria-hidden size={18} />
                <span>Closest matches only: none reaches {minScore.toFixed(2)}, so none was sent to the model.</span>
              </div>
            )}
            {searching && !evidence && <div className="skeleton"><span /><span /></div>}
            {evidence && evidence.results.length === 0 && <Empty>No chunks matched.</Empty>}
            <ol className={`evidence-list ${searching ? "dim" : ""}`}>
              {evidence?.results.map((r) => (
                <li key={r.chunk_id}>
                  <div className="evidence-head">
                    <span className="rank">{r.rank}</span>
                    <span className="source-path" title={r.path}>{r.path}</span>
                    <Badge tone={r.retrieval_method === "hybrid" ? "good" : "muted"}>{r.retrieval_method}</Badge>
                  </div>
                  <p>{r.content}</p>
                  <div className="evidence-scores">
                    {r.similarity !== null && (
                      <span className="sim-bar" title={`cosine similarity ${r.similarity.toFixed(2)}`}>
                        <span style={{ width: `${Math.max(0, Math.min(1, r.similarity)) * 100}%` }} />
                      </span>
                    )}
                    <span>
                      {r.similarity !== null ? `similarity ${r.similarity.toFixed(2)} · ` : ""}score {r.score.toFixed(3)}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </div>
  );
}
