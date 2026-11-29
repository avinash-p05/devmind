// Display formatting shared across the app.

/** 0.9846 -> "98%"; missing values show as an em dash. */
export const pct = (value: number | undefined) =>
  value === undefined ? "—" : `${Math.round(value * 100)}%`;

/** 1050 -> "1,050"; missing values show as an em dash. */
export const num = (value: number | undefined | null) =>
  value === undefined || value === null ? "—" : value.toLocaleString();

/** 24176 -> "24K", 1520000 -> "1.5M". */
export const compact = (value: number) =>
  new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

/** ISO timestamp -> "5 min ago", "3 h ago", "2 d ago". */
export function timeAgo(iso: string | null) {
  if (!iso) return "never";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} d ago`;
}
