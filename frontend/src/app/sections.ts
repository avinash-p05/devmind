import { FilePlus2, Gauge, Library, MessageSquareText, Siren, type LucideIcon } from "lucide-react";

export type TabId = "ask" | "incident" | "knowledge" | "inventory" | "benchmark";

export type NavItem = {
  id: TabId;
  label: string; // sidebar and page title
  short: string; // bottom tab bar on phones
  icon: LucideIcon;
  description: string;
};

export const NAV: NavItem[] = [
  {
    id: "ask",
    label: "Ask",
    short: "Ask",
    icon: MessageSquareText,
    description: "Grounded answers from docs, code, config, logs and incident reports, with citations.",
  },
  {
    id: "incident",
    label: "Incident analysis",
    short: "Incidents",
    icon: Siren,
    description: "Describe what is failing. The agent searches incidents, logs and code and proposes a root cause.",
  },
  {
    id: "knowledge",
    label: "Add knowledge",
    short: "Add",
    icon: FilePlus2,
    description: "Queue a runbook, postmortem, log or source file for indexing.",
  },
  {
    id: "inventory",
    label: "Inventory",
    short: "Inventory",
    icon: Library,
    description: "Everything that is indexed, by source type and service.",
  },
  {
    id: "benchmark",
    label: "Benchmark",
    short: "Benchmark",
    icon: Gauge,
    description: "Measured retrieval and answer quality on a 60-question evaluation set.",
  },
];
