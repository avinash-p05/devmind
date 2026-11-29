import { BrainCircuit } from "lucide-react";
import type { Stats } from "@/api/types";
import { NAV, type TabId } from "./sections";

type NavProps = { tab: TabId; onSelect: (tab: TabId) => void };

export function Logo() {
  return (
    <span className="logo">
      <span className="logo-mark"><BrainCircuit aria-hidden size={18} /></span>
      DevMind
    </span>
  );
}

function ApiStatus({ offline }: { offline: boolean }) {
  return <span className={`status-dot ${offline ? "is-bad" : "is-good"}`}>{offline ? "API offline" : "Online"}</span>;
}

/** Desktop: fixed left sidebar with navigation and the model setup. */
export function Sidebar({ tab, onSelect, stats, offline }: NavProps & { stats: Stats | null; offline: boolean }) {
  const local = stats?.providers.llm_base_url.includes("11434");
  return (
    <aside className="sidebar">
      <Logo />
      <nav className="side-nav" aria-label="Sections">
        {NAV.map(({ id, label, icon: Icon }) => (
          <button aria-current={tab === id ? "page" : undefined} className={tab === id ? "active" : ""} key={id} onClick={() => onSelect(id)} type="button">
            <Icon aria-hidden size={18} />
            {label}
          </button>
        ))}
      </nav>
      <dl className="side-meta">
        <div><dt>API</dt><dd><ApiStatus offline={offline} /></dd></div>
        {stats && (
          <>
            <div><dt>Model</dt><dd>{stats.providers.llm_model} · {local ? "Ollama" : "OpenAI"}</dd></div>
            <div><dt>Embeddings</dt><dd>{stats.providers.embedding_provider === "local" ? "bge-small · local CPU" : "OpenAI"}</dd></div>
          </>
        )}
      </dl>
    </aside>
  );
}

/** Phones: compact top bar (the sidebar is hidden). */
export function TopBar({ offline }: { offline: boolean }) {
  return (
    <header className="topbar">
      <Logo />
      <ApiStatus offline={offline} />
    </header>
  );
}

/** Phones: bottom tab bar, so every section is one tap away. */
export function BottomNav({ tab, onSelect }: NavProps) {
  return (
    <nav className="bottom-nav" aria-label="Sections">
      {NAV.map(({ id, short, icon: Icon }) => (
        <button aria-current={tab === id ? "page" : undefined} className={tab === id ? "active" : ""} key={id} onClick={() => onSelect(id)} type="button">
          <Icon aria-hidden size={20} />
          <span>{short}</span>
        </button>
      ))}
    </nav>
  );
}
