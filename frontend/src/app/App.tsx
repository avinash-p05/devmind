import { useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { AskTab } from "@/features/ask/AskTab";
import { BenchmarkTab } from "@/features/benchmark/BenchmarkTab";
import { IncidentTab } from "@/features/incident/IncidentTab";
import { InventoryTab } from "@/features/inventory/InventoryTab";
import { KnowledgeTab } from "@/features/knowledge/KnowledgeTab";
import { useStats } from "@/hooks/useStats";
import { KpiCards } from "./KpiCards";
import { BottomNav, Sidebar, TopBar } from "./Navigation";
import { NAV, type TabId } from "./sections";

export function App() {
  const [tab, setTab] = useState<TabId>("ask");
  const { stats, offline, reload } = useStats();
  const [refreshKey, setRefreshKey] = useState(0);
  const current = NAV.find((item) => item.id === tab)!;

  const select = (next: TabId) => {
    setTab(next);
    window.scrollTo({ top: 0 });
  };
  const onIndexed = () => { reload(); setRefreshKey((k) => k + 1); };

  return (
    <div className="layout">
      <Sidebar offline={offline} onSelect={select} stats={stats} tab={tab} />
      <TopBar offline={offline} />

      <main className="main">
        <div className="content">
          <PageHeader description={current.description} title={current.label} />
          {offline && <div className="alert">Can't reach the API. Is <code>docker compose up</code> running?</div>}
          {stats && <KpiCards stats={stats} />}

          {/* Tabs stay mounted (just hidden) so answers and form input survive switching. */}
          <section hidden={tab !== "ask"}><AskTab minScore={stats?.min_score ?? 0.6} onAnswered={reload} /></section>
          <section hidden={tab !== "incident"}><IncidentTab onAnswered={reload} services={stats?.services.map((s) => s.name) ?? []} /></section>
          <section hidden={tab !== "knowledge"}><KnowledgeTab onIndexed={onIndexed} stats={stats} /></section>
          <section hidden={tab !== "inventory"}><InventoryTab refreshKey={refreshKey} stats={stats} /></section>
          <section hidden={tab !== "benchmark"}><BenchmarkTab stats={stats} /></section>
        </div>
      </main>

      <BottomNav onSelect={select} tab={tab} />
    </div>
  );
}
