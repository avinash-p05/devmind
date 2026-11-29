import { FileText, Server, Sparkles, Target, type LucideIcon } from "lucide-react";
import type { Stats } from "@/api/types";
import { compact, num, pct } from "@/lib/format";

function Kpi({ icon: Icon, label, value, sub }: { icon: LucideIcon; label: string; value: string; sub: string }) {
  return (
    <div className="kpi">
      <span className="kpi-icon"><Icon aria-hidden size={18} /></span>
      <div className="kpi-body">
        <span className="kpi-label">{label}</span>
        <strong>{value}</strong>
        <span className="kpi-sub">{sub}</span>
      </div>
    </div>
  );
}

export function KpiCards({ stats }: { stats: Stats }) {
  const quota = stats.llm_quota;
  const minutesLeft = quota ? Math.max(1, Math.round(quota.resets_in_seconds / 60)) : 0;
  return (
    <section className="kpis" aria-label="Workspace summary">
      <Kpi icon={FileText} label="Documents" value={num(stats.documents)} sub={`${num(stats.chunks)} chunks · ${compact(stats.characters)} chars`} />
      <Kpi icon={Server} label="Services" value={num(stats.services.length)} sub="with indexed docs" />
      <Kpi
        icon={Target}
        label="Retrieval recall@5"
        value={pct(stats.benchmark?.retrieval?.hybrid?.recall_at_k)}
        sub={`answers ${pct(stats.benchmark?.agent?.answer_correctness)} correct`}
      />
      {quota && quota.limit > 0 ? (
        <Kpi icon={Sparkles} label="AI answers this hour" value={`${quota.used} / ${quota.limit}`} sub={`shared by all visitors · resets in ${minutesLeft} min`} />
      ) : (
        <Kpi icon={Sparkles} label="AI answers" value="No cap" sub="LLM_CALLS_PER_HOUR=0" />
      )}
    </section>
  );
}
