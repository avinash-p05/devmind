const TYPE_ORDER = ["document", "incident", "code", "log", "config"];

/** Stacked bar of indexed documents per source type, with a legend. */
export function SourceTypeBar({ counts }: { counts: Record<string, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
  const types = Object.entries(counts).sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]));
  return (
    <div>
      <div className="type-bar" role="img" aria-label={types.map(([t, c]) => `${t} ${c}`).join(", ")}>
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
  );
}
