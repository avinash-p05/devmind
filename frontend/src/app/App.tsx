import { useState } from "react";
import { AskTab } from "@/features/ask/AskTab";
import { BenchmarkTab } from "@/features/benchmark/BenchmarkTab";
import { IncidentTab } from "@/features/incident/IncidentTab";
import { InventoryTab } from "@/features/inventory/InventoryTab";
import { KnowledgeTab } from "@/features/knowledge/KnowledgeTab";
import { useStats } from "@/hooks/useStats";
import { StatsStrip } from "./StatsStrip";

const TABS = [
  { id: "ask", label: "Ask" },
  { id: "incident", label: "Incident analysis" },
  { id: "knowledge", label: "Add knowledge" },
  { id: "inventory", label: "Inventory" },
  { id: "benchmark", label: "Benchmark" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function App() {
  const [tab, setTab] = useState<TabId>("ask");
  const { stats, offline, reload } = useStats();
  const [refreshKey, setRefreshKey] = useState(0);

  const onIndexed = () => { reload(); setRefreshKey((k) => k + 1); };
  const local = stats?.providers.llm_base_url.includes("11434") || stats?.providers.llm_base_url.includes("ollama");

  return (
    <div className="app">
      <header className="appbar">
        <div className="container appbar-row">
          <div className="brand">
            <h1>DevMind</h1>
            <span className="brand-sub">Grounded answers across docs, code, config, logs and incident reports</span>
          </div>
          <div className="status">
            <span className={`status-dot ${offline ? "is-bad" : "is-good"}`}>{offline ? "API offline" : "API online"}</span>
            {stats && <span>Model: {stats.providers.llm_model} ({local ? "Ollama" : "OpenAI"})</span>}
            {stats && <span>Embeddings: {stats.providers.embedding_provider === "local" ? "bge-small (local)" : "OpenAI"}</span>}
            {stats?.llm_quota && stats.llm_quota.limit > 0 && (
              <span title="Shared by all visitors; resets every hour">
                AI answers this hour: {stats.llm_quota.used}/{stats.llm_quota.limit}
              </span>
            )}
          </div>
        </div>
        <nav className="container tabs" role="tablist">
          {TABS.map((t) => (
            <button aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} key={t.id} onClick={() => setTab(t.id)} role="tab" type="button">
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="container page">
        {offline && <div className="alert">Can't reach the API. Is <code>docker compose up</code> running?</div>}
        {stats && <StatsStrip stats={stats} />}

        {/* Tabs stay mounted (just hidden) so answers and form input survive switching. */}
        <section className="tab-body" hidden={tab !== "ask"}><AskTab minScore={stats?.min_score ?? 0.6} /></section>
        <section className="tab-body" hidden={tab !== "incident"}><IncidentTab services={stats?.services.map((s) => s.name) ?? []} /></section>
        <section className="tab-body" hidden={tab !== "knowledge"}><KnowledgeTab onIndexed={onIndexed} /></section>
        <section className="tab-body" hidden={tab !== "inventory"}><InventoryTab refreshKey={refreshKey} stats={stats} /></section>
        <section className="tab-body" hidden={tab !== "benchmark"}><BenchmarkTab stats={stats} /></section>
      </main>
    </div>
  );
}
